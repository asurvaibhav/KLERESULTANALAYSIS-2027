import {
  getSupabaseClient,
  invokeEdgeFunction,
  toRemoteId,
} from '@/src/services/supabase/supabaseClient';
import {
  normalizeAliasKey,
  type SheetColumnRole,
  type SpecialisationMapping,
} from '@/src/lib/sheetImport';

export interface ValidateImportContext {
  academicYearId: number | string;
  courseId: number | string;
  semesterId: number | string;
  examId: number | string;
  divisionId?: number | string | null;
  fileName?: string;
  fileHash?: string;
  headerRowOverride?: number;
  aliases?: Record<string, string>;
  existingMaxMarks?: Record<string, number>;
  columnOverrides?: Record<
    number,
    { role?: SheetColumnRole; code?: string; maxMarks?: number | null }
  >;
}

export interface ImportIssueItem {
  level: 'error' | 'warning';
  code: string;
  message: string;
  field?: string;
  column?: string;
  row_number?: number;
  rowNumber?: number;
}

export interface ImportReconciliationItem {
  row_number: number;
  roll_number: string;
  student_name: string;
  sheet_total: number | null;
  computed_total: number;
  sheet_percent: number | null;
  computed_percent: number | null;
  sheet_result: string | null;
  computed_result: string;
  total_mismatch: boolean;
  percent_mismatch: boolean;
  result_mismatch: boolean;
}

export interface ImportMissingEnrolment {
  enrolment_id?: string;
  roll_number: string;
  student_name: string;
  division_code: string;
}

export interface ImportPreviewRow {
  row_number: number;
  roll_number: string;
  division_code: string;
  student_name: string;
  specialisation_name: string;
  enrolment_id: string | null;
  computed_total: number;
  computed_max: number;
  computed_percent: number | null;
  computed_result: string;
  sheet_total: number | null;
  sheet_percent: number | null;
  sheet_result: string | null;
  issues: ImportIssueItem[];
}

export interface ImportClassSummary {
  enrolled: number;
  appeared: number;
  passed: number;
  failed: number;
  incomplete: number;
  fully_absent: number;
  fully_not_eligible: number;
  pass_pct_of_appeared: number | null;
  pass_pct_of_enrolled: number | null;
}

export interface ValidateImportResponse {
  batchId: string;
  status: string;
  expiresAt: string | null;
  summary: {
    totalRows: number;
    validRows: number;
    errorRows: number;
    missingStudents: number;
    parserErrorCount: number;
    parserWarningCount: number;
  };
  classSummary: ImportClassSummary | null;
  reconciliation: ImportReconciliationItem[];
  missingEnrolments: ImportMissingEnrolment[];
  rows: ImportPreviewRow[];
  parserErrors: ImportIssueItem[];
  parserWarnings: ImportIssueItem[];
  mappingTable?: SpecialisationMapping[];
}

export interface CommitImportOptions {
  overwriteDrafts: boolean;
  createMissingStudents: boolean;
  approve: boolean;
}

export interface CommitImportResponse {
  batchId: string;
  status: string;
  createdStudents: number;
  createdConfigs: number;
  upsertedMarks: number;
  skippedMarks: number;
  approvedSubmissions: number;
}

export interface ExamSheetSubjectCell {
  code: string;
  name: string;
  marks: number | null;
  attendance: string;
  status: string;
  max: number;
  passing: number;
  is_approved: boolean;
}

export interface ExamSheetRow {
  enrolment_id: string;
  student_id: string;
  roll_number: string;
  student_name: string;
  specialisation_id: string | null;
  specialisation_name: string | null;
  rank_in_division: number | null;
  rank_in_class: number | null;
  subjects: ExamSheetSubjectCell[];
  total_obtained: number | null;
  total_max: number | null;
  percentage: number | null;
  overall_result: string;
  appeared: boolean;
  fully_absent: boolean;
  fully_not_eligible: boolean;
  near_miss: boolean;
  failed_subject_count: number;
  submission_status: string | null;
}

export interface ExamSummaryResult {
  enrolled: number;
  appeared: number;
  passed: number;
  failed: number;
  incomplete: number;
  withheld: number;
  fully_absent: number;
  fully_not_eligible: number;
  pass_pct_of_appeared: number | null;
  pass_pct_of_enrolled: number | null;
  kpi_pass_basis: 'appeared' | 'enrolled';
  kpi_pass_pct: number | null;
  avg_pct: number | null;
  highest_pct: number | null;
  lowest_pct: number | null;
  band_below_25: number;
  band_25_to_50: number;
  band_50_to_75: number;
  band_75_plus: number;
}

export interface SubjectExamSummaryRow {
  subject_id: string;
  subject_code: string;
  subject_name: string;
  subject_category: string;
  max_marks: number;
  passing_marks: number;
  applicable: number;
  appeared: number;
  absent: number;
  not_eligible: number;
  malpractice: number;
  withheld: number;
  exempt: number;
  pending: number;
  passed: number;
  failed: number;
  pass_pct: number | null;
  avg_marks: number | null;
  highest_marks: number | null;
  lowest_marks: number | null;
  band_below_25: number;
  band_25_to_50: number;
  band_50_to_75: number;
  band_75_plus: number;
}

export interface AtRiskSubjectItem {
  code: string;
  name: string;
  status: string;
  marks: number | null;
  passing: number;
  max: number;
}

export interface AtRiskStudentRow {
  enrolment_id: string;
  student_id: string;
  roll_number: string;
  student_name: string;
  division_code: string;
  specialisation_name: string | null;
  total_obtained: number | null;
  total_max: number | null;
  percentage: number | null;
  overall_result: string;
  failed_subjects: AtRiskSubjectItem[];
  failed_subject_count: number;
  absent_count: number;
  not_eligible_count: number;
  malpractice_count: number;
  fully_absent: boolean;
  fully_not_eligible: boolean;
  near_miss: boolean;
  shortfall: number | null;
}

export interface DivisionComparisonRow {
  division_id: string;
  division_code: string;
  division_name: string;
  enrolled: number;
  appeared: number;
  passed: number;
  failed: number;
  incomplete: number;
  fully_absent: number;
  fully_not_eligible: number;
  pass_pct_of_appeared: number | null;
  pass_pct_of_enrolled: number | null;
  avg_pct: number | null;
  highest_pct: number | null;
  lowest_pct: number | null;
}

export interface SpecialisationOption {
  id: string;
  course_id: string;
  name: string;
}

function toNum(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function toNullableNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function resolveRequiredUuid(id: number | string, label: string): string {
  const remote = toRemoteId(id);
  if (!remote) {
    throw new Error(`Unable to resolve database identifier for ${label}.`);
  }
  return remote;
}

function resolveOptionalUuid(id: number | string | null | undefined): string | null {
  if (id === null || id === undefined || id === '') return null;
  return toRemoteId(id);
}

export const resultBackendService = {
  async validateMarksImport(
    context: ValidateImportContext,
    grid: string[][]
  ): Promise<ValidateImportResponse> {
    const serializedOverrides: Record<
      string,
      { role?: SheetColumnRole; code?: string; maxMarks?: number | null }
    > = {};
    if (context.columnOverrides) {
      for (const [key, val] of Object.entries(context.columnOverrides)) {
        serializedOverrides[String(key)] = val;
      }
    }

    return invokeEdgeFunction<ValidateImportResponse>('marks-import-validate', {
      method: 'POST',
      body: {
        context: {
          academicYearId: resolveRequiredUuid(context.academicYearId, 'academic year'),
          courseId: resolveRequiredUuid(context.courseId, 'course'),
          semesterId: resolveRequiredUuid(context.semesterId, 'semester'),
          examId: resolveRequiredUuid(context.examId, 'exam'),
          divisionId: resolveOptionalUuid(context.divisionId),
          fileName: context.fileName,
          fileHash: context.fileHash,
          headerRowOverride: context.headerRowOverride,
          aliases: context.aliases,
          existingMaxMarks: context.existingMaxMarks,
          columnOverrides:
            Object.keys(serializedOverrides).length > 0 ? serializedOverrides : undefined,
        },
        grid,
      },
    });
  },

  async commitMarksImport(
    batchId: string,
    options: CommitImportOptions
  ): Promise<CommitImportResponse> {
    return invokeEdgeFunction<CommitImportResponse>('marks-import-commit', {
      method: 'POST',
      body: { batchId, options },
    });
  },

  async fetchSubjectAliases(courseId: number | string): Promise<Record<string, string>> {
    const courseUuid = resolveOptionalUuid(courseId);
    if (!courseUuid) return {};
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('subject_aliases')
      .select('alias_normalised, subjects(subject_code)')
      .eq('course_id', courseUuid);
    if (error || !Array.isArray(data)) return {};
    const map: Record<string, string> = {};
    for (const row of data as Array<{
      alias_normalised: string;
      subjects?: { subject_code?: string } | { subject_code?: string }[] | null;
    }>) {
      const subj = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects;
      if (row.alias_normalised && subj?.subject_code) {
        map[row.alias_normalised] = subj.subject_code;
      }
    }
    return map;
  },

  async saveSubjectAlias(
    courseId: number | string,
    subjectId: number | string,
    rawAlias: string
  ): Promise<void> {
    const courseUuid = resolveRequiredUuid(courseId, 'course');
    const subjectUuid = resolveRequiredUuid(subjectId, 'subject');
    const client = getSupabaseClient();
    const aliasNormalised = normalizeAliasKey(rawAlias);
    if (!aliasNormalised) return;
    const { error } = await client.from('subject_aliases').upsert(
      {
        course_id: courseUuid,
        subject_id: subjectUuid,
        alias: rawAlias.trim(),
        alias_normalised: aliasNormalised,
      },
      { onConflict: 'course_id,alias_normalised' }
    );
    if (error) {
      throw new Error(error.message);
    }
  },

  async createQuickSubjectFromImport(params: {
    courseId: number | string;
    subjectCode: string;
    category?: 'core' | 'elective' | 'special';
    aliasText?: string;
  }): Promise<{ id: string; subjectCode: string }> {
    const courseUuid = resolveRequiredUuid(params.courseId, 'course');
    const code = params.subjectCode.trim().toUpperCase();
    const client = getSupabaseClient();

    // Never guess full names: use code as name so Institution Masters flags "Full name needed"
    const { data, error } = await client
      .from('subjects')
      .insert({
        course_id: courseUuid,
        subject_code: code,
        subject_name: code,
        subject_category: params.category ?? 'core',
        credits: 4,
        is_special_subject: params.category === 'special',
        is_active: true,
      })
      .select('id, subject_code')
      .single();

    if (error || !data) {
      throw new Error(error?.message ?? 'Unable to create subject.');
    }

    const row = data as { id: string; subject_code: string };
    if (params.aliasText && normalizeAliasKey(params.aliasText) !== normalizeAliasKey(code)) {
      await client.from('subject_aliases').upsert(
        {
          course_id: courseUuid,
          subject_id: row.id,
          alias: params.aliasText.trim(),
          alias_normalised: normalizeAliasKey(params.aliasText),
        },
        { onConflict: 'course_id,alias_normalised' }
      );
    }
    return { id: row.id, subjectCode: row.subject_code };
  },

  async fetchExistingMaxMarksForExam(params: {
    examId: number | string;
    courseId: number | string;
    semesterId: number | string;
    divisionId?: number | string | null;
  }): Promise<Record<string, number>> {
    const examUuid = resolveOptionalUuid(params.examId);
    const courseUuid = resolveOptionalUuid(params.courseId);
    const semUuid = resolveOptionalUuid(params.semesterId);
    if (!examUuid || !courseUuid || !semUuid) return {};
    const divUuid = resolveOptionalUuid(params.divisionId);

    const client = getSupabaseClient();
    let offQuery = client
      .from('academic_offerings')
      .select('id, subjects(subject_code)')
      .eq('course_id', courseUuid)
      .eq('semester_id', semUuid);
    if (divUuid) {
      offQuery = offQuery.eq('division_id', divUuid);
    }
    const { data: offData, error: offErr } = await offQuery;
    if (offErr || !Array.isArray(offData) || offData.length === 0) return {};

    const offeringToCode = new Map<string, string>();
    const offeringIds: string[] = [];
    for (const off of offData as Array<{
      id: string;
      subjects?: { subject_code?: string } | { subject_code?: string }[] | null;
    }>) {
      const subj = Array.isArray(off.subjects) ? off.subjects[0] : off.subjects;
      if (off.id && subj?.subject_code) {
        offeringToCode.set(off.id, subj.subject_code);
        offeringIds.push(off.id);
      }
    }
    if (offeringIds.length === 0) return {};

    const { data: cfgData, error: cfgErr } = await client
      .from('assessment_configs')
      .select('offering_id, max_marks')
      .eq('exam_instance_id', examUuid)
      .in('offering_id', offeringIds);
    if (cfgErr || !Array.isArray(cfgData)) return {};

    const result: Record<string, number> = {};
    for (const cfg of cfgData as Array<{ offering_id: string; max_marks: number | string }>) {
      const code = offeringToCode.get(cfg.offering_id);
      const maxVal = toNullableNum(cfg.max_marks);
      if (code && maxVal !== null && maxVal > 0) {
        result[code] = maxVal;
      }
    }
    return result;
  },

  async fetchSpecialisations(courseId?: number | string | null): Promise<SpecialisationOption[]> {
    const client = getSupabaseClient();
    let query = client.from('specialisations').select('id, course_id, name').order('name');
    const courseUuid = resolveOptionalUuid(courseId);
    if (courseUuid) {
      query = query.eq('course_id', courseUuid);
    }
    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return data as SpecialisationOption[];
  },

  async getExamSheet(params: {
    examId: number | string;
    divisionId: number | string;
    includeUnapproved?: boolean;
  }): Promise<ExamSheetRow[]> {
    const examUuid = resolveOptionalUuid(params.examId);
    const divUuid = resolveOptionalUuid(params.divisionId);
    if (!examUuid || !divUuid) return [];

    const client = getSupabaseClient();
    const { data, error } = await client.rpc('get_exam_sheet', {
      p_exam: examUuid,
      p_division: divUuid,
      p_include_unapproved: Boolean(params.includeUnapproved),
    });
    if (error) {
      throw new Error(error.message);
    }
    if (!Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row) => ({
      enrolment_id: String(row.enrolment_id ?? ''),
      student_id: String(row.student_id ?? ''),
      roll_number: String(row.roll_number ?? ''),
      student_name: String(row.student_name ?? ''),
      specialisation_id: row.specialisation_id ? String(row.specialisation_id) : null,
      specialisation_name: row.specialisation_name ? String(row.specialisation_name) : null,
      rank_in_division: toNullableNum(row.rank_in_division),
      rank_in_class: toNullableNum(row.rank_in_class),
      subjects: Array.isArray(row.subjects) ? (row.subjects as ExamSheetSubjectCell[]) : [],
      total_obtained: toNullableNum(row.total_obtained),
      total_max: toNullableNum(row.total_max),
      percentage: toNullableNum(row.percentage),
      overall_result: String(row.overall_result ?? 'PENDING'),
      appeared: Boolean(row.appeared),
      fully_absent: Boolean(row.fully_absent),
      fully_not_eligible: Boolean(row.fully_not_eligible),
      near_miss: Boolean(row.near_miss),
      failed_subject_count: toNum(row.failed_subject_count),
      submission_status: row.submission_status ? String(row.submission_status) : null,
    }));
  },

  async getExamSummary(params: {
    examId: number | string;
    courseId?: number | string | null;
    semesterId?: number | string | null;
    divisionId?: number | string | null;
    specialisationId?: string | null;
    includeUnapproved?: boolean;
  }): Promise<ExamSummaryResult | null> {
    const examUuid = resolveOptionalUuid(params.examId);
    if (!examUuid) return null;

    const client = getSupabaseClient();
    const { data, error } = await client.rpc('get_exam_summary', {
      p_exam: examUuid,
      p_course: resolveOptionalUuid(params.courseId),
      p_semester: resolveOptionalUuid(params.semesterId),
      p_division: resolveOptionalUuid(params.divisionId),
      p_specialisation: params.specialisationId ?? null,
      p_include_unapproved: Boolean(params.includeUnapproved),
    });
    if (error) {
      throw new Error(error.message);
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
    if (!row) return null;

    return {
      enrolled: toNum(row.enrolled),
      appeared: toNum(row.appeared),
      passed: toNum(row.passed),
      failed: toNum(row.failed),
      incomplete: toNum(row.incomplete),
      withheld: toNum(row.withheld),
      fully_absent: toNum(row.fully_absent),
      fully_not_eligible: toNum(row.fully_not_eligible),
      pass_pct_of_appeared: toNullableNum(row.pass_pct_of_appeared),
      pass_pct_of_enrolled: toNullableNum(row.pass_pct_of_enrolled),
      kpi_pass_basis: row.kpi_pass_basis === 'enrolled' ? 'enrolled' : 'appeared',
      kpi_pass_pct: toNullableNum(row.kpi_pass_pct),
      avg_pct: toNullableNum(row.avg_pct),
      highest_pct: toNullableNum(row.highest_pct),
      lowest_pct: toNullableNum(row.lowest_pct),
      band_below_25: toNum(row.band_below_25),
      band_25_to_50: toNum(row.band_25_to_50),
      band_50_to_75: toNum(row.band_50_to_75),
      band_75_plus: toNum(row.band_75_plus),
    };
  },

  async getSubjectExamSummary(params: {
    examId: number | string;
    courseId?: number | string | null;
    semesterId?: number | string | null;
    divisionId?: number | string | null;
    specialisationId?: string | null;
    includeUnapproved?: boolean;
  }): Promise<SubjectExamSummaryRow[]> {
    const examUuid = resolveOptionalUuid(params.examId);
    if (!examUuid) return [];

    const client = getSupabaseClient();
    const { data, error } = await client.rpc('get_subject_exam_summary', {
      p_exam: examUuid,
      p_course: resolveOptionalUuid(params.courseId),
      p_semester: resolveOptionalUuid(params.semesterId),
      p_division: resolveOptionalUuid(params.divisionId),
      p_specialisation: params.specialisationId ?? null,
      p_include_unapproved: Boolean(params.includeUnapproved),
    });
    if (error) {
      throw new Error(error.message);
    }
    if (!Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row) => ({
      subject_id: String(row.subject_id ?? ''),
      subject_code: String(row.subject_code ?? ''),
      subject_name: String(row.subject_name ?? ''),
      subject_category: String(row.subject_category ?? 'core'),
      max_marks: toNum(row.max_marks),
      passing_marks: toNum(row.passing_marks),
      applicable: toNum(row.applicable),
      appeared: toNum(row.appeared),
      absent: toNum(row.absent),
      not_eligible: toNum(row.not_eligible),
      malpractice: toNum(row.malpractice),
      withheld: toNum(row.withheld),
      exempt: toNum(row.exempt),
      pending: toNum(row.pending),
      passed: toNum(row.passed),
      failed: toNum(row.failed),
      pass_pct: toNullableNum(row.pass_pct),
      avg_marks: toNullableNum(row.avg_marks),
      highest_marks: toNullableNum(row.highest_marks),
      lowest_marks: toNullableNum(row.lowest_marks),
      band_below_25: toNum(row.band_below_25),
      band_25_to_50: toNum(row.band_25_to_50),
      band_50_to_75: toNum(row.band_50_to_75),
      band_75_plus: toNum(row.band_75_plus),
    }));
  },

  async getAtRiskStudents(params: {
    examId: number | string;
    courseId?: number | string | null;
    semesterId?: number | string | null;
    divisionId?: number | string | null;
    specialisationId?: string | null;
    includeUnapproved?: boolean;
  }): Promise<AtRiskStudentRow[]> {
    const examUuid = resolveOptionalUuid(params.examId);
    if (!examUuid) return [];

    const client = getSupabaseClient();
    const { data, error } = await client.rpc('get_at_risk_students', {
      p_exam: examUuid,
      p_course: resolveOptionalUuid(params.courseId),
      p_semester: resolveOptionalUuid(params.semesterId),
      p_division: resolveOptionalUuid(params.divisionId),
      p_specialisation: params.specialisationId ?? null,
      p_include_unapproved: Boolean(params.includeUnapproved),
    });
    if (error) {
      throw new Error(error.message);
    }
    if (!Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row) => ({
      enrolment_id: String(row.enrolment_id ?? ''),
      student_id: String(row.student_id ?? ''),
      roll_number: String(row.roll_number ?? ''),
      student_name: String(row.student_name ?? ''),
      division_code: String(row.division_code ?? ''),
      specialisation_name: row.specialisation_name ? String(row.specialisation_name) : null,
      total_obtained: toNullableNum(row.total_obtained),
      total_max: toNullableNum(row.total_max),
      percentage: toNullableNum(row.percentage),
      overall_result: String(row.overall_result ?? ''),
      failed_subjects: Array.isArray(row.failed_subjects)
        ? (row.failed_subjects as AtRiskSubjectItem[])
        : [],
      failed_subject_count: toNum(row.failed_subject_count),
      absent_count: toNum(row.absent_count),
      not_eligible_count: toNum(row.not_eligible_count),
      malpractice_count: toNum(row.malpractice_count),
      fully_absent: Boolean(row.fully_absent),
      fully_not_eligible: Boolean(row.fully_not_eligible),
      near_miss: Boolean(row.near_miss),
      shortfall: toNullableNum(row.shortfall),
    }));
  },

  async getDivisionComparison(params: {
    examId: number | string;
    courseId?: number | string | null;
    semesterId?: number | string | null;
    includeUnapproved?: boolean;
  }): Promise<DivisionComparisonRow[]> {
    const examUuid = resolveOptionalUuid(params.examId);
    if (!examUuid) return [];

    const client = getSupabaseClient();
    const { data, error } = await client.rpc('get_division_comparison', {
      p_exam: examUuid,
      p_course: resolveOptionalUuid(params.courseId),
      p_semester: resolveOptionalUuid(params.semesterId),
      p_include_unapproved: Boolean(params.includeUnapproved),
    });
    if (error) {
      throw new Error(error.message);
    }
    if (!Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((row) => ({
      division_id: String(row.division_id ?? ''),
      division_code: String(row.division_code ?? ''),
      division_name: String(row.division_name ?? ''),
      enrolled: toNum(row.enrolled),
      appeared: toNum(row.appeared),
      passed: toNum(row.passed),
      failed: toNum(row.failed),
      incomplete: toNum(row.incomplete),
      fully_absent: toNum(row.fully_absent),
      fully_not_eligible: toNum(row.fully_not_eligible),
      pass_pct_of_appeared: toNullableNum(row.pass_pct_of_appeared),
      pass_pct_of_enrolled: toNullableNum(row.pass_pct_of_enrolled),
      avg_pct: toNullableNum(row.avg_pct),
      highest_pct: toNullableNum(row.highest_pct),
      lowest_pct: toNullableNum(row.lowest_pct),
    }));
  },
};
