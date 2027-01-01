import * as XLSX from 'xlsx';

export function createReportWorksheet(
  title: string,
  data: object[],
  filters: string[] = []
): XLSX.WorkSheet {
  const headerRows: string[][] = [
    ['KLE College, Belagavi'],
    [title],
  ];
  if (filters.length > 0) {
    headerRows.push([`Filters: ${filters.join(' | ')}`]);
  }
  headerRows.push([]);

  const worksheet = XLSX.utils.aoa_to_sheet(headerRows);
  XLSX.utils.sheet_add_json(worksheet, data, {
    origin: `A${headerRows.length + 1}`,
  });
  return worksheet;
}

export function downloadStudentTemplate(): void {
  const sampleRows = [
    {
      'Admission No': 'KLE2026BCA199',
      'Register No': 'U15KL26BCA199',
      'Full Name': 'Ankitha Kulkarni',
      Course: 'BCA',
      Semester: 3,
      Division: 'A',
      'Roll No': 'BCAA19',
      Email: 'ankitha.k@klebelagavi.edu.in',
      Phone: '9845012345',
    },
    {
      'Admission No': 'KLE2026MCA199',
      'Register No': 'U15KL26MCA199',
      'Full Name': 'Pratik Patil',
      Course: 'MCA',
      Semester: 1,
      Division: 'A',
      'Roll No': 'MCAA19',
      Email: 'pratik.p@klebelagavi.edu.in',
      Phone: '9845054321',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Students_Template');
  XLSX.writeFile(wb, 'KLE_Student_Import_Template.xlsx');
}

export function downloadMarksTemplate(
  rows: Array<{ rollNumber: string; admissionNumber: string; fullName: string }>,
  fileName: string
): void {
  const sheetRows = rows.map((r) => ({
    'Roll No': r.rollNumber,
    'Admission No': r.admissionNumber,
    'Student Name': r.fullName,
    Marks: '',
    'Attendance Status': 'present',
  }));
  const ws = XLSX.utils.json_to_sheet(sheetRows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Marks_Template');
  XLSX.writeFile(wb, `${fileName}.xlsx`);
}

export async function parseSpreadsheetFile(
  file: File
): Promise<Array<Record<string, string>>> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
  });
  return raw.map((row) => {
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) {
      clean[key.trim()] = String(value ?? '').trim();
    }
    return clean;
  });
}

export function exportRowsToExcel(
  rows: Array<Record<string, string | number | null>>,
  sheetName: string,
  fileName: string
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, `${fileName}.xlsx`);
}
