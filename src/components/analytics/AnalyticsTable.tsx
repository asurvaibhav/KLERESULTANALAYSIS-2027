import React, { useState } from 'react';
import { Search, Filter, MoreHorizontal, ChevronLeft, ChevronRight } from 'lucide-react';
import type { TableColumn } from './types';

export interface AnalyticsTableProps<T> {
  title: string;
  subtitle?: string;
  data: T[];
  columns: TableColumn<T>[];
  searchKey?: string;
  onSearchChange?: (val: string) => void;
  loading?: boolean;
  emptyMessage?: string;
}

export function AnalyticsTable<T extends { id: string | number }>({
  title,
  subtitle,
  data,
  columns,
  loading,
  emptyMessage = 'No matching records found',
}: AnalyticsTableProps<T>) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedIds, setSelectedIds] = useState<Array<string | number>>([]);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const filteredData = data.filter((row) => {
    if (!searchTerm) return true;
    return Object.values(row).some((val) =>
      String(val ?? '').toLowerCase().includes(searchTerm.toLowerCase())
    );
  });

  const totalPages = Math.ceil(filteredData.length / pageSize) || 1;
  const paginatedData = filteredData.slice((page - 1) * pageSize, page * pageSize);

  const toggleSelectAll = () => {
    if (selectedIds.length === paginatedData.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedData.map((r) => r.id));
    }
  };

  const toggleSelectRow = (id: string | number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  return (
    <div className="bg-white rounded-[20px] border border-[#EDEDED] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_rgba(30,20,0,0.04)] overflow-hidden">
      <div className="p-5 md:p-6 pb-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-[#EFEFEF]">
        <div>
          <h3 className="text-[16px] font-bold text-[#1A1A1A]">{title}</h3>
          {subtitle && <p className="text-[12px] text-[#8A8A8A] mt-0.5">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <div className="relative flex-1 md:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8A8A8A]" />
            <input
              type="text"
              placeholder="Search records..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-10 pl-9 pr-4 bg-[#F4F4F5] rounded-xl text-[13px] text-[#1A1A1A] placeholder-[#8A8A8A] border border-transparent focus:border-[#F59A33] focus:bg-white focus:outline-none transition-all"
            />
          </div>
          <button
            type="button"
            aria-label="Filter records"
            className="h-10 px-3.5 bg-[#F4F4F5] hover:bg-[#ECECEC] rounded-xl text-[#1A1A1A] text-[13px] font-bold flex items-center gap-2 transition-colors"
          >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">Filter</span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#FAFAFA] border-b border-[#EFEFEF] h-[40px]">
              <th className="w-12 px-4">
                <input
                  type="checkbox"
                  aria-label="Select all rows"
                  checked={paginatedData.length > 0 && selectedIds.length === paginatedData.length}
                  onChange={toggleSelectAll}
                  className="rounded border-[#B5B5B5] text-[#F59A33] focus:ring-[#F59A33]"
                />
              </th>
              {columns.map((col) => (
                <th
                  key={String(col.key)}
                  className="px-4 text-[12px] font-bold text-[#8A8A8A] uppercase tracking-wider"
                >
                  {col.header}
                </th>
              ))}
              <th className="w-12 px-4" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFEFEF]">
            {loading ? (
              <tr>
                <td colSpan={columns.length + 2} className="py-12 text-center text-[#8A8A8A]">
                  Loading records...
                </td>
              </tr>
            ) : paginatedData.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 2} className="py-12 text-center text-[#8A8A8A]">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginatedData.map((row) => {
                const isSelected = selectedIds.includes(row.id);
                return (
                  <tr
                    key={row.id}
                    className={`hover:bg-[#FAFAFA] transition-colors h-[48px] ${
                      isSelected ? 'bg-[#FFF9F0]' : ''
                    }`}
                  >
                    <td className="px-4">
                      <input
                        type="checkbox"
                        aria-label={`Select row ${row.id}`}
                        checked={isSelected}
                        onChange={() => toggleSelectRow(row.id)}
                        className="rounded border-[#B5B5B5] text-[#F59A33] focus:ring-[#F59A33]"
                      />
                    </td>
                    {columns.map((col) => (
                      <td key={String(col.key)} className="px-4 text-[13px] text-[#1A1A1A]">
                        {col.render ? col.render(row) : String(row[col.key as keyof T] ?? '')}
                      </td>
                    ))}
                    <td className="px-4 text-right">
                      <button
                        type="button"
                        aria-label="Row actions"
                        className="p-1 rounded-lg text-[#8A8A8A] hover:bg-[#F4F4F5] hover:text-[#1A1A1A]"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="p-4 bg-white border-t border-[#EFEFEF] flex items-center justify-between text-[13px] text-[#8A8A8A]">
        <div>
          Showing {filteredData.length === 0 ? 0 : (page - 1) * pageSize + 1} to{' '}
          {Math.min(page * pageSize, filteredData.length)} of {filteredData.length} entries
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="p-2 rounded-lg bg-[#F4F4F5] disabled:opacity-40 hover:bg-[#ECECEC] text-[#1A1A1A]"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-bold text-[#1A1A1A]">
            Page {page} of {totalPages || 1}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="p-2 rounded-lg bg-[#F4F4F5] disabled:opacity-40 hover:bg-[#ECECEC] text-[#1A1A1A]"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
