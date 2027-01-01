import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { drawPdfBrandHeader, loadBrandLogoDataUrl } from '@/src/lib/brandAssets';

export interface PdfReportOptions {
  title: string;
  subtitle?: string;
  academicYearLabel: string;
  filtersSummary?: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  fileName: string;
}

export async function exportTableToPdf(options: PdfReportOptions): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });

  const logoDataUrl = await loadBrandLogoDataUrl();
  const date = new Date().toLocaleDateString('en-IN');
  const filters = [
    `Academic Year: ${options.academicYearLabel}`,
    options.subtitle,
    options.filtersSummary,
  ]
    .filter(Boolean)
    .map(String);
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
    body: options.rows,
    styles: {
      font: 'helvetica',
      fontSize: 9,
      cellPadding: 6,
      textColor: [26, 26, 26],
    },
    headStyles: {
      fillColor: [245, 154, 51],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [255, 247, 234],
    },
    margin: { left: 34, right: 34, bottom: 34 },
  });

  const pageCount = doc.getNumberOfPages();
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    doc.setPage(pageNumber);
    drawPdfBrandHeader(doc, logoDataUrl, {
      title: options.title,
      date,
      pageNumber,
      pageCount,
      filters,
    });
  }

  doc.save(`${options.fileName}.pdf`);
}
