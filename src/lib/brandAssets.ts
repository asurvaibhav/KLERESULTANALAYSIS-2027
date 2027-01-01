import { LOGO_ASPECT, logoUrl } from '@/src/assets/brand';
import type jsPDF from 'jspdf';

let logoDataUrlPromise: Promise<string> | undefined;

const PDF_MARGIN = (12 / 25.4) * 72;
const PDF_LOGO_HEIGHT = PDF_MARGIN;
const PDF_LOGO_WIDTH = PDF_LOGO_HEIGHT * LOGO_ASPECT;

export function loadBrandLogoDataUrl(): Promise<string> {
  if (!logoDataUrlPromise) {
    logoDataUrlPromise = fetch(logoUrl)
      .then((response) => {
        if (!response.ok) {
          throw new Error(`Unable to load the college logo (${response.status}).`);
        }
        return response.blob();
      })
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              if (typeof reader.result === 'string') {
                resolve(reader.result);
              } else {
                reject(new Error('Unable to convert the college logo to a data URL.'));
              }
            };
            reader.onerror = () => {
              reject(reader.error ?? new Error('Unable to read the college logo.'));
            };
            reader.readAsDataURL(blob);
          })
      )
      .catch((error: unknown) => {
        logoDataUrlPromise = undefined;
        throw error;
      });
  }
  return logoDataUrlPromise;
}

export function drawPdfBrandHeader(
  doc: jsPDF,
  logoDataUrl: string,
  details: {
    title: string;
    date: string;
    pageNumber: number;
    pageCount: number;
    filters?: string[];
  }
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - PDF_MARGIN * 2;
  doc.addImage(
    logoDataUrl,
    'PNG',
    PDF_MARGIN,
    PDF_MARGIN,
    PDF_LOGO_WIDTH,
    PDF_LOGO_HEIGHT
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(107, 107, 107);
  doc.text(details.date, pageWidth - PDF_MARGIN, PDF_MARGIN + 8, {
    align: 'right',
  });
  doc.text(
    `Page ${details.pageNumber} of ${details.pageCount}`,
    pageWidth - PDF_MARGIN,
    PDF_MARGIN + 22,
    { align: 'right' }
  );

  let textY = PDF_MARGIN + PDF_LOGO_HEIGHT + 15;
  const titleLines = doc.splitTextToSize(details.title, contentWidth);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(26, 26, 26);
  doc.text(titleLines, PDF_MARGIN, textY);
  textY += titleLines.length * 14;

  const filters = details.filters?.filter(Boolean) ?? [];
  if (filters.length > 0) {
    const filterLines = doc.splitTextToSize(
      `Filters: ${filters.join(' | ')}`,
      contentWidth
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(107, 107, 107);
    doc.text(filterLines, PDF_MARGIN, textY);
    textY += filterLines.length * 11;
  }

  const dividerY = textY + 6;
  doc.setDrawColor(245, 154, 51);
  doc.setLineWidth(0.75);
  doc.line(PDF_MARGIN, dividerY, pageWidth - PDF_MARGIN, dividerY);
  return dividerY + 15;
}
