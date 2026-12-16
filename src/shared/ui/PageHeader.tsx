import React from 'react';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  actions,
  badge,
  className = '',
}) => {
  return (
    <div className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 ${className}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center flex-wrap gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A] min-w-0">{title}</h1>
          {badge}
        </div>
        {subtitle?.trim() && (
          <p className="mt-1 text-xs sm:text-sm text-[#64748B] max-w-4xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0 max-w-full lg:shrink-0 self-start lg:self-center">
          {actions}
        </div>
      )}
    </div>
  );
};

export default PageHeader;
