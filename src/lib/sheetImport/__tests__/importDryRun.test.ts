import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  calcDefaultPassingMarks,
  parseMaxMarksArg,
  runDryRunOnGrid,
  validateInputPath,
} from '../../../../scripts/import-dry-run.ts';

const tempDirs: string[] = [];

function createTempWorkbook(
  fileName: string,
  aoa: (string | number)[][],
  sheetName = 'Marks'
): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'kle-dry-run-'));
  tempDirs.push(dir);
  const fullPath = path.join(dir, fileName);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  writeFileSync(fullPath, buf);
  return fullPath;
}

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('import-dry-run local CLI and calculator', () => {
  it('computes passing marks and parses --max matching SQL rules', () => {
    expect(calcDefaultPassingMarks(40, 50)).toBe(20);
    expect(calcDefaultPassingMarks(20, 50)).toBe(10);
    expect(calcDefaultPassingMarks(25, 50)).toBe(12.5);
    expect(calcDefaultPassingMarks(15, 50)).toBe(7.5);
    expect(calcDefaultPassingMarks(null, 50)).toBeNull();

    expect(parseMaxMarksArg('FM=40,PIEM=40,HRM=40,QT=20,ENG=20')).toEqual({
      FM: 40,
      PIEM: 40,
      HRM: 40,
      QT: 20,
      ENG: 20,
    });
  });

  it('computes aggregates, reconciliation histograms, and never prints student names or rolls', () => {
    const sentinelNames = [
      'SYNTH_ALPHA_NAME',
      'SYNTH_BETA_NAME',
      'SYNTH_GAMMA_NAME',
      'SYNTH_DELTA_NAME',
      'SYNTH_EPSILON_NAME',
    ];
    const sentinelRolls = [
      'ROLL_SENT_001',
      'ROLL_SENT_002',
      'ROLL_SENT_003',
      'ROLL_SENT_004',
      'ROLL_SENT_005',
    ];

    const grid: string[][] = [
      ['KLE College Synthetic BBA Sem III Sheet'],
      ['S. No.', 'Roll No.', 'Student Name', 'FM', 'PIEM', 'HRM', 'QT', 'ENG', 'Total', '%', 'Result'],
      ['1', sentinelRolls[0], sentinelNames[0], '30', '28', '32', '15', '14', '119', '74.38', 'PASS'],
      ['2', sentinelRolls[1], sentinelNames[1], '18', '25', '25', '12', '12', '95', '59.38', 'PASS'],
      ['3', sentinelRolls[2], sentinelNames[2], 'AB', '22', 'NE', 'MPC', '14', '36', '22.50', 'FAIL'],
      ['4', sentinelRolls[3], sentinelNames[3], '25', '24', '26', '', '15', '90', '56.25', 'PASS'],
      ['5', sentinelRolls[4], sentinelNames[4], 'AB', 'AB', 'AB', 'AB', 'AB', '0', '0', 'FAIL'],
      ['S. No.', 'Roll No.', 'Student Name', 'FM', 'PIEM', 'HRM', 'QT', 'ENG', 'Total', '%', 'Result'],
      ['6', 'ROLL_SENT_006', 'SYNTH_ZETA_LEAK_CELL', 'SYNTH_ZETA_LEAK_CELL', '25', '25', '15', '15', '80', '50', 'FAIL'],
    ];

    const { report, output, hasHeaderError } = runDryRunOnGrid(grid, {
      maxMarks: { FM: 40, PIEM: 40, HRM: 40, QT: 20, ENG: 20 },
      passPercent: 50,
      semester: 'III',
    });

    expect(hasHeaderError).toBe(false);
    expect(report.headerRow).toBe(2);
    expect(report.studentRowCount).toBe(6);
    expect(report.skippedRepeatedHeaders).toBe(1);
    expect(report.cellCounts.absent).toBe(6);
    expect(report.cellCounts.notEligible).toBe(1);
    expect(report.cellCounts.malpractice).toBe(1);
    expect(report.cellCounts.pending).toBe(1);
    expect(report.cellCounts.invalid).toBe(1);
    expect(report.resultCounts.enrolled).toBe(6);
    expect(report.resultCounts.appeared).toBe(5);
    expect(report.resultCounts.pass).toBe(1);
    expect(report.resultCounts.fail).toBe(3);
    expect(report.resultCounts.incomplete).toBe(2);
    expect(report.resultCounts.fullyAbsent).toBe(1);
    expect(report.passPercentOfAppeared).toBeCloseTo(20, 5);
    expect(report.passPercentOfEnrolled).toBeCloseTo(100 / 6, 5);
    expect(report.reconciliation.totalDiffCount).toBe(1);
    expect(report.reconciliation.resultDiffCount).toBe(3);

    for (const name of [...sentinelNames, 'SYNTH_ZETA_LEAK_CELL']) {
      expect(output).not.toContain(name);
    }
    for (const roll of [...sentinelRolls, 'ROLL_SENT_006']) {
      expect(output).not.toContain(roll);
    }
    expect(output).toContain('Pass % (of appeared): 20.00%');
    expect(output).toContain('Pass % (of enrolled): 16.67%');
    expect(output).toContain('Total difference histogram (sheet - recalculated):');
  });

  it('reports Semester V specialisation counts and mapping table without leaking names', () => {
    const grid: string[][] = [
      ['BBA Semester V Synthetic Sheet'],
      ['Roll No', 'Div', 'Student Name', 'Specialisation', 'E1 (40)', 'E2 (40)', 'E3 (40)', 'Result'],
      ['RV01', 'A', 'SYNTH_SEMV_PERSON_ONE', 'Finance', '32', '29', '25', 'PASS'],
      ['RV02', 'A', 'SYNTH_SEMV_PERSON_TWO', 'Marketing', '25', '28', '30', 'PASS'],
      ['RV03', 'B', 'SYNTH_SEMV_PERSON_THREE', 'Finance', '20', '22', '19', 'FAIL'],
      ['', '', '', '', '', '', '', ''],
      ['Specialisation', 'Elective 1', 'Elective 2', 'Elective 3'],
      ['Finance', 'IFM', 'SAPM', 'FMI'],
      ['Marketing', 'CB', 'IM', 'DM'],
    ];

    const { report, output } = runDryRunOnGrid(grid, {
      passPercent: 50,
      semester: 'V',
    });

    expect(report.isSemVLayout).toBe(true);
    expect(report.specialisationCounts).toEqual({ Finance: 2, Marketing: 1 });
    expect(report.mappingTable).toEqual([
      { specialisation: 'Finance', electives: ['IFM', 'SAPM', 'FMI'] },
      { specialisation: 'Marketing', electives: ['CB', 'IM', 'DM'] },
    ]);
    expect(output).toContain('Finance: 2');
    expect(output).toContain('Marketing: 1');
    expect(output).toContain('Finance: IFM, SAPM, FMI');
    expect(output).not.toContain('SYNTH_SEMV_PERSON_ONE');
    expect(output).not.toContain('SYNTH_SEMV_PERSON_TWO');
    expect(output).not.toContain('SYNTH_SEMV_PERSON_THREE');
    expect(output).not.toContain('RV01');
  });

  it('masks name and roll in --debug-row and blocks names via real CLI execution', () => {
    const filePath = createTempWorkbook('synthetic_sem3.xlsx', [
      ['KLE College Synthetic Workbook'],
      ['S. No.', 'Roll No.', 'Name', 'FM', 'QT', 'Total', 'Result'],
      [1, 'UNIQUE_ROLL_777', 'UNIQUE_SECRET_NAME_777', 31, 16, 47, 'PASS'],
      [2, 'UNIQUE_ROLL_888', 'UNIQUE_SECRET_NAME_888', 'AB', 14, 14, 'FAIL'],
    ]);

    const tsxCli = path.resolve('node_modules', 'tsx', 'dist', 'cli.mjs');
    const scriptPath = path.resolve('scripts', 'import-dry-run.ts');

    const stdout = execFileSync(
      process.execPath,
      [
        tsxCli,
        scriptPath,
        filePath,
        '--max',
        'FM=40,QT=20',
        '--pass-percent',
        '50',
        '--semester',
        'III',
        '--debug-row',
        '3',
        '--allow-any-path',
      ],
      { encoding: 'utf8' }
    );

    expect(stdout).toContain('Name: [MASKED]');
    expect(stdout).toContain('Roll: [MASKED]');
    expect(stdout).toContain('FM: 31 (max=40, pass=20, status=PASS)');
    expect(stdout).toContain('QT: 16 (max=20, pass=10, status=PASS)');
    expect(stdout).not.toContain('UNIQUE_SECRET_NAME_777');
    expect(stdout).not.toContain('UNIQUE_SECRET_NAME_888');
    expect(stdout).not.toContain('UNIQUE_ROLL_777');
    expect(stdout).not.toContain('UNIQUE_ROLL_888');
  }, 15000);

  it('refuses paths outside samples/private/ without --allow-any-path, allows samples/private/, and refuses git-tracked files', () => {
    const filePath = createTempWorkbook('outside.xlsx', [
      ['S. No.', 'Roll No.', 'Name', 'FM (40)'],
      [1, 'R01', 'SYNTH_OUTSIDE_NAME', 25],
    ]);

    expect(() => validateInputPath(filePath, { allowAnyPath: false })).toThrow(
      /outside samples\/private/i
    );

    // Build an isolated temp git repo to exercise the real git ls-files check
    const tempRepo = mkdtempSync(path.join(tmpdir(), 'kle-dry-run-git-'));
    tempDirs.push(tempRepo);
    const privateDir = path.join(tempRepo, 'samples', 'private');
    execFileSync('git', ['init'], { cwd: tempRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tempRepo, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Synthetic Test'], { cwd: tempRepo, stdio: 'ignore' });

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['S. No.', 'Roll No.', 'Name', 'FM (40)'],
      [1, 'R01', 'SYNTH_REPO_NAME', 25],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Marks');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    // Untracked file inside samples/private/ should be allowed without --allow-any-path
    mkdirSync(privateDir, { recursive: true });
    const privateFile = path.join(privateDir, 'untracked_sheet.xlsx');
    writeFileSync(privateFile, buf);
    expect(() =>
      validateInputPath(privateFile, { allowAnyPath: false, repoRoot: tempRepo })
    ).not.toThrow();

    // Tracked file must be refused even with --allow-any-path
    const trackedFile = path.join(tempRepo, 'tracked_sheet.xlsx');
    writeFileSync(trackedFile, buf);
    execFileSync('git', ['add', 'tracked_sheet.xlsx'], { cwd: tempRepo, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'Add synthetic tracked sheet'], {
      cwd: tempRepo,
      stdio: 'ignore',
    });

    expect(() =>
      validateInputPath(trackedFile, { allowAnyPath: true, repoRoot: tempRepo })
    ).toThrow(/tracked by git/i);
  });
});
