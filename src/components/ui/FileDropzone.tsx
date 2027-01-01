import React, { useRef, useState } from 'react';
import { FileSpreadsheet, Upload, X } from 'lucide-react';
import { cn } from '@/src/lib/format';

export interface FileDropzoneProps {
  accept?: string;
  label?: string;
  helperText?: string;
  selectedFile: File | null;
  onFileSelect: (file: File | null) => void;
  disabled?: boolean;
}

export const FileDropzone: React.FC<FileDropzoneProps> = ({
  accept = '.xlsx,.xls,.csv',
  label = 'Upload Spreadsheet',
  helperText = 'Drag and drop an .xlsx, .xls, or .csv file here, or click to browse.',
  selectedFile,
  onFileSelect,
  disabled = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled) return;
    const file = e.dataTransfer.files?.[0];
    if (file) onFileSelect(file);
  };

  return (
    <div className="flex flex-col gap-2 w-full">
      {label && (
        <span className="text-[13px] font-bold text-ink-900">{label}</span>
      )}
      {selectedFile ? (
        <div className="flex items-center justify-between gap-3 p-4 rounded-[14px] border border-primary-500/40 bg-primary-50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-[10px] bg-primary-500 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[14px] font-bold text-ink-900 truncate">
                {selectedFile.name}
              </p>
              <p className="text-[12px] text-ink-500 tabular-nums">
                {(selectedFile.size / 1024).toFixed(1)} KB
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onFileSelect(null)}
            aria-label="Remove selected file"
            className="h-8 w-8 rounded-[8px] flex items-center justify-center text-ink-500 hover:bg-white hover:text-danger transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={disabled ? -1 : 0}
          onClick={() => !disabled && inputRef.current?.click()}
          onKeyDown={(e) => {
            if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={cn(
            'border-2 border-dashed rounded-[16px] p-6 flex flex-col items-center justify-center text-center gap-2 transition-colors cursor-pointer',
            dragging
              ? 'border-primary-500 bg-primary-50'
              : 'border-[#E0E0E0] bg-[#FAFAFA] hover:border-primary-500/60 hover:bg-primary-50/40',
            disabled && 'opacity-50 cursor-not-allowed'
          )}
        >
          <div className="h-11 w-11 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center">
            <Upload className="h-5 w-5" />
          </div>
          <p className="text-[14px] font-bold text-ink-900">
            Click to select file or drop here
          </p>
          <p className="text-[12px] text-ink-500 max-w-md">{helperText}</p>
        </div>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          onFileSelect(file);
          e.target.value = '';
        }}
      />
    </div>
  );
};
