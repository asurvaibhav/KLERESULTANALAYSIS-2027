import type {
  AbsentHandling,
  AttendanceStatus,
  MarksEntry,
  ResultMetrics,
  ResultStatus,
} from '@/src/types';

/**
 * Computes auto-derived ResultStatus from marks and attendance status.
 * Missing marks (null) NEVER default to 0 and stay 'PENDING'.
 */
export function computeResultStatus(
  marksObtained: number | null,
  attendanceStatus: AttendanceStatus,
  passingMarks: number
): ResultStatus {
  if (attendanceStatus === 'absent') return 'ABSENT';
  if (attendanceStatus === 'withheld') return 'WITHHELD';
  if (attendanceStatus === 'exempt' || attendanceStatus === 'not_applicable') {
    return 'EXEMPT';
  }
  if (marksObtained === null || Number.isNaN(marksObtained)) {
    return 'PENDING';
  }
  return marksObtained >= passingMarks ? 'PASS' : 'FAIL';
}

/**
 * Aggregates result metrics strictly following Section 12 Business Rules:
 * - Appeared = valid attempt (excludes exempt, withheld, not_applicable, and missing/unentered)
 * - Pass % = Passed / Appeared * 100 (null if Appeared === 0 -> displays "N/A")
 * - avgScorePct = mean of (marks obtained / max marks * 100) over eligible appeared students
 * - Missing marks are NEVER treated as zero.
 */
export function computeResultMetrics(
  entries: MarksEntry[],
  passingMarksByConfig: Map<number, number>,
  absentHandling: AbsentHandling = 'EXCLUDE_APPEARED',
  maxMarksByConfig?: Map<number, number>
): ResultMetrics {
  let totalStudents = entries.length;
  let appeared = 0;
  let passed = 0;
  let failed = 0;
  let absent = 0;
  let withheld = 0;
  let exempt = 0;
  let notEntered = 0;

  const eligibleMarks: number[] = [];
  const scorePcts: number[] = [];

  for (const entry of entries) {
    if (entry.attendanceStatus === 'withheld') {
      withheld += 1;
      continue;
    }
    if (
      entry.attendanceStatus === 'exempt' ||
      entry.attendanceStatus === 'not_applicable'
    ) {
      exempt += 1;
      continue;
    }
    if (entry.attendanceStatus === 'absent') {
      absent += 1;
      if (absentHandling === 'MARK_ABSENT') {
        appeared += 1;
        failed += 1;
      }
      continue;
    }

    if (entry.marksObtained === null || Number.isNaN(entry.marksObtained)) {
      notEntered += 1;
      continue;
    }

    appeared += 1;
    eligibleMarks.push(entry.marksObtained);
    const passingMarks = passingMarksByConfig.get(entry.assessmentConfigId) ?? 0;
    const maxMarks = maxMarksByConfig?.get(entry.assessmentConfigId) ?? 100;
    if (maxMarks > 0) {
      scorePcts.push((entry.marksObtained / maxMarks) * 100);
    }

    if (entry.marksObtained >= passingMarks) {
      passed += 1;
    } else {
      failed += 1;
    }
  }

  const passPct = appeared > 0 ? Number(((passed / appeared) * 100).toFixed(1)) : null;

  let average: number | null = null;
  let highest: number | null = null;
  let lowest: number | null = null;
  let avgScorePct: number | null = null;

  if (eligibleMarks.length > 0) {
    const sum = eligibleMarks.reduce((acc, val) => acc + val, 0);
    average = Number((sum / eligibleMarks.length).toFixed(1));
    highest = Math.max(...eligibleMarks);
    lowest = Math.min(...eligibleMarks);
  }

  if (scorePcts.length > 0) {
    const pctSum = scorePcts.reduce((acc, val) => acc + val, 0);
    avgScorePct = Number((pctSum / scorePcts.length).toFixed(1));
  }

  return {
    totalStudents,
    appeared,
    passed,
    failed,
    absent,
    withheld,
    exempt,
    notEntered,
    passPct,
    average,
    highest,
    lowest,
    avgScorePct,
  };
}
