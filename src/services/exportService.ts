import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { drawPdfBrandHeader, loadBrandLogoDataUrl } from '@/src/lib/brandAssets';
import type { AuthUser } from '@/src/types';

export interface ExportPdfOptions {
  title: string;
  columns: string[];
  rows: (string | number)[][];
  filtersUsed?: Array<{ label: string; value: string }>;
  user?: AuthUser | null;
}

export interface ExportExcelOptions {
  title?: string;
  filename?: string;
  sheetName?: string;
  columns?: string[];
  headers?: string[];
  rows: (string | number)[][];
  filtersUsed?: Array<{ label: string; value: string }>;
  user?: AuthUser | null;
}

export interface TriggerPrintOptions {
  title: string;
  user?: AuthUser | null;
}

class ExportService {
  async exportPdf(options: ExportPdfOptions): Promise<void> {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: 'a4',
    });

    const primaryColor: [number, number, number] = [245, 154, 51]; // #F59A33
    const inkColor: [number, number, number] = [26, 26, 26];
    const logoDataUrl = await loadBrandLogoDataUrl();
    const date = new Date().toLocaleDateString('en-IN');
    const filters = options.filtersUsed?.map((f) => `${f.label}: ${f.value}`);
    const startY =
      drawPdfBrandHeader(doc, logoDataUrl, {
        title: options.title,
        date,
        pageNumber: 1,
        pageCount: 1,
        filters,
      }) + 8;

    autoTable(doc, {
      startY,
      head: [options.columns],
      body: options.rows.map((row) => row.map((val) => String(val ?? ''))),
      theme: 'grid',
      headStyles: {
        fillColor: primaryColor,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 9,
      },
      styles: {
        font: 'Helvetica',
        fontSize: 8.5,
        cellPadding: 5,
        textColor: inkColor,
      },
      alternateRowStyles: {
        fillColor: [254, 247, 238],
      },
      margin: { left: 34, right: 34, bottom: 34 },
    });

    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      drawPdfBrandHeader(doc, logoDataUrl, {
        title: options.title,
        date,
        pageNumber: i,
        pageCount,
        filters,
      });
    }

    const safeFilename = options.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    doc.save(`${safeFilename}.pdf`);
  }

  async exportExcel(options: ExportExcelOptions): Promise<void> {
    const wb = XLSX.utils.book_new();
    const docTitle = options.title || options.filename || 'Report';
    const headerRow = options.columns || options.headers || [];

    const data: (string | number)[][] = [
      ['KLE College, Belagavi'],
      [docTitle],
    ];

    if (options.filtersUsed && options.filtersUsed.length > 0) {
      data.push([
        options.filtersUsed.map((f) => `${f.label}: ${f.value}`).join(' | '),
      ]);
    }
    data.push([]);
    data.push(headerRow);

    for (const r of options.rows) {
      data.push(r);
    }

    const ws = XLSX.utils.aoa_to_sheet(data);
    XLSX.utils.book_append_sheet(wb, ws, options.sheetName || 'Summary');

    const baseName = (options.filename || docTitle)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const cleanFilename = baseName.endsWith('.xlsx')
      ? baseName
      : `${baseName}.xlsx`;
    XLSX.writeFile(wb, cleanFilename);
  }

  triggerPrint(options: TriggerPrintOptions): void {
    const originalTitle = document.title;
    if (options.title) {
      document.title = `${options.title} — KLE College`;
    }
    window.print();
    if (options.title) {
      setTimeout(() => {
        document.title = originalTitle;
      }, 500);
    }
  }
}

export const exportService = new ExportService();
