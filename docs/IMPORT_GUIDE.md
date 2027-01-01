# Mark Sheet Import Guide

This guide describes how to upload, validate, reconcile, and commit official internal-assessment mark sheets (.xlsx or .xls).

## Who Can Import

- **Faculty / Subject In-charge**: Can upload and validate sheets for their assigned course and offerings (requires `MARKS_IMPORT`).
- **College Admin / Super Admin**: Can upload and validate sheets for their course scope, map or create missing subjects, optionally create provisional students, and directly approve official sheets (requires `MARKS_IMPORT_APPROVE`).

## File Requirements and Limits

- Supported formats: `.xlsx` and `.xls`
- Maximum file size: **5 MB**
- Maximum student rows: **1,000**
- Maximum subject columns: **15**
- Formulas are never evaluated. Upload workbooks containing saved cell values.
- Accepted subject cell values: numbers (including decimals like `3.5`), `AB` / `ABSENT`, `NE`, `MPC` (case-insensitive). Blank cells are recorded as `PENDING` with a warning, never `0`. Any other text is rejected with row and column details.

## Recognised Headers

The importer scans the first 12 rows to locate the header row by text (at least 3 recognised headers). Merged title rows, blank rows, and repeated header rows inside the data are skipped automatically.

Common recognised aliases include:
- Serial / Rank: `S. No.`, `SL`, `Rank`
- Roll Number: `Roll No`, `Roll No.`, `III Sem Roll No.`
- Student Name: `Name`, `First Name`, `Student Name`, `NAME OF THE STUDENT`
- Division / Specialisation: `Div`, `Division`, `Specialisation`
- Summary columns: `Total`, `Total (160)`, `Total (210)`, `%`, `Percentage`, `Result`
- Subject aliases: `BA` / `BA-I`, `CI` / `CI -I`, `MP&A` / `MPA`, `ENG` / `English`, `PIEM` / `PEIM`

If a trailing table begins with `Specialisation`, it is parsed as a suggested specialisation-to-elective mapping and is never imported as student rows.

## Four-Step Import Workflow

### Step 1: Context
Select the current Academic Year, Course (locked for College Admin), Semester, Exam Instance, and Division (choose a specific division or "From Div column in sheet"). Context is never guessed from the filename.

### Step 2: Upload and Mapping
Drop the `.xlsx` or `.xls` workbook. Review the detected header row (editable if needed) and verify each column's role, subject code, and maximum marks.
- For unknown subject columns, either map them to an existing subject (saving the alias for future imports) or create a new subject (admins only). Newly created subjects use their code as a temporary name and display a "Full name needed" badge in Institution Masters until updated.
- If header max marks, a max-marks sub-row, or existing assessment configs disagree, the wizard shows an error naming both values.

### Step 3: Validate and Preview
Click **Validate & Preview** to send the grid to the `marks-import-validate` Edge Function. All calculations, roll matching, name similarity warnings, and reconciliation checks are computed by PostgreSQL.
- Review summary cards: Rows Read, Matched/Valid, Errors, Warnings, and Missing from Sheet.
- Check the **Reconciliation Differences** panel for any mismatch between written sheet totals/percentages/results and computed values. The system calculation is always kept.
- Filter validation issues by All, Errors, or Warnings, and download the Excel issue report if corrections are needed. Exported cells are formula-injection escaped.

### Step 4: Confirm and Commit
All confirmation checkboxes begin unchecked:
- **Overwrite existing draft marks**: Replaces draft marks only; approved marks are never overwritten.
- **Create missing students as provisional (admin)**: Adds unmatched roll numbers with a provisional flag.
- **Create missing subjects, offerings and assessment configs (admin)**: Creates missing academic records when needed.
- **Import as approved (official sheet)**: Available only to College Admin and Super Admin. Requires an explicit confirmation dialog because it bypasses the review queue and is recorded in the audit log.

Commit is blocked whenever any error remains. Warnings may be accepted. After committing, use the direct links to open the **Result Sheet** or the **Review Queue**.

## Local Dry-Run Testing (Offline)

You can test the shared sheet parser and SQL-matching calculation rules locally against a workbook without any database connection, network call, or output of student names:

```bash
npm run import:dry-run -- samples/private/bba_sem3.xlsx --max "FM=40,PIEM=40,HRM=40,QT=20,ENG=20" --pass-percent 50 --semester III
```

### Options
- `--max "CODE=NUM,..."`: Expected maximum marks per subject (cross-checked against header and max-marks row values).
- `--pass-percent <number>`: Passing percentage per subject (default `50`; passing marks round up to the nearest `0.5`, matching SQL).
- `--semester <label>`: Optional semester label (e.g., `I`, `III`, `V`). Passing `V` (or having a `Specialisation` column or mapping table) prints the specialisation summary.
- `--sheet <name>`: Worksheet name to read (default: first sheet).
- `--header-row <n>`: Override the detected 1-based header row.
- `--debug-row <n>`: Print one row's subject marks and computed result with both name and roll number replaced by `[MASKED]`. Invalid non-numeric cell values are masked as `[INVALID]`.
- `--allow-any-path`: Allow testing a file outside `samples/private/`. Git-tracked files are always refused even with this flag.

### Reading the Output
- **Detected header row & Column mapping**: Confirms which row was detected as the header, whether a max-marks sub-row was found, and how each column was classified.
- **Rows**: Shows total student rows parsed, repeated header rows skipped, and title/blank/footer rows skipped.
- **Subjects found**: Lists detected subjects with their maximum marks and passing marks at `--pass-percent`. If a subject has no max marks from the sheet or `--max`, affected students evaluate as `INCOMPLETE`.
- **Cell status counts**: Totals for numeric (`PRESENT`), `AB`, `NE`, `MPC`, blank (`PENDING`), and invalid cells.
- **Computed results**: Enrolled and appeared counts, `PASS`, `FAIL` (including `AB`, `NE`, and `MPC`, which count as `0`), `INCOMPLETE` (any blank/invalid/missing-max subject), fully absent/not-eligible counts, and pass percentages both ways (`of appeared` and `of enrolled`).
- **Reconciliation against sheet columns**: Counts how many rows' written `Total` or `Result` differ from the recalculated values, plus a small histogram of `sheet - recalculated` total differences and the maximum absolute difference.
- **Parser issues (counts only)**: Aggregate counts of errors and warnings grouped by issue code (raw messages are omitted so misaligned cells cannot expose student text).
- **Specialisation summary (Semester V layout)**: Counts of students per specialisation and the parsed specialisation-to-elective mapping table.

## Privacy

Real mark sheets must never be committed to source control. Place local reference sheets only inside the git-ignored `samples/private/` folder. Server logs record batch counts only and never log student names, marks, or individual row data.

