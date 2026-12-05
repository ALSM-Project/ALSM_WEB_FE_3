import { ValidationFindingCategory, type ValidationFinding } from '../types/validation';

/**
 * Checks whether an extracted suggestion string is genuine JSX/TypeScript code
 * rather than natural-language remediation prose (e.g. "Implement the complete React TSX layout...").
 */
export function isApplicableCodeSnippet(snippet: string): boolean {
  const trimmed = snippet.trim();
  if (!trimmed) return false;
  if (/<[A-Za-z][\w.-]*(?:\s[^>]*)?\/?>/.test(trimmed)) return true;
  if (/\b[a-zA-Z_$][\w$-]*\s*=\s*(?:\{[^}]+\}|"[^"]*"|'[^']*')/.test(trimmed)) return true;
  if (/^\s*(?:import|export|const|let|return|useEffect)\b/m.test(trimmed)) return true;
  return false;
}

/**
 * Extracts clean JSX or code snippet from an AI validation suggestion string.
 * Strips advisory prefixes like "Update to:", "Add:", "Replace with:" or markdown code blocks.
 */
export function extractSuggestionCode(suggestion: string): string {
  if (!suggestion) return '';

  // 1. Markdown code block ```tsx ... ``` or ``` ... ```
  const codeBlockMatch = suggestion.match(/```(?:tsx|jsx|html|typescript)?\s*([\s\S]*?)```/);
  if (codeBlockMatch) {
    return codeBlockMatch[1].trim();
  }

  // 2. Inline code backticks `...` if it contains code/JSX
  const inlineMatch = suggestion.match(/`([^`]+)`/);
  if (inlineMatch && (inlineMatch[1].includes('<') || inlineMatch[1].includes('{') || inlineMatch[1].includes('='))) {
    return inlineMatch[1].trim();
  }

  // 3. Strip common advisory prefixes
  return suggestion
    .replace(/^(?:Update to|Replace with|Add(?: missing field)?|Change to|Remediation|Fix):\s*/i, '')
    .trim();
}

/**
 * Applies an AI suggestion to the given TSX component code.
 * Refuses prose-only text and avoids overwriting existing non-matching lines for MISSING_FIELD findings.
 */
export function applyAiSuggestion(code: string, finding: ValidationFinding): string {
  if (!code || !finding.suggestion) return code;

  const snippet = extractSuggestionCode(finding.suggestion);
  if (!snippet || !isApplicableCodeSnippet(snippet)) return code;

  const lines = code.split('\n');
  const isMissingField = finding.category === ValidationFindingCategory.MISSING_FIELD;
  const snippetLooksJsx = snippet.trim().startsWith('<');

  // Strategy 1: Target Location line numbers if valid and safe
  if (
    finding.targetLocation?.startLine &&
    finding.targetLocation.startLine > 0 &&
    finding.targetLocation.startLine <= lines.length
  ) {
    const start = finding.targetLocation.startLine - 1;
    const end =
      finding.targetLocation.endLine &&
      finding.targetLocation.endLine >= finding.targetLocation.startLine &&
      finding.targetLocation.endLine <= lines.length
        ? finding.targetLocation.endLine - 1
        : start;

    const originalLine = lines[start];
    const isHeaderOrImportLine =
      /^\s*(?:import\b|export\s+(?:default\s+)?(?:function|const|interface|type)\b)/.test(originalLine);

    // Never overwrite top-level imports/declarations with a JSX element, and for MISSING_FIELD
    // never delete an existing JSX/logic line unless it is a placeholder comment.
    if (isMissingField) {
      const isPlaceholderComment = /^\s*(?:\/\/|\/\*|\{\/\*)/.test(originalLine);
      if (isPlaceholderComment) {
        const indentMatch = originalLine.match(/^(\s*)/);
        const indent = indentMatch ? indentMatch[1] : '      ';
        const snippetLines = snippet.split('\n').map((l, i) => (i === 0 ? indent + l.trim() : indent + l));
        lines.splice(start, end - start + 1, ...snippetLines);
        return lines.join('\n');
      }
      if (!isHeaderOrImportLine && /</.test(originalLine) && !/<\/div>\s*$/.test(originalLine)) {
        const indentMatch = originalLine.match(/^(\s*)/);
        const indent = indentMatch ? indentMatch[1] : '      ';
        const childIndent = /^\s*<(?:div|form|main|section)\b/.test(originalLine) ? `${indent}  ` : indent;
        const snippetLines = snippet
          .split('\n')
          .map((l, i) => (i === 0 ? childIndent + l.trim() : childIndent + l));
        lines.splice(end + 1, 0, ...snippetLines);
        return lines.join('\n');
      }
      // Fall through to Strategy 2 / Strategy 3 instead of clobbering L1
    } else if (!(snippetLooksJsx && isHeaderOrImportLine)) {
      const indentMatch = originalLine.match(/^(\s*)/);
      const indent = indentMatch ? indentMatch[1] : '      ';

      const snippetLines = snippet.split('\n').map((l, i) => (i === 0 ? indent + l.trim() : indent + l));
      lines.splice(start, end - start + 1, ...snippetLines);
      return lines.join('\n');
    }
  }

  // Strategy 2: Match by fieldName if present (e.g. id="acctno" or name="ACCTNO")
  if (finding.title || finding.explanation) {
    const fieldMatch = (finding.title + ' ' + finding.explanation).match(/\b([A-Z0-9_-]{3,16})\b/);
    const candidateName = fieldMatch ? fieldMatch[1] : null;

    if (candidateName) {
      const lower = candidateName.toLowerCase();
      const matchIndex = lines.findIndex(
        (l) =>
          l.toLowerCase().includes(`id="${lower}"`) ||
          l.toLowerCase().includes(`id='${lower}'`) ||
          l.toLowerCase().includes(`name="${candidateName.toLowerCase()}"`) ||
          l.toLowerCase().includes(`"${candidateName}"`) ||
          l.includes(candidateName)
      );

      if (matchIndex >= 0) {
        const indentMatch = lines[matchIndex].match(/^(\s*)/);
        const indent = indentMatch ? indentMatch[1] : '      ';
        const snippetLines = snippet.split('\n').map((l, i) => (i === 0 ? indent + l.trim() : indent + l));
        lines.splice(matchIndex, 1, ...snippetLines);
        return lines.join('\n');
      }
    }
  }

  // Strategy 3: Insert before the closing container </div> or </form>
  const closingDivRegex = /<\/div>\s*\n\s*\);\s*\n\s*};?\s*$/;
  if (closingDivRegex.test(code)) {
    const indent = '      ';
    const indentedSnippet = snippet
      .split('\n')
      .map((l) => indent + l.trim())
      .join('\n');
    return code.replace(closingDivRegex, `${indentedSnippet}\n    </div>\n  );\n};`);
  }

  const lastDivIdx = code.lastIndexOf('</div>');
  if (lastDivIdx >= 0) {
    const indent = '      ';
    const indentedSnippet = snippet
      .split('\n')
      .map((l) => indent + l.trim())
      .join('\n');
    return code.slice(0, lastDivIdx) + indentedSnippet + '\n    ' + code.slice(lastDivIdx);
  }

  return code + '\n' + snippet;
}
