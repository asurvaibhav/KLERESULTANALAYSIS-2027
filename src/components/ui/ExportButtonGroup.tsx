import React, { useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { Button } from './Button';

export interface ExportButtonGroupProps {
  onExportPdf?: () => void | Promise<void>;
  onExportExcel?: () => void | Promise<void>;
  onPrint?: () => void | Promise<void>;
  className?: string;
}

export const ExportButtonGroup: React.FC<ExportButtonGroupProps> = ({
  onExportPdf,
  onExportExcel,
  onPrint,
  className = '',
}) => {
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [loadingExcel, setLoadingExcel] = useState(false);

  const handlePdf = async () => {
    if (!onExportPdf) return;
    try {
      setLoadingPdf(true);
      await onExportPdf();
    } finally {
      setLoadingPdf(false);
    }
  };

  const handleExcel = async () => {
    if (!onExportExcel) return;
    try {
      setLoadingExcel(true);
      await onExportExcel();
    } finally {
      setLoadingExcel(false);
    }
  };

  return (
    <div className={`flex items-center gap-2 ${className}`}>
      {onExportPdf && (
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Download className="h-4 w-4" strokeWidth={1.75} />}
          loading={loadingPdf}
          onClick={handlePdf}
        >
          Export PDF
        </Button>
      )}
      {onExportExcel && (
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />}
          loading={loadingExcel}
          onClick={handleExcel}
        >
          Export Excel
        </Button>
      )}
      {onPrint && (
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<Printer className="h-4 w-4" strokeWidth={1.75} />}
          onClick={onPrint}
        >
          Print
        </Button>
      )}
    </div>
  );
};
