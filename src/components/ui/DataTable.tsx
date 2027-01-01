import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
} from 'lucide-react';
import { MOTION_EASE } from '@/src/lib/motion';
import { cn } from '@/src/lib/format';
import { EmptyState } from './EmptyState';
import { TableSkeleton } from './Skeleton';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
  hideable?: boolean;
  defaultHidden?: boolean;
  className?: string;
}

export interface DataTableProps<T> {
  data: T[];
  columns: DataTableColumn<T>[];
  rowKey: (row: T, index: number) => string | number;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  pageSize?: number;
  showColumnToggle?: boolean;
  toolbar?: React.ReactNode;
  rowActions?: (row: T) => React.ReactNode;
  onRowClick?: (row: T) => void;
  stickyHeader?: boolean;
}

type SortDir = 'asc' | 'desc' | null;

export function DataTable<T>({
  data,
  columns,
  rowKey,
  loading = false,
  emptyTitle = 'No records found',
  emptyDescription = 'Adjust your filters or add a new record to get started.',
  emptyActionLabel,
  onEmptyAction,
  pageSize: initialPageSize = 10,
  showColumnToggle = true,
  toolbar,
  rowActions,
  onRowClick,
  stickyHeader = true,
}: DataTableProps<T>) {
  const prefersReducedMotion = useReducedMotion();
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(
    () => new Set(columns.filter((c) => c.defaultHidden).map((c) => c.key))
  );

  const visibleColumns = useMemo(
    () => columns.filter((col) => !hiddenKeys.has(col.key)),
    [columns, hiddenKeys]
  );

  const sortedData = useMemo(() => {
    if (!sortKey || !sortDir) return data;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return data;
    const getter = col.sortValue;
    return [...data].sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      const sa = String(av).toLowerCase();
      const sb = String(bv).toLowerCase();
      return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });
  }, [data, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, safePage, pageSize]);

  const handleSort = (key: string) => {
    if (sortKey !== key) {
      setSortKey(key);
      setSortDir('asc');
    } else if (sortDir === 'asc') {
      setSortDir('desc');
    } else {
      setSortKey(null);
      setSortDir(null);
    }
    setPage(1);
  };

  const toggleColumn = (key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  if (loading) {
    return <TableSkeleton rows={6} columns={Math.min(columns.length, 6)} />;
  }

  return (
    <div className="bg-white rounded-[18px] shadow-card border border-[#ECECEC]/80 flex flex-col overflow-hidden">
      {(toolbar || showColumnToggle) && (
        <div className="px-5 py-3.5 border-b border-[#ECECEC] flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
            {toolbar}
          </div>
          {showColumnToggle && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setColMenuOpen((o) => !o)}
                aria-expanded={colMenuOpen}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[10px] border border-[#ECECEC] bg-white hover:bg-[#F7F7F8] text-[13px] font-bold text-ink-700 cursor-pointer"
              >
                <Columns3 className="h-4 w-4 text-ink-500" />
                <span>Columns</span>
              </button>
              {colMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-52 bg-white border border-[#ECECEC] rounded-[14px] shadow-card-hover p-2 z-30">
                  {columns
                    .filter((c) => c.hideable !== false)
                    .map((col) => {
                      const visible = !hiddenKeys.has(col.key);
                      return (
                        <label
                          key={col.key}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-[8px] hover:bg-[#F7F7F8] text-[13px] text-ink-900 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={visible}
                            onChange={() => toggleColumn(col.key)}
                            className="accent-[#F59A33]"
                          />
                          <span className="truncate">{col.header}</span>
                        </label>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {sortedData.length === 0 ? (
        <div className="p-4">
          <EmptyState
            title={emptyTitle}
            description={emptyDescription}
            actionLabel={emptyActionLabel}
            onAction={onEmptyAction}
          />
        </div>
      ) : (
        <>
          <div className="w-full overflow-x-auto max-h-[560px]">
            <table className="w-full border-collapse text-left">
              <thead
                className={cn(
                  'bg-[#FAFAFA] border-b border-[#ECECEC]',
                  stickyHeader && 'sticky top-0 z-10'
                )}
              >
                <tr>
                  {visibleColumns.map((col) => {
                    const isSorted = sortKey === col.key;
                    const alignClass =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                        ? 'text-center'
                        : 'text-left';
                    return (
                      <th
                        key={col.key}
                        scope="col"
                        className={cn(
                          'px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 whitespace-nowrap',
                          alignClass,
                          col.className
                        )}
                      >
                        {col.sortable && col.sortValue ? (
                          <button
                            type="button"
                            onClick={() => handleSort(col.key)}
                            className={cn(
                              'inline-flex items-center gap-1 hover:text-ink-900 cursor-pointer transition-colors',
                              col.align === 'right' && 'flex-row-reverse'
                            )}
                          >
                            <span>{col.header}</span>
                            <motion.span
                              animate={{ rotate: isSorted && sortDir === 'desc' ? 180 : 0 }}
                              transition={{ duration: 0.15 }}
                              className="inline-flex items-center"
                            >
                              {isSorted && sortDir === 'asc' ? (
                                <ArrowUp className="h-3.5 w-3.5 text-primary-600" />
                              ) : isSorted && sortDir === 'desc' ? (
                                <ArrowDown className="h-3.5 w-3.5 text-primary-600" />
                              ) : (
                                <ArrowUpDown className="h-3.5 w-3.5 text-ink-300" />
                              )}
                            </motion.span>
                          </button>
                        ) : (
                          col.header
                        )}
                      </th>
                    );
                  })}
                  {rowActions && (
                    <th
                      scope="col"
                      className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 text-right whitespace-nowrap no-print"
                    >
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <motion.tbody
                key={`${safePage}-${sortKey ?? 'none'}-${sortDir ?? 'none'}`}
                initial={prefersReducedMotion ? false : { opacity: 0.6 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.18, ease: MOTION_EASE }}
                className="divide-y divide-[#F0F0F2]"
              >
                {paginatedRows.map((row, idx) => (
                  <tr
                    key={rowKey(row, idx)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      'h-12 even:bg-[#FAFAFA]/50 transition-colors hover:bg-[#F7F7F8]',
                      onRowClick && 'cursor-pointer'
                    )}
                  >
                    {visibleColumns.map((col) => {
                      const alignClass =
                        col.align === 'right'
                          ? 'text-right tabular-nums'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                      return (
                        <td
                          key={col.key}
                          className={cn(
                            'px-4 py-2.5 text-[14px] text-ink-900 font-normal align-middle',
                            alignClass,
                            col.className
                          )}
                        >
                          {col.render(row)}
                        </td>
                      );
                    })}
                    {rowActions && (
                      <td
                        className="px-4 py-2.5 text-right align-middle whitespace-nowrap no-print"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {rowActions(row)}
                      </td>
                    )}
                  </tr>
                ))}
              </motion.tbody>
            </table>
          </div>

          <div className="px-5 py-3 border-t border-[#ECECEC] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-500 no-print">
            <div className="flex items-center gap-2 tabular-nums">
              <span>
                Showing {(safePage - 1) * pageSize + 1}–
                {Math.min(safePage * pageSize, sortedData.length)} of{' '}
                {sortedData.length}
              </span>
              <span aria-hidden="true">·</span>
              <label className="inline-flex items-center gap-1.5">
                <span>Rows:</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  aria-label="Rows per page"
                  className="bg-white border border-[#ECECEC] rounded-[8px] px-2 py-1 text-[12px] text-ink-900"
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                </select>
              </label>
            </div>

            <div className="flex items-center gap-1.5 tabular-nums">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="h-8 w-8 rounded-[8px] border border-[#ECECEC] bg-white flex items-center justify-center text-ink-700 hover:bg-[#F7F7F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2 font-bold text-ink-900">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="h-8 w-8 rounded-[8px] border border-[#ECECEC] bg-white flex items-center justify-center text-ink-700 hover:bg-[#F7F7F8] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
