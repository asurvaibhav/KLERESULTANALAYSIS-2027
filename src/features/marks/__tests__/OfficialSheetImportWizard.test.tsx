// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { OfficialSheetImportWizard } from '@/src/features/marks/components/OfficialSheetImportWizard';
import type { ValidateImportResponse } from '@/src/services/resultBackendService';
import type { AuthUser } from '@/src/types';

const TEST_USER: AuthUser = {
  id: 1,
  collegeId: 1,
  username: 'admin',
  email: 'admin@kle.edu',
  fullName: 'Admin User',
  designation: 'Admin',
  department: 'BBA',
  employeeCode: 'EMP01',
  accountStatus: 'active',
  roles: ['COLLEGE_ADMIN'],
  permissions: ['MARKS_IMPORT', 'MARKS_IMPORT_APPROVE'],
  scopes: [],
  lastLoginAt: null,
};

const MASTERS = {
  academicYears: [
    {
      id: 1,
      collegeId: 1,
      yearLabel: '2026-27',
      startDate: '2026-06-01',
      endDate: '2027-05-31',
      status: 'CURRENT' as const,
      isCurrent: true,
    },
  ],
  courses: [
    {
      id: 10,
      collegeId: 1,
      programmeLevelId: 1,
      courseCode: 'BBA',
      courseName: 'Bachelor of Business Administration',
      durationSemesters: 6,
      isActive: true,
    },
  ],
  semesters: [
    {
      id: 100,
      courseId: 10,
      semesterNumber: 1,
      semesterName: 'Semester I',
      isActive: true,
    },
  ],
  divisions: [
    {
      id: 1000,
      courseId: 10,
      semesterId: 100,
      divisionCode: 'A',
      divisionName: 'Division A',
      isActive: true,
    },
  ],
  subjects: [
    {
      id: 500,
      courseId: 10,
      subjectCode: 'FM',
      subjectName: 'Financial Management',
      subjectCategory: 'core' as const,
      credits: 4,
      isSpecialSubject: false,
      isActive: true,
    },
  ],
  examTypes: [
    {
      id: 50,
      collegeId: 1,
      examTypeCode: 'IA1',
      examTypeName: 'Internal Assessment 1',
      category: 'INTERNAL' as const,
      defaultSequence: 1,
      isActive: true,
    },
  ],
};

const EXAMS = [
  {
    id: 200,
    academicYearId: 1,
    courseId: 10,
    examTypeId: 50,
    semesterTerm: 'ODD' as const,
    examName: 'IA1 Odd 2026',
    examSequence: 1,
    startDate: '2026-08-01',
    endDate: '2026-08-10',
    status: 'OPEN' as const,
  },
];

describe('OfficialSheetImportWizard UI', () => {
  afterEach(() => {
    cleanup();
  });

  it('disables commit button while validation errors exist', () => {
    const previewWithErrors: ValidateImportResponse = {
      batchId: 'batch-err',
      status: 'validated',
      expiresAt: null,
      summary: {
        totalRows: 2,
        validRows: 1,
        errorRows: 1,
        missingStudents: 0,
        parserErrorCount: 0,
        parserWarningCount: 0,
      },
      classSummary: null,
      reconciliation: [],
      missingEnrolments: [],
      rows: [
        {
          row_number: 2,
          roll_number: 'BBA99',
          division_code: 'A',
          student_name: 'Student 01',
          specialisation_name: '',
          enrolment_id: null,
          computed_total: 0,
          computed_max: 0,
          computed_percent: null,
          computed_result: 'INCOMPLETE',
          sheet_total: null,
          sheet_percent: null,
          sheet_result: null,
          issues: [
            {
              level: 'error',
              code: 'UNKNOWN_ROLL',
              message: 'Roll number not found.',
            },
          ],
        },
      ],
      parserErrors: [],
      parserWarnings: [],
    };

    render(
      <MemoryRouter>
        <OfficialSheetImportWizard
          user={TEST_USER}
          masters={MASTERS}
          exams={EXAMS}
          isAdmin
          canDirectApprove
          lockedCourseId={10}
          initialPreview={previewWithErrors}
          initialStep={3}
        />
      </MemoryRouter>
    );

    const commitBtn = screen.getByRole('button', { name: 'Commit Import' }) as HTMLButtonElement;
    expect(commitBtn.disabled).toBe(true);
    expect(screen.getByText('Commit is blocked while errors remain.')).toBeTruthy();
  });

  it('preserves typing focus in subject code mapping input', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['S. No.', 'Roll No', 'Name', 'MYSTERY (40)'],
      [1, 'BBA01', 'Student 01', 28],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const file = new File([out], 'synthetic.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    // Ensure File.arrayBuffer works in jsdom
    Object.defineProperty(file, 'arrayBuffer', {
      value: vi.fn().mockResolvedValue(out),
    });

    render(
      <MemoryRouter>
        <OfficialSheetImportWizard
          user={TEST_USER}
          masters={MASTERS}
          exams={EXAMS}
          isAdmin
          canDirectApprove
          lockedCourseId={10}
          initialStep={1}
        />
      </MemoryRouter>
    );

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });

    const codeInput = await waitFor(() =>
      screen.getByLabelText('Subject code for column MYSTERY (40)')
    );
    codeInput.focus();
    expect(document.activeElement).toBe(codeInput);

    fireEvent.change(codeInput, { target: { value: 'F' } });
    expect(document.activeElement).toBe(codeInput);
    fireEvent.change(codeInput, { target: { value: 'FM' } });
    expect(document.activeElement).toBe(codeInput);
    expect((codeInput as HTMLInputElement).value).toBe('FM');
  });
});
