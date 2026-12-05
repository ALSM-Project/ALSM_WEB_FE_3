export interface CodeSnippetResult {
  snippet: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  isExcerpt: boolean;
}

/**
 * Extracts a focused window of lines around a finding location so narrow
 * sidebar previews show the relevant code instead of file headers.
 */
export function extractCodeSnippet(
  content: string,
  highlightStartLine?: number,
  highlightEndLine?: number,
  contextRadius = 5,
): CodeSnippetResult {
  const lines = content.split(/\r?\n/);
  const totalLines = lines.length;

  if (totalLines <= 14) {
    return {
      snippet: content,
      startLine: 1,
      endLine: totalLines,
      totalLines,
      isExcerpt: false,
    };
  }

  if (highlightStartLine && highlightStartLine >= 1) {
    const clampedStart = Math.min(highlightStartLine, totalLines);
    const clampedEnd = Math.min(Math.max(highlightEndLine ?? clampedStart, clampedStart), totalLines);
    const from = Math.max(1, clampedStart - contextRadius);
    const to = Math.min(totalLines, clampedEnd + contextRadius);
    return {
      snippet: lines.slice(from - 1, to).join('\n'),
      startLine: from,
      endLine: to,
      totalLines,
      isExcerpt: from > 1 || to < totalLines,
    };
  }

  const previewLimit = 10;
  return {
    snippet: lines.slice(0, previewLimit).join('\n'),
    startLine: 1,
    endLine: previewLimit,
    totalLines,
    isExcerpt: totalLines > previewLimit,
  };
}

/**
 * Formats a start/end line pair into a compact human-readable label.
 */
export function formatLineRange(startLine?: number, endLine?: number): string | null {
  if (!startLine) return null;
  if (endLine && endLine !== startLine) {
    return `Ln ${startLine}-${endLine}`;
  }
  return `Ln ${startLine}`;
}
