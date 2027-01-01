import React from 'react';
import { Breadcrumbs, type BreadcrumbItem } from '@/src/components/ui/Breadcrumbs';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  breadcrumbs?: BreadcrumbItem[];
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  breadcrumbs,
  actions,
}) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <Breadcrumbs items={breadcrumbs} />
        )}
        <h1 className="text-[28px] leading-[34px] font-extrabold text-ink-900 tracking-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="text-[14px] leading-[22px] text-ink-500 mt-1">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex items-center gap-2.5 flex-wrap shrink-0 no-print">
          {actions}
        </div>
      )}
    </div>
  );
};
