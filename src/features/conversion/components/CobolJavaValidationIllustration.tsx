import React from 'react';

export interface CobolJavaValidationIllustrationProps {
  className?: string;
}

/**
 * Technical line-art illustration depicting side-by-side COBOL-to-Java
 * conversion comparison and verification. Decorative only.
 */
export const CobolJavaValidationIllustration: React.FC<CobolJavaValidationIllustrationProps> = ({
  className = '',
}) => (
  <svg
    width="208"
    height="104"
    viewBox="0 0 208 104"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
    focusable="false"
    className={className}
  >
    {/* Left Document: COBOL Source */}
    <rect x="8" y="14" width="64" height="76" rx="6" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.5" />
    <path d="M8 28H72" stroke="#E2E8F0" strokeWidth="1.5" />
    <rect x="14" y="19" width="22" height="5" rx="2" fill="#EEF1F6" />
    <line x1="16" y1="38" x2="54" y2="38" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="16" y1="47" x2="62" y2="47" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="22" y1="56" x2="58" y2="56" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="22" y1="65" x2="48" y2="65" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="16" y1="74" x2="56" y2="74" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />

    {/* Right Document: Java Target */}
    <rect x="136" y="14" width="64" height="76" rx="6" fill="#FFFFFF" stroke="#21476D" strokeWidth="1.5" />
    <path d="M136 28H200" stroke="#E2E8F0" strokeWidth="1.5" />
    <rect x="142" y="19" width="24" height="5" rx="2" fill="#DBEAFE" />
    <line x1="144" y1="38" x2="184" y2="38" stroke="#21476D" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="148" y1="47" x2="190" y2="47" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="148" y1="56" x2="178" y2="56" stroke="#21476D" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="148" y1="65" x2="188" y2="65" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="144" y1="74" x2="172" y2="74" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" />

    {/* Bidirectional Comparison Connectors */}
    <line x1="76" y1="44" x2="90" y2="44" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
    <line x1="118" y1="44" x2="132" y2="44" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M78 60H88" stroke="#21476D" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M120 60H130" stroke="#21476D" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M127 57L131 60L127 63" stroke="#21476D" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M81 41L77 44L81 47" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />

    {/* Center Shield Emblem (Validation Analysis) */}
    <path
      d="M104 33L116 38V49C116 57.5 110.9 64.9 104 68C97.1 64.9 92 57.5 92 49V38L104 33Z"
      fill="#EEF1F6"
      stroke="#21476D"
      strokeWidth="1.5"
      strokeLinejoin="round"
    />
    <path
      d="M99.5 50.5L102.5 53.5L108.5 47"
      stroke="#21476D"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
