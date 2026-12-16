import React from 'react';
import { Check, ArrowRight } from 'lucide-react';

export type WorkflowStepId =
  | 'upload'
  | 'analyze'
  | 'analysis'
  | 'mapping'
  | 'convert'
  | 'conversion'
  | 'validate'
  | 'validation'
  | 'review'
  | 'result'
  | 'export';

export interface WorkflowStep {
  id: string;
  label: string;
  sublabel: string;
  description: string;
}

export const BMS_WORKFLOW_STEPS: WorkflowStep[] = [
  {
    id: 'upload',
    label: 'Upload',
    sublabel: 'Source ingestion',
    description: 'Ingest legacy BMS/DSPF screen maps (.bms, .dspf).',
  },
  {
    id: 'convert',
    label: 'Convert',
    sublabel: 'Target code generation',
    description: 'The modernization engine parses BMS/DSPF maps into React components.',
  },
  {
    id: 'validate',
    label: 'Validate',
    sublabel: 'Rule-based validation',
    description: 'Rule-based and semantic validation of generated React screens.',
  },
  {
    id: 'export',
    label: 'Export',
    sublabel: 'Modernization package',
    description: 'Package modernized React components and code artifacts for deployment.',
  },
];

export const COBOL_WORKFLOW_STEPS: WorkflowStep[] = [
  {
    id: 'upload',
    label: 'Upload Source Files',
    sublabel: 'Source Ingestion',
    description: 'Upload COBOL programs (.cbl, .cob) and copybooks (.cpy).',
  },
  {
    id: 'analyze',
    label: 'Analyze & Prepare',
    sublabel: 'Transpiler Passes 1–2.4',
    description: 'Project index, CICS normalization, preprocessing, AST parsing, symbol resolution, and control flow analysis.',
  },
  {
    id: 'convert',
    label: 'Convert to Java',
    sublabel: 'Code Generation',
    description: 'Transpile COBOL divisions, statements, and SQL into Java Spring Boot components using Cobol2Java.',
  },
  {
    id: 'validate',
    label: 'Validate Conversion',
    sublabel: 'AI Validation',
    description: 'Run AI validation on converted programs and review the findings.',
  },
  {
    id: 'review',
    label: 'Review Results',
    sublabel: 'Findings & Reports',
    description: 'Inspect generated Java classes, method mappings, conversion diagnostics, and technical reports.',
  },
  {
    id: 'export',
    label: 'Export Java Project',
    sublabel: 'Deployable Artifacts',
    description: 'Download complete modernized Spring Boot Maven project bundle and conversion reports.',
  },
];

export const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    id: 'upload',
    label: 'Upload',
    sublabel: 'Source ingestion',
    description: 'Ingest legacy BMS/DSPF screen maps and COBOL source files.',
  },
  {
    id: 'convert',
    label: 'Convert',
    sublabel: 'Target code generation',
    description: 'The modernization engine generates target React components and DTOs.',
  },
  {
    id: 'validate',
    label: 'Validate',
    sublabel: 'Rule-based validation',
    description: 'Rule-based validation of generated components and data bindings.',
  },
  {
    id: 'export',
    label: 'Export',
    sublabel: 'Modernization package',
    description: 'Package modernized components and code artifacts for deployment.',
  },
];

// Helper to normalize legacy step IDs to 0-indexed step number
function getStepIndex(stepId: WorkflowStepId, isCobol = false): number {
  if (isCobol) {
    switch (stepId) {
      case 'upload':
        return 0;
      case 'analyze':
      case 'analysis':
      case 'mapping':
        return 1;
      case 'convert':
      case 'conversion':
        return 2;
      case 'validate':
      case 'validation':
        return 3;
      case 'review':
      case 'result':
        return 4;
      case 'export':
        return 5;
      default:
        return 0;
    }
  }
  switch (stepId) {
    case 'upload':
      return 0;
    case 'convert':
    case 'conversion':
    case 'analyze':
    case 'analysis':
    case 'mapping':
      return 1;
    case 'validate':
    case 'validation':
    case 'review':
      return 2;
    case 'result':
    case 'export':
      return 3;
    default:
      return 0;
  }
}

export interface ModernizationWorkflowProps {
  currentStep: WorkflowStepId;
  completedSteps?: WorkflowStepId[];
  skippableSteps?: WorkflowStepId[];
  workflowType?: 'SCREENS' | 'PROGRAMS' | 'BMS_DSPF_TO_REACT' | 'BMS_DSPF_TO_FRONTEND' | 'COBOL_TO_JAVA';
  onStepClick?: (stepId: WorkflowStepId) => void;
  onActionClick?: () => void;
  actionLabel?: string;
  className?: string;
}

export const ModernizationWorkflow: React.FC<ModernizationWorkflowProps> = ({
  currentStep,
  completedSteps = [],
  skippableSteps = [],
  workflowType,
  onStepClick,
  onActionClick,
  actionLabel,
  className = '',
}) => {
  const steps =
    workflowType === 'PROGRAMS' || workflowType === 'COBOL_TO_JAVA'
      ? COBOL_WORKFLOW_STEPS
      : workflowType === 'SCREENS' ||
        workflowType === 'BMS_DSPF_TO_REACT' ||
        workflowType === 'BMS_DSPF_TO_FRONTEND'
      ? BMS_WORKFLOW_STEPS
      : WORKFLOW_STEPS;
  const isCobolWorkflow = workflowType === 'PROGRAMS' || workflowType === 'COBOL_TO_JAVA';
  const currentIndex = getStepIndex(currentStep, isCobolWorkflow);
  const currentStepInfo = steps[currentIndex] ?? steps[0];

  return (
    <div className={`bg-white border border-[#E2E8F0] rounded-xl overflow-hidden shadow-xs w-full ${className}`}>
      {/* Header */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-[#0F172A] tracking-tight">
            Modernization Workflow
          </h2>
        </div>
        <div className="inline-flex items-center space-x-1.5 bg-[#EEF1F6] border border-[#E2E8F0] px-2.5 py-1 rounded-md text-xs font-semibold text-[#21476D]">
          <span>Stage {currentIndex + 1} of {steps.length}</span>
          <span className="text-[#94A3B8]">•</span>
          <span>{currentStepInfo.label}</span>
        </div>
      </div>

      {/* Stepper Body */}
      <div className="px-4 sm:px-6 py-5">
        {/* Desktop Horizontal Stepper */}
        <div className="hidden lg:flex items-center justify-between relative overflow-x-auto pb-1">
          {steps.map((step, idx) => {
            const isStepCompleted = (i: number) =>
              i < currentIndex || completedSteps.includes(steps[i].id as WorkflowStepId);
            const isStepCompletedOrSkipped = (i: number) =>
              isStepCompleted(i) || skippableSteps.includes(steps[i].id as WorkflowStepId);
            const isCompleted = isStepCompleted(idx);
            const isCurrent = idx === currentIndex;
            const isReachable =
              idx === 0 ||
              idx <= currentIndex ||
              isCompleted ||
              steps.slice(0, idx).every((_, prevIdx) => isStepCompletedOrSkipped(prevIdx));

            return (
              <React.Fragment key={step.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (isReachable) onStepClick?.(step.id as WorkflowStepId);
                  }}
                  disabled={!onStepClick || !isReachable}
                  title={!isReachable ? 'Complete the previous step first' : undefined}
                  className={`flex items-start space-x-2.5 text-left transition-colors group ${
                    onStepClick && isReachable
                      ? 'cursor-pointer'
                      : !isReachable
                      ? 'cursor-not-allowed opacity-55'
                      : 'cursor-default'
                  }`}
                >
                  {/* Step Indicator */}
                  <div className="shrink-0 mt-0.5">
                    {isCompleted ? (
                      <div className="w-6 h-6 rounded-full bg-emerald-50 border border-emerald-300 text-[#059669] flex items-center justify-center">
                        <Check className="w-3.5 h-3.5 stroke-[2]" aria-hidden="true" />
                      </div>
                    ) : isCurrent ? (
                      <div className="w-6 h-6 rounded-full bg-[#EEF1F6] border-2 border-[#21476D] text-[#21476D] flex items-center justify-center">
                        <span className="w-2 h-2 bg-[#21476D] rounded-full"></span>
                      </div>
                    ) : (
                      <div className="w-6 h-6 rounded-full bg-white border border-[#E2E8F0] text-[#94A3B8] flex items-center justify-center">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1]"></span>
                      </div>
                    )}
                  </div>

                  {/* Step Labels */}
                  <div className="leading-tight min-w-0">
                    <p
                      className={`text-xs font-bold transition-colors ${
                        isCurrent
                          ? 'text-[#21476D]'
                          : isCompleted
                          ? 'text-[#0F172A]'
                          : 'text-[#64748B] group-hover:text-[#0F172A]'
                      }`}
                    >
                      {step.label}
                    </p>
                    <p className="text-[11px] font-normal text-[#64748B] truncate mt-0.5">
                      {step.sublabel}
                    </p>
                  </div>
                </button>

                {/* Connector line */}
                {idx < steps.length - 1 && (
                  <div
                    className={`flex-1 h-[2px] mx-3 lg:mx-5 rounded-full transition-colors ${
                      idx < currentIndex ? 'bg-[#059669]/40' : 'bg-[#E2E8F0]'
                    }`}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Mobile / Tablet Vertical Stepper */}
        <div className="lg:hidden space-y-2.5">
          {steps.map((step, idx) => {
            const isStepCompleted = (i: number) =>
              i < currentIndex || completedSteps.includes(steps[i].id as WorkflowStepId);
            const isStepCompletedOrSkipped = (i: number) =>
              isStepCompleted(i) || skippableSteps.includes(steps[i].id as WorkflowStepId);
            const isCompleted = isStepCompleted(idx);
            const isCurrent = idx === currentIndex;
            const isReachable =
              idx === 0 ||
              idx <= currentIndex ||
              isCompleted ||
              steps.slice(0, idx).every((_, prevIdx) => isStepCompletedOrSkipped(prevIdx));

            return (
              <button
                key={step.id}
                type="button"
                onClick={() => {
                  if (isReachable) onStepClick?.(step.id as WorkflowStepId);
                }}
                disabled={!onStepClick || !isReachable}
                title={!isReachable ? 'Complete the previous step first' : undefined}
                className={`w-full flex items-center space-x-3 p-2.5 rounded-lg text-left transition-colors ${
                  !isReachable
                    ? 'opacity-55 cursor-not-allowed text-[#64748B]'
                    : isCurrent
                    ? 'bg-[#EEF1F6] text-[#21476D]'
                    : 'hover:bg-[#F8FAFC] text-[#0F172A]'
                }`}
              >
                <div className="shrink-0">
                  {isCompleted ? (
                    <div className="w-6 h-6 rounded-full bg-emerald-50 border border-emerald-300 text-[#059669] flex items-center justify-center">
                      <Check className="w-3.5 h-3.5 stroke-[2]" aria-hidden="true" />
                    </div>
                  ) : isCurrent ? (
                    <div className="w-6 h-6 rounded-full bg-[#EEF1F6] border-2 border-[#21476D] text-[#21476D] flex items-center justify-center">
                      <span className="w-2 h-2 bg-[#21476D] rounded-full"></span>
                    </div>
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-white border border-[#E2E8F0] flex items-center justify-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1]"></span>
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold">{step.label}</p>
                  <p className="text-xs text-[#64748B] mt-0.5">{step.sublabel}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Footer Stage Summary */}
      <div className="mx-4 sm:mx-6 py-4 border-t border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-sm">
        <div className="space-y-0.5">
          <p className="text-[#0F172A] font-semibold text-sm">
            Current stage: <span className="text-[#244A70] font-bold">{currentStepInfo.label}</span>
          </p>
          <p className="text-[#475569] text-xs sm:text-sm leading-normal max-w-2xl text-pretty font-normal">{currentStepInfo.description}</p>
        </div>

        {(onActionClick || actionLabel) && (
          <button
            type="button"
            onClick={onActionClick}
            className="inline-flex items-center space-x-1.5 bg-primary hover:bg-primary-hover text-white text-xs sm:text-sm font-semibold h-9 px-4 rounded-lg shadow-xs hover:shadow-sm shrink-0 cursor-pointer transition-all active:scale-[0.98] group"
          >
            <span>{actionLabel ?? 'Open Project'}</span>
            <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};

export default ModernizationWorkflow;
