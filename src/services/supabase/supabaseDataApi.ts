import { maskEmail, normalizeIndianPhone } from '@/src/lib/academic';
import { computeResultMetrics, computeResultStatus } from '@/src/lib/calc';
import { combinePermissionsForRoles } from '@/src/lib/permissions';
import { authService } from '@/src/services/authService';
import { communicationService } from '@/src/services/communicationService';
import { triggerFacultyInviteEmail } from '@/src/services/emailApiClient';
import { loginEventService } from '@/src/services/loginEventService';
import { notificationService } from '@/src/services/notificationService';
import { registerActorName } from '@/src/services/profileMediaService';
import {
  coerceNumericId,
  getSupabaseClient,
  invokeEdgeFunction,
  mapPostgresError,
  registerUuidMapping,
  resolveRemoteUserId,
  toRemoteId,
} from '@/src/services/supabase/supabaseClient';
import type {
  BacklogStudentRow,
  ChannelDeliveryOutcome,
  CollegeResultService,
  DashboardBundle,
  MasterUsageInfo,
  MastersBundle,
  ResultBreakdownRow,
  StudentReportBundle,
  StudentWithEnrolment,
  SubmissionDetailView,
  TopPerformerRow,
} from '@/src/services/types';
import type {
  AcademicOffering,
  AcademicYear,
  AssessmentConfig,
  AuditLogEntry,
  AuthUser,
  College,
  Course,
  Division,
  ExamInstance,
  ExamType,
  FacultyAllocation,
  ImportBatch,
  MarksEntry,
  MarksSubmission,
  ProgrammeLevel,
  RoleCode,
  ScopeType,
  Semester,
  Student,
  StudentEnrolment,
  Subject,
  UserDataScope,
} from '@/src/types';

const VALID_ROLES = new Set<RoleCode>([
  'SUPER_ADMIN',
  'COLLEGE_ADMIN',
  'ACADEMIC_COORDINATOR',
  'SUBJECT_INCHARGE',
  'FACULTY',
]);

export const NO_ACCESS_OR_MISSING_MESSAGE =
  'You do not have access to this, or the record no longer exists';

function assertSingleRow<T>(
  data: T[] | null,
  error: unknown,
  fallbackMessage: string
): T {
  if (error) {
    throw mapPostgresError(error, fallbackMessage);
  }
  if (!data || data.length === 0) {
    throw new Error(NO_ACCESS_OR_MISSING_MESSAGE);
  }
  return data[0];
}

async function resolveAcademicYearUuid(
  academicYearId: number | string | null | undefined
): Promise<string | null> {
  const mapped = toRemoteId(academicYearId);
  if (mapped) return mapped;
  if (typeof academicYearId === 'string' && academicYearId.includes('-')) {
    return academicYearId;
  }
  const rows = await selectAll('academic_years', { column: 'start_date', ascending: false });
  if (rows.length === 0) return null;
  for (const r of rows) {
    if (r.id) registerUuidMapping(String(r.id));
  }
  const current = rows.find((r) => Boolean(r.is_current)) ?? rows[0];
  return current?.id ? String(current.id) : null;
}

async function selectAll<T = Record<string, unknown>>(
  table: string,
  orderBy?: { column: string; ascending?: boolean }
): Promise<T[]> {
  const client = getSupabaseClient();
  let query = client.from(table).select('*');
  if (orderBy) {
    query = query.order(orderBy.column, { ascending: orderBy.ascending ?? true });
  }
  const { data, error } = await query;
  if (error) {
    throw mapPostgresError(error, `Unable to load records from ${table}.`);
  }
  return (Array.isArray(data) ? data : []) as T[];
}

const ALLOWED_LOG_EVENT_ACTIONS = new Set<string>([
  'EXPORT_PDF',
  'EXPORT_EXCEL',
  'EXPORT_PRINT',
  'IMPORT_STUDENTS',
  'IMPORT_MARKS',
]);

async function writeSupabaseAudit(params: {
  actor?: AuthUser | null;
  action: string;
  entity: string;
  recordId: string;
  courseId?: number | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  remarks: string;
}): Promise<void> {
  if (!params.actor) return;
  const upper = params.action.trim().toUpperCase();
  const normalizedAction = ALLOWED_LOG_EVENT_ACTIONS.has(upper)
    ? upper
    : upper === 'REPORT_EXPORT_PDF'
      ? 'EXPORT_PDF'
      : upper === 'REPORT_EXPORT_EXCEL' || upper === 'REPORT_EXPORT_XLSX' || upper === 'REPORT_EXPORT_CSV'
        ? 'EXPORT_EXCEL'
        : upper === 'REPORT_EXPORT_PRINT'
          ? 'EXPORT_PRINT'
          : null;

  // Table CRUD mutations are recorded automatically by SECURITY DEFINER DB triggers.
  if (!normalizedAction) return;

  try {
    const details: Record<string, unknown> = {
      ...(params.after ?? {}),
      remarks: params.remarks,
    };
    const remoteCourseId = toRemoteId(params.courseId);
    if (remoteCourseId) {
      details.course_id = remoteCourseId;
    }

    await getSupabaseClient().rpc('log_event', {
      p_action: normalizedAction,
      p_entity: params.entity,
      p_entity_id: params.recordId,
      p_details: details,
    });
  } catch {
    // non-fatal business event logging failure
  }
}

function mapCollege(row: Record<string, unknown>): College {
  return {
    id: coerceNumericId(row.id as number | string),
    collegeCode: String(row.college_code ?? ''),
    name: String(row.college_name ?? row.name ?? ''),
    address: String(row.address ?? ''),
    city: String(row.city ?? ''),
    state: String(row.state ?? ''),
    postalCode: String(row.postal_code ?? ''),
    email: String(row.email ?? ''),
    phone: String(row.phone ?? ''),
    affiliationName: String(row.affiliation_name ?? ''),
    isActive: row.is_active !== false,
  };
}

function mapProgrammeLevel(row: Record<string, unknown>): ProgrammeLevel {
  return {
    id: coerceNumericId(row.id as number | string),
    levelCode: String(row.level_code ?? 'UG') === 'PG' ? 'PG' : 'UG',
    levelName: String(row.level_name ?? 'Undergraduate'),
    isActive: row.is_active !== false,
  };
}

function mapCourse(row: Record<string, unknown>): Course {
  return {
    id: coerceNumericId(row.id as number | string),
    collegeId: coerceNumericId(row.college_id as number | string),
    programmeLevelId: coerceNumericId(row.programme_level_id as number | string),
    courseCode: String(row.course_code ?? ''),
    courseName: String(row.course_name ?? ''),
    durationSemesters: Number(row.duration_semesters ?? 6),
    isActive: row.is_active !== false,
  };
}

function mapAcademicYear(row: Record<string, unknown>): AcademicYear {
  const statusRaw = String(row.status ?? (row.is_current ? 'CURRENT' : 'ARCHIVED'));
  return {
    id: coerceNumericId(row.id as number | string),
    collegeId: coerceNumericId(row.college_id as number | string),
    yearLabel: String(row.year_label ?? ''),
    startDate: String(row.start_date ?? ''),
    endDate: String(row.end_date ?? ''),
    status: statusRaw === 'ARCHIVED' ? 'ARCHIVED' : 'CURRENT',
    isCurrent: Boolean(row.is_current),
  };
}

function mapSemester(row: Record<string, unknown>): Semester {
  return {
    id: coerceNumericId(row.id as number | string),
    courseId: coerceNumericId(row.course_id as number | string),
    semesterNumber: Number(row.semester_number ?? 1),
    semesterName: String(row.semester_name ?? ''),
    isActive: row.is_active !== false,
  };
}

function mapDivision(row: Record<string, unknown>): Division {
  return {
    id: coerceNumericId(row.id as number | string),
    courseId: coerceNumericId(row.course_id as number | string),
    semesterId: coerceNumericId(row.semester_id as number | string),
    divisionCode: String(row.division_code ?? ''),
    divisionName: String(row.division_name ?? ''),
    isActive: row.is_active !== false,
  };
}

function mapSubject(row: Record<string, unknown>): Subject {
  const cat = String(row.subject_category ?? 'core');
  return {
    id: coerceNumericId(row.id as number | string),
    courseId: coerceNumericId(row.course_id as number | string),
    subjectCode: String(row.subject_code ?? ''),
    subjectName: String(row.subject_name ?? ''),
    subjectCategory:
      cat === 'elective' || cat === 'special' ? cat : 'core',
    isSpecialSubject: Boolean(row.is_special_subject),
    credits: Number(row.credits ?? 4),
    isActive: row.is_active !== false,
  };
}

function mapExamType(row: Record<string, unknown>): ExamType {
  const cat = String(row.category ?? 'INTERNAL');
  return {
    id: coerceNumericId(row.id as number | string),
    collegeId: coerceNumericId(row.college_id as number | string),
    examTypeCode: String(row.exam_type_code ?? ''),
    examTypeName: String(row.exam_type_name ?? ''),
    category:
      cat === 'END_SEMESTER' || cat === 'MAKEUP' ? cat : 'INTERNAL',
    defaultSequence: Number(row.default_sequence ?? 1),
    isActive: row.is_active !== false,
  };
}

function mapOffering(row: Record<string, unknown>): AcademicOffering {
  return {
    id: coerceNumericId(row.id as number | string),
    academicYearId: coerceNumericId(row.academic_year_id as number | string),
    courseId: coerceNumericId(row.course_id as number | string),
    semesterId: coerceNumericId(row.semester_id as number | string),
    divisionId: coerceNumericId(row.division_id as number | string),
    subjectId: coerceNumericId(row.subject_id as number | string),
    sectionLabel: String(row.section_label ?? ''),
    status: String(row.status ?? 'ACTIVE') === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
  };
}

function mapStudent(row: Record<string, unknown>): Student {
  const st = String(row.status ?? 'ACTIVE');
  const genderRaw = row.gender ? String(row.gender) : null;
  return {
    id: coerceNumericId(row.id as number | string),
    collegeId: coerceNumericId(row.college_id as number | string),
    admissionNumber: String(row.admission_number ?? ''),
    universityRegisterNumber: String(row.university_register_number ?? ''),
    fullName: String(row.full_name ?? ''),
    dateOfBirth: row.date_of_birth ? String(row.date_of_birth) : null,
    gender:
      genderRaw === 'Male' || genderRaw === 'Female' || genderRaw === 'Other'
        ? genderRaw
        : null,
    email: row.email ? String(row.email) : null,
    phone: row.phone ? String(row.phone) : null,
    admissionDate: String(row.admission_date ?? new Date().toISOString().slice(0, 10)),
    status:
      st === 'INACTIVE' || st === 'GRADUATED' ? st : 'ACTIVE',
  };
}

function mapEnrolment(row: Record<string, unknown>): StudentEnrolment {
  const st = String(row.enrolment_status ?? 'ACTIVE');
  const adm = String(row.admission_type ?? 'REGULAR');
  return {
    id: coerceNumericId(row.id as number | string),
    studentId: coerceNumericId(row.student_id as number | string),
    academicYearId: coerceNumericId(row.academic_year_id as number | string),
    courseId: coerceNumericId(row.course_id as number | string),
    semesterId: coerceNumericId(row.semester_id as number | string),
    divisionId: coerceNumericId(row.division_id as number | string),
    rollNumber: String(row.roll_number ?? ''),
    enrolmentStatus:
      st === 'PROMOTED' || st === 'REPEATED' || st === 'DROPPED' ? st : 'ACTIVE',
    admissionType: adm === 'LATERAL' ? 'LATERAL' : 'REGULAR',
    promotedFromEnrolmentId: row.promoted_from_enrolment_id
      ? coerceNumericId(row.promoted_from_enrolment_id as number | string)
      : null,
    isRepeater: Boolean(row.is_repeater),
  };
}

function mapExamInstance(row: Record<string, unknown>): ExamInstance {
  const st = String(row.status ?? 'SCHEDULED');
  return {
    id: coerceNumericId(row.id as number | string),
    academicYearId: coerceNumericId(row.academic_year_id as number | string),
    courseId: coerceNumericId(row.course_id as number | string),
    semesterTerm: String(row.semester_term ?? 'ODD') === 'EVEN' ? 'EVEN' : 'ODD',
    examTypeId: coerceNumericId(row.exam_type_id as number | string),
    examName: String(row.exam_name ?? ''),
    examSequence: Number(row.exam_sequence ?? 1),
    startDate: String(row.start_date ?? ''),
    endDate: String(row.end_date ?? ''),
    status: st === 'OPEN' || st === 'COMPLETED' ? st : 'SCHEDULED',
  };
}

function mapAssessmentConfig(row: Record<string, unknown>): AssessmentConfig {
  return {
    id: coerceNumericId(row.id as number | string),
    offeringId: coerceNumericId(row.offering_id as number | string),
    examId: coerceNumericId(row.exam_id as number | string),
    maxMarks: Number(row.max_marks ?? 100),
    passingMarks: Number(row.passing_marks ?? 40),
    weightage: Number(row.weightage ?? 100),
    allowDecimal: Boolean(row.allow_decimal),
    absentHandling:
      String(row.absent_handling ?? 'EXCLUDE_APPEARED') === 'MARK_ABSENT'
        ? 'MARK_ABSENT'
        : 'EXCLUDE_APPEARED',
    isActive: row.is_active !== false,
  };
}

function mapMarksEntry(row: Record<string, unknown>): MarksEntry {
  const attRaw = String(row.attendance_status ?? 'present');
  const att: MarksEntry['attendanceStatus'] =
    attRaw === 'absent' ||
      attRaw === 'withheld' ||
      attRaw === 'exempt' ||
      attRaw === 'not_applicable'
      ? attRaw
      : 'present';
  const resRaw = String(row.result_status ?? 'PENDING');
  const res: MarksEntry['resultStatus'] =
    resRaw === 'PASS' ||
      resRaw === 'FAIL' ||
      resRaw === 'ABSENT' ||
      resRaw === 'WITHHELD' ||
      resRaw === 'EXEMPT'
      ? resRaw
      : 'PENDING';

  return {
    id: coerceNumericId(row.id as number | string),
    enrolmentId: coerceNumericId(row.enrolment_id as number | string),
    assessmentConfigId: coerceNumericId(row.assessment_config_id as number | string),
    marksObtained:
      row.marks_obtained !== null && row.marks_obtained !== undefined
        ? Number(row.marks_obtained)
        : null,
    attendanceStatus: att,
    resultStatus: res,
    enteredBy: coerceNumericId(row.entered_by as number | string),
    updatedBy: coerceNumericId(row.updated_by as number | string),
    submissionId: row.submission_id
      ? coerceNumericId(row.submission_id as number | string)
      : null,
    versionNo: Number(row.version_no ?? 1),
  };
}

function mapSubmission(row: Record<string, unknown>): MarksSubmission {
  const stRaw = String(row.status ?? 'draft');
  const st: MarksSubmission['status'] =
    stRaw === 'submitted' ||
      stRaw === 'approved' ||
      stRaw === 'returned' ||
      stRaw === 'reopened'
      ? stRaw
      : 'draft';

  return {
    id: coerceNumericId(row.id as number | string),
    offeringId: coerceNumericId(row.offering_id as number | string),
    examId: coerceNumericId(row.exam_id as number | string),
    submittedBy: coerceNumericId(row.submitted_by as number | string),
    submittedByName: String(row.submitted_by_name ?? 'Faculty'),
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    status: st,
    reviewedBy: row.reviewed_by
      ? coerceNumericId(row.reviewed_by as number | string)
      : null,
    reviewedByName: row.reviewed_by_name ? String(row.reviewed_by_name) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    reviewerComments: row.reviewer_comments ? String(row.reviewer_comments) : null,
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    reopenReason: row.reopen_reason ? String(row.reopen_reason) : null,
    totalStudents: Number(row.total_students ?? 0),
    enteredCount: Number(row.entered_count ?? 0),
    exceptionsCount: Number(row.exceptions_count ?? 0),
  };
}

function mapProfileRowToAuthUser(
  row: Record<string, unknown>,
  roles: RoleCode[],
  scopes: UserDataScope[]
): AuthUser {
  const uuid = String(row.id ?? '');
  const numericId = registerUuidMapping(uuid);
  const safeRoles: RoleCode[] = roles.length > 0 ? roles : ['FACULTY'];

  return {
    id: numericId,
    authId: uuid,
    collegeId:
      row.college_id !== null && row.college_id !== undefined
        ? coerceNumericId(row.college_id as number | string)
        : null,
    username: String(row.username ?? ''),
    email: String(row.email ?? ''),
    phone: row.phone ? String(row.phone) : undefined,
    fullName: String(row.full_name ?? 'User'),
    designation: String(row.designation ?? ''),
    department: String(row.department ?? ''),
    employeeCode: String(row.employee_code ?? ''),
    accountStatus: String(row.account_status ?? 'active') as AuthUser['accountStatus'],
    mustChangePassword: Boolean(row.must_change_password),
    createdVia: 'ADMIN',
    activatedAt: row.activated_at ? String(row.activated_at) : null,
    activationExpiresAt: row.activation_expires_at
      ? String(row.activation_expires_at)
      : null,
    failedLoginCount: Number(row.failed_login_count ?? 0),
    lockedUntil: row.locked_until ? String(row.locked_until) : null,
    passwordChangedAt: row.password_changed_at
      ? String(row.password_changed_at)
      : null,
    roles: safeRoles,
    effectiveRoles: safeRoles,
    permissions: combinePermissionsForRoles(safeRoles),
    scopes,
    lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
  };
}

async function fetchUsersList(): Promise<AuthUser[]> {
  const client = getSupabaseClient();
  const [profilesRes, userRolesRes, scopesRes] = await Promise.all([
    client.from('profiles').select('*').order('full_name', { ascending: true }),
    client.from('user_roles').select('user_id, role_code'),
    client.from('user_data_scopes').select('*').eq('is_active', true),
  ]);

  if (profilesRes.error) {
    throw mapPostgresError(profilesRes.error, 'Unable to load user profiles.');
  }
  if (userRolesRes.error) {
    throw mapPostgresError(userRolesRes.error, 'Unable to load user roles.');
  }
  if (scopesRes.error) {
    throw mapPostgresError(scopesRes.error, 'Unable to load user data scopes.');
  }

  const rolesByUser = new Map<string, RoleCode[]>();
  for (const ur of (userRolesRes.data ?? []) as Array<{ user_id?: string; role_code?: string }>) {
    const uid = String(ur.user_id ?? '');
    const code = String(ur.role_code ?? '') as RoleCode;
    if (uid && VALID_ROLES.has(code)) {
      const list = rolesByUser.get(uid) ?? [];
      if (!list.includes(code)) list.push(code);
      rolesByUser.set(uid, list);
    }
  }

  const scopesByUser = new Map<string, UserDataScope[]>();
  for (const s of (scopesRes.data ?? []) as Array<Record<string, unknown>>) {
    const uid = String(s.user_id ?? '');
    if (!uid) continue;
    const numUid = registerUuidMapping(uid);
    const normalizedType = String(s.scope_type ?? 'course').toLowerCase();
    const scopeType: ScopeType =
      normalizedType === 'year' ||
        normalizedType === 'semester' ||
        normalizedType === 'division' ||
        normalizedType === 'subject' ||
        normalizedType === 'offering'
        ? normalizedType
        : 'course';

    const typedFkRaw =
      scopeType === 'year'
        ? s.academic_year_id
        : scopeType === 'semester'
          ? s.semester_id
          : scopeType === 'division'
            ? s.division_id
            : scopeType === 'subject'
              ? s.subject_id
              : scopeType === 'offering'
                ? s.offering_id
                : s.course_id;
    const scopeItem: UserDataScope = {
      id: coerceNumericId(s.id as number | string),
      userId: numUid,
      scopeType,
      scopeRecordId: coerceNumericId(typedFkRaw as number | string),
      scopeLabel: String(s.scope_label ?? `Scope ${typedFkRaw ?? ''}`),
      accessLevel: String(s.access_level ?? 'WRITE').toUpperCase() === 'READ' ? 'READ' : 'WRITE',
      validFrom: String(s.valid_from ?? new Date().toISOString().slice(0, 10)),
      validTo: s.valid_to ? String(s.valid_to) : null,
      isActive: s.is_active !== false,
    };
    const list = scopesByUser.get(uid) ?? [];
    list.push(scopeItem);
    scopesByUser.set(uid, list);
  }

  return ((profilesRes.data ?? []) as Array<Record<string, unknown>>).map((row) => {
    const uid = String(row.id ?? '');
    const mapped = mapProfileRowToAuthUser(
      row,
      rolesByUser.get(uid) ?? ['FACULTY'],
      scopesByUser.get(uid) ?? []
    );
    registerActorName(mapped.fullName, mapped.id);
    return mapped;
  });
}

const MASTER_TABLE_MAP = {
  programmeLevel: 'programme_levels',
  course: 'courses',
  semester: 'semesters',
  division: 'divisions',
  subject: 'subjects',
  examType: 'exam_types',
} as const;

export const supabaseDataApi: CollegeResultService = {
  async login(payload) {
    const res = await authService.login(payload.identifier, payload.password, false);
    if (res.status !== 'OK') {
      throw new Error('Further verification is required before completing sign-in.');
    }
    return { user: res.user, accessToken: res.token };
  },

  async forgotPassword(email) {
    const res = await authService.forgotPassword(email, 'EMAIL');
    return {
      message:
        res.message ??
        'If the account exists, a verification code has been sent.',
    };
  },

  async activateAccount(token, newPassword) {
    const session = authService.getSessionSync();
    const email = session && !('expired' in session) ? session.user.email : '';
    await authService.activateComplete({
      verificationToken: token,
      email,
      tempPassword: '',
      newPassword,
    });
    return { message: 'Account activated.' };
  },

  async changePassword(currentPassword, newPassword) {
    const session = authService.getSessionSync();
    const userId = session && !('expired' in session) ? session.user.id : 0;
    return authService.changePassword(userId, currentPassword, newPassword);
  },

  async getNotifications(userId) {
    return notificationService.listForUser(userId);
  },

  async getMasters() {
    const [
      rawColleges,
      rawLevels,
      rawCourses,
      rawSemesters,
      rawDivisions,
      rawSubjects,
      rawExamTypes,
    ] = await Promise.all([
      selectAll('colleges'),
      selectAll('programme_levels'),
      selectAll('courses'),
      selectAll('semesters'),
      selectAll('divisions'),
      selectAll('subjects'),
      selectAll('exam_types'),
    ]);

    return {
      colleges: rawColleges.map(mapCollege),
      programmeLevels: rawLevels.map(mapProgrammeLevel),
      courses: rawCourses.map(mapCourse),
      semesters: rawSemesters.map(mapSemester),
      divisions: rawDivisions.map(mapDivision),
      subjects: rawSubjects.map(mapSubject),
      examTypes: rawExamTypes.map(mapExamType),
    } satisfies MastersBundle;
  },

  async getMasterUsage(): Promise<MasterUsageInfo> {
    return { inUse: false, usageCount: 0, reason: '' };
  },

  async toggleMasterStatus(entityType, id, actor) {
    const table = MASTER_TABLE_MAP[entityType];
    const client = getSupabaseClient();
    const remoteId = toRemoteId(id) ?? id;
    const { data: existing, error: fetchErr } = await client
      .from(table)
      .select('is_active')
      .eq('id', remoteId)
      .maybeSingle<{ is_active?: boolean }>();
    if (fetchErr) {
      throw mapPostgresError(fetchErr, `Unable to read ${entityType} status.`);
    }
    if (!existing) {
      throw new Error(NO_ACCESS_OR_MISSING_MESSAGE);
    }
    const nextActive = existing.is_active === false;
    const { data: updatedRows, error } = await client
      .from(table)
      .update({ is_active: nextActive })
      .eq('id', remoteId)
      .select();
    assertSingleRow(updatedRows, error, `Unable to toggle status for ${entityType}.`);
    await writeSupabaseAudit({
      actor,
      action: `${entityType.toUpperCase()}_STATUS_TOGGLE`,
      entity: table,
      recordId: String(id),
      after: { isActive: nextActive },
      remarks: `Toggled status for ${entityType} #${id}.`,
    });
  },

  async saveCollege(college, actor) {
    const client = getSupabaseClient();
    const payload = {
      college_code: college.collegeCode,
      college_name: college.name,
      address: college.address,
      city: college.city,
      state: college.state,
      email: college.email,
      phone: college.phone,
      affiliation_name: college.affiliationName,
      is_active: college.isActive ?? true,
    };
    const remoteId = toRemoteId(college.id);
    const { data, error } = remoteId
      ? await client.from('colleges').update(payload).eq('id', remoteId).select()
      : await client.from('colleges').insert(payload).select();
    const row = assertSingleRow(data, error, 'Unable to save college.');
    const mapped = mapCollege(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: college.id ? 'COLLEGE_UPDATE' : 'COLLEGE_CREATE',
      entity: 'colleges',
      recordId: String(mapped.id),
      after: payload,
      remarks: `Saved college ${mapped.name}.`,
    });
    return mapped;
  },

  async saveProgrammeLevel(level, actor) {
    const client = getSupabaseClient();
    const payload = {
      level_code: level.levelCode,
      level_name: level.levelName,
      is_active: level.isActive ?? true,
    };
    const remoteId = toRemoteId(level.id);
    const { data, error } = remoteId
      ? await client.from('programme_levels').update(payload).eq('id', remoteId).select()
      : await client.from('programme_levels').insert(payload).select();
    const row = assertSingleRow(data, error, 'Unable to save programme level.');
    const mapped = mapProgrammeLevel(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: level.id ? 'PROGRAMME_LEVEL_UPDATE' : 'PROGRAMME_LEVEL_CREATE',
      entity: 'programme_levels',
      recordId: String(mapped.id),
      after: payload,
      remarks: `Saved programme level ${mapped.levelName}.`,
    });
    return mapped;
  },

  async saveCourse(course, actor) {
    const client = getSupabaseClient();
    const payload = {
      college_id: toRemoteId(course.collegeId ?? actor?.collegeId),
      programme_level_id: toRemoteId(course.programmeLevelId),
      course_code: course.courseCode,
      course_name: course.courseName,
      duration_semesters: course.durationSemesters,
      is_active: course.isActive ?? true,
    };
    const remoteId = toRemoteId(course.id);
    const { data, error } = remoteId
      ? await client.from('courses').update(payload).eq('id', remoteId).select()
      : await client.from('courses').insert(payload).select();
    const row = assertSingleRow(data, error, 'Unable to save course.');
    const mapped = mapCourse(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: course.id ? 'COURSE_UPDATE' : 'COURSE_CREATE',
      entity: 'courses',
      recordId: String(mapped.id),
      courseId: mapped.id,
      after: payload,
      remarks: `Saved course ${mapped.courseCode}.`,
    });
    return mapped;
  },

  async saveSemester(semester, actor) {
    const client = getSupabaseClient();
    const payload = {
      course_id: toRemoteId(semester.courseId),
      semester_number: semester.semesterNumber,
      semester_name: semester.semesterName,
      is_active: semester.isActive ?? true,
    };
    const remoteId = toRemoteId(semester.id);
    const { data, error } = remoteId
      ? await client.from('semesters').update(payload).eq('id', remoteId).select()
      : await client.from('semesters').insert(payload).select();
    const row = assertSingleRow(data, error, 'Unable to save semester.');
    const mapped = mapSemester(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: semester.id ? 'SEMESTER_UPDATE' : 'SEMESTER_CREATE',
      entity: 'semesters',
      recordId: String(mapped.id),
      courseId: mapped.courseId,
      after: payload,
      remarks: `Saved semester ${mapped.semesterName}.`,
    });
    return mapped;
  },

  async saveDivision(division, actor) {
    const client = getSupabaseClient();
    const payload = {
      course_id: toRemoteId(division.courseId),
      semester_id: toRemoteId(division.semesterId),
      division_code: division.divisionCode,
      division_name: division.divisionName,
      is_active: division.isActive ?? true,
    };
    const remoteId = toRemoteId(division.id);
    const { data, error } = remoteId
      ? await client.from('divisions').update(payload).eq('id', remoteId).select()
      : await client.from('divisions').insert(payload).select();
    const row = assertSingleRow(data, error, 'Unable to save division.');
    const mapped = mapDivision(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: division.id ? 'DIVISION_UPDATE' : 'DIVISION_CREATE',
      entity: 'divisions',
      recordId: String(mapped.id),
      courseId: mapped.courseId,
      after: payload,
      remarks: `Saved division ${mapped.divisionName}.`,
    });
    return mapped;
  },

  async saveSubject(subject, actor) {
    const client = getSupabaseClient();
    const payload = {
      course_id: toRemoteId(subject.courseId),
      subject_code: subject.subjectCode,
      subject_name: subject.subjectName,
      subject_category: subject.subjectCategory,
      is_special_subject: subject.isSpecialSubject ?? false,
      credits: subject.credits,
      is_active: subject.isActive ?? true,
    };
    const remoteId = toRemoteId(subject.id);
    const { data, error } = remoteId
      ? await client.from('subjects').update(payload).eq('id', remoteId).select()
      : await client.from('subjects').insert(payload).select();
    const row = assertSingleRow(data, error, 'Unable to save subject.');
    const mapped = mapSubject(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: subject.id ? 'SUBJECT_UPDATE' : 'SUBJECT_CREATE',
      entity: 'subjects',
      recordId: String(mapped.id),
      courseId: mapped.courseId,
      after: payload,
      remarks: `Saved subject ${mapped.subjectCode}.`,
    });
    return mapped;
  },

  async saveExamType(examType, actor) {
    const client = getSupabaseClient();
    const payload = {
      college_id: toRemoteId(examType.collegeId ?? actor?.collegeId),
      exam_type_code: examType.examTypeCode,
      exam_type_name: examType.examTypeName,
      category: examType.category,
      default_sequence: examType.defaultSequence,
      is_active: examType.isActive ?? true,
    };
    const remoteId = toRemoteId(examType.id);
    const { data, error } = remoteId
      ? await client.from('exam_types').update(payload).eq('id', remoteId).select()
      : await client.from('exam_types').insert(payload).select();
    const row = assertSingleRow(data, error, 'Unable to save exam type.');
    const mapped = mapExamType(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: examType.id ? 'EXAM_TYPE_UPDATE' : 'EXAM_TYPE_CREATE',
      entity: 'exam_types',
      recordId: String(mapped.id),
      after: payload,
      remarks: `Saved exam type ${mapped.examTypeName}.`,
    });
    return mapped;
  },

  async getUsers() {
    return fetchUsersList();
  },

  async saveUser(payload) {
    const courseIds = payload.scopes
      .filter((s) => s.scopeType === 'course' && s.isActive)
      .map((s) => {
        const remote = toRemoteId(s.scopeRecordId);
        if (!remote) {
          throw new Error(`Course reference "${String(s.scopeRecordId)}" could not be resolved to a UUID.`);
        }
        return remote;
      });

    if (!payload.id) {
      const res = await invokeEdgeFunction<{
        user: {
          id: string;
          username: string;
          email: string;
          phone?: string;
          fullName: string;
          designation: string;
          department: string;
          roles: RoleCode[];
          courseIds: Array<number | string>;
          accountStatus: AuthUser['accountStatus'];
          activationExpiresAt?: string;
        };
        emailQueued?: boolean;
        delivery: (ChannelDeliveryOutcome & { provider?: string }) | null;
        oneTimeCredentials?: { username: string; temporaryPassword: string };
      }>('admin-create-user', {
        method: 'POST',
        body: {
          fullName: payload.fullName,
          email: payload.email,
          phone: normalizeIndianPhone(payload.phone ?? '') ?? payload.phone ?? '',
          employeeCode: payload.employeeCode,
          designation: payload.designation,
          department: payload.department,
          roles: payload.roles,
          courseIds,
        },
      });

      const numericId = registerUuidMapping(res.user.id);
      if (res.oneTimeCredentials) {
        communicationService.registerOneTimeCredentials(
          numericId,
          res.oneTimeCredentials
        );
      }

      const today = new Date().toISOString().slice(0, 10);
      const scopes: UserDataScope[] = res.user.courseIds.map((cid, idx) => ({
        id: idx + 1,
        userId: numericId,
        scopeType: 'course',
        scopeRecordId: coerceNumericId(cid),
        scopeLabel: `Course ${cid}`,
        accessLevel: 'WRITE',
        validFrom: today,
        validTo: null,
        isActive: true,
      }));

      const mappedUser: AuthUser = {
        id: numericId,
        authId: res.user.id,
        collegeId: payload.actor?.collegeId ?? 1,
        username: res.user.username,
        email: res.user.email,
        phone: res.user.phone,
        fullName: res.user.fullName,
        designation: res.user.designation,
        department: res.user.department,
        employeeCode: payload.employeeCode,
        accountStatus: res.user.accountStatus ?? 'invited',
        mustChangePassword: true,
        activatedAt: null,
        activationExpiresAt: res.user.activationExpiresAt ?? null,
        roles: res.user.roles,
        effectiveRoles: res.user.roles,
        permissions: combinePermissionsForRoles(res.user.roles),
        scopes,
        lastLoginAt: null,
      };

      const edgeEmailQueued =
        res.emailQueued === true ||
        (res.emailQueued === undefined &&
          Boolean(res.delivery) &&
          res.delivery?.provider !== 'console');

      const deliveries: ChannelDeliveryOutcome[] = [];
      let smtpEmailSent = false;
      let expressInvitePassword: string | undefined;

      if (edgeEmailQueued && res.delivery) {
        const { provider: _provider, ...deliveryFields } = res.delivery;
        deliveries.push({
          ...deliveryFields,
          logId: coerceNumericId(deliveryFields.logId),
          retrySource: 'outbox',
        });
      } else if (payload.sendEmail && res.oneTimeCredentials?.temporaryPassword) {
        expressInvitePassword = res.oneTimeCredentials.temporaryPassword;
        const emailRes = await triggerFacultyInviteEmail({
          userId: res.user.id,
          temporaryPassword: res.oneTimeCredentials.temporaryPassword,
        });
        smtpEmailSent = emailRes.sent;
        deliveries.push({
          channel: 'EMAIL',
          status: emailRes.sent ? 'SENT' : 'FAILED',
          attempts: 1,
          destinationMasked: maskEmail(res.user.email),
          error: emailRes.sent ? null : emailRes.message,
          logId: 0,
          retrySource: 'express',
        });
      }

      return {
        user: mappedUser,
        emailQueued: edgeEmailQueued,
        onboardingEmailSent: edgeEmailQueued
          ? res.delivery?.status === 'SENT'
          : smtpEmailSent,
        deliveries,
        canRevealOnce: Boolean(res.oneTimeCredentials),
        expressInvitePassword,
      };
    }

    const client = getSupabaseClient();
    const targetUuid = resolveRemoteUserId(payload.id);
    if (!targetUuid || /^\d+$/.test(targetUuid)) {
      throw new Error('Target user reference could not be resolved.');
    }

    const normalizedPhone = payload.phone?.trim()
      ? normalizeIndianPhone(payload.phone.trim()) ?? payload.phone.trim()
      : null;

    const { data: profRows, error: profErr } = await client
      .from('profiles')
      .update({
        full_name: payload.fullName.trim(),
        designation: payload.designation.trim(),
        department: payload.department.trim(),
        employee_code: payload.employeeCode.trim(),
        phone: normalizedPhone,
      })
      .eq('id', targetUuid)
      .select();

    assertSingleRow(profRows, profErr, 'Unable to update user profile.');

    await invokeEdgeFunction('admin-user-action', {
      method: 'POST',
      body: {
        userId: targetUuid,
        action: 'set_roles',
        roles: payload.roles,
      },
    });

    if (payload.roles.includes('COLLEGE_ADMIN') && courseIds.length === 1) {
      await invokeEdgeFunction('admin-user-action', {
        method: 'POST',
        body: {
          userId: targetUuid,
          action: 'change_course',
          courseId: courseIds[0],
        },
      });
    } else {
      await invokeEdgeFunction('admin-user-action', {
        method: 'POST',
        body: {
          userId: targetUuid,
          action: 'set_courses',
          courseIds,
        },
      });
    }

    const allUsers = await fetchUsersList();
    const updated = allUsers.find((u) => u.authId === targetUuid || u.id === payload.id);
    if (!updated) {
      throw new Error('User updated, but profile reload returned empty.');
    }

    return {
      user: updated,
      onboardingEmailSent: false,
      deliveries: [],
      canRevealOnce: false,
    };
  },

  async revealUserCredentials(userId, actor) {
    if (!actor) {
      throw new Error('Authentication required.');
    }
    return communicationService.revealOneTimeCredentials(userId, actor);
  },

  async toggleUserStatus(userId, status) {
    const targetUuid = resolveRemoteUserId(userId);
    if (!targetUuid || /^\d+$/.test(targetUuid)) {
      throw new Error('Target user not found.');
    }
    const action = status === 'inactive' ? 'deactivate' : 'activate';
    await invokeEdgeFunction('admin-user-action', {
      method: 'POST',
      body: { userId: targetUuid, action },
    });
    const users = await fetchUsersList();
    const updated = users.find((u) => u.authId === targetUuid || u.id === userId);
    if (!updated) throw new Error('User status updated, but user not found.');
    return updated;
  },

  async resetUserLock(userId) {
    return this.unlockUser(userId);
  },

  async unlockUser(userId) {
    const targetUuid = resolveRemoteUserId(userId);
    if (!targetUuid || /^\d+$/.test(targetUuid)) {
      throw new Error('Target user not found.');
    }
    await invokeEdgeFunction('admin-user-action', {
      method: 'POST',
      body: { userId: targetUuid, action: 'unlock' },
    });
    const users = await fetchUsersList();
    const updated = users.find((u) => u.authId === targetUuid || u.id === userId);
    if (!updated) throw new Error('User unlocked, but user not found.');
    return updated;
  },

  async resendCredentials(userId) {
    const targetUuid = resolveRemoteUserId(userId);
    if (!targetUuid || /^\d+$/.test(targetUuid)) {
      throw new Error('Target user not found.');
    }
    const res = await invokeEdgeFunction<{
      emailQueued?: boolean;
      delivery: (ChannelDeliveryOutcome & { provider?: string }) | null;
      oneTimeCredentials?: { username: string; temporaryPassword: string };
    }>('admin-user-action', {
      method: 'POST',
      body: { userId: targetUuid, action: 'resend_credentials' },
    });

    if (res.oneTimeCredentials) {
      communicationService.registerOneTimeCredentials(
        userId,
        res.oneTimeCredentials
      );
    }

    const edgeEmailQueued =
      res.emailQueued === true ||
      (res.emailQueued === undefined &&
        Boolean(res.delivery) &&
        res.delivery?.provider !== 'console');

    const deliveries: ChannelDeliveryOutcome[] = [];
    let emailSent = false;
    if (edgeEmailQueued && res.delivery) {
      const { provider: _provider, ...deliveryFields } = res.delivery;
      deliveries.push({ ...deliveryFields, logId: coerceNumericId(deliveryFields.logId) });
      emailSent = res.delivery.status === 'SENT';
    } else if (res.oneTimeCredentials?.temporaryPassword) {
      const emailRes = await triggerFacultyInviteEmail({
        userId: targetUuid,
        temporaryPassword: res.oneTimeCredentials.temporaryPassword,
      });
      emailSent = emailRes.sent;
      deliveries.push({
        channel: 'EMAIL',
        status: emailRes.sent ? 'SENT' : 'FAILED',
        attempts: 1,
        destinationMasked: '',
        error: emailRes.sent ? null : emailRes.message,
        logId: 0,
        retrySource: 'express',
      });
    }

    return {
      message: emailSent
        ? 'Fresh onboarding credentials have been emailed.'
        : 'Temporary password rotated, but email delivery reported an error.',
      deliveries,
      canRevealOnce: Boolean(res.oneTimeCredentials),
    };
  },

  async resendInvite(userId) {
    return this.resendCredentials(userId, { sendEmail: true });
  },

  async getNotificationLogs(currentUser) {
    return communicationService.listLogs({}, currentUser ?? null);
  },

  async getAcademicYears() {
    const rows = await selectAll('academic_years', { column: 'start_date', ascending: false });
    return rows.map(mapAcademicYear);
  },

  async createCurrentAcademicYear(payload, actor) {
    const client = getSupabaseClient();
    const collegeUuid = toRemoteId(actor?.collegeId);

    const { data, error } = await client.rpc('create_current_academic_year', {
      p_year_label: payload.yearLabel,
      p_start_date: payload.startDate,
      p_end_date: payload.endDate,
      p_college_id: collegeUuid,
    });

    if (error || !data) {
      throw mapPostgresError(error, 'Unable to create academic year.');
    }
    const mapped = mapAcademicYear(data as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: 'ACADEMIC_YEAR_CREATE',
      entity: 'academic_years',
      recordId: String(mapped.id),
      after: payload,
      remarks: `Created academic year ${mapped.yearLabel}.`,
    });
    return mapped;
  },

  async getOfferings(academicYearId) {
    const client = getSupabaseClient();
    const yearUuid = await resolveAcademicYearUuid(academicYearId);
    if (!yearUuid) return [];
    const { data, error } = await client
      .from('academic_offerings')
      .select('*')
      .eq('academic_year_id', yearUuid);
    if (error) {
      throw mapPostgresError(error, 'Unable to load academic offerings.');
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapOffering);
  },

  async createOffering(payload, actor) {
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('academic_offerings')
      .insert({
        academic_year_id: toRemoteId(payload.academicYearId),
        course_id: toRemoteId(payload.courseId),
        semester_id: toRemoteId(payload.semesterId),
        division_id: toRemoteId(payload.divisionId),
        subject_id: toRemoteId(payload.subjectId),
        section_label: payload.sectionLabel,
        status: payload.status ?? 'ACTIVE',
      })
      .select();
    const row = assertSingleRow(data, error, 'Unable to create offering.');
    const mapped = mapOffering(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: 'OFFERING_CREATE',
      entity: 'academic_offerings',
      recordId: String(mapped.id),
      courseId: mapped.courseId,
      remarks: `Created academic offering #${mapped.id}.`,
    });
    return mapped;
  },

  async bulkCreateCoreOfferings(payload, actor) {
    const [subjects, existing] = await Promise.all([
      selectAll('subjects'),
      this.getOfferings(payload.academicYearId, actor ?? null),
    ]);
    const coreSubjects = subjects
      .map(mapSubject)
      .filter((s) => s.courseId === payload.courseId && s.subjectCategory === 'core' && s.isActive);

    let addedCount = 0;
    let skippedCount = 0;
    const created: AcademicOffering[] = [];

    for (const subj of coreSubjects) {
      const exists = existing.some(
        (o) =>
          o.courseId === payload.courseId &&
          o.semesterId === payload.semesterId &&
          o.divisionId === payload.divisionId &&
          o.subjectId === subj.id
      );
      if (exists) {
        skippedCount += 1;
        continue;
      }
      const off = await this.createOffering(
        {
          academicYearId: payload.academicYearId,
          courseId: payload.courseId,
          semesterId: payload.semesterId,
          divisionId: payload.divisionId,
          subjectId: subj.id,
          sectionLabel: '',
          status: 'ACTIVE',
        },
        actor
      );
      created.push(off);
      addedCount += 1;
    }

    return { addedCount, skippedCount, created };
  },

  async toggleOfferingStatus(id, actor) {
    const client = getSupabaseClient();
    const remoteId = toRemoteId(id) ?? id;
    const { data: existing, error: fetchErr } = await client
      .from('academic_offerings')
      .select('status')
      .eq('id', remoteId)
      .maybeSingle<{ status?: string }>();
    if (fetchErr) throw mapPostgresError(fetchErr, 'Unable to read offering status.');
    if (!existing) throw new Error(NO_ACCESS_OR_MISSING_MESSAGE);
    const nextStatus = existing.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    const { data, error } = await client
      .from('academic_offerings')
      .update({ status: nextStatus })
      .eq('id', remoteId)
      .select();
    const row = assertSingleRow(data, error, 'Unable to update offering.');
    const mapped = mapOffering(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: 'OFFERING_STATUS_CHANGE',
      entity: 'academic_offerings',
      recordId: String(id),
      courseId: mapped.courseId,
      after: { status: nextStatus },
      remarks: `Updated offering #${id} status to ${nextStatus}.`,
    });
    return mapped;
  },

  async removeOffering(id, actor) {
    const client = getSupabaseClient();
    const remoteId = toRemoteId(id) ?? id;
    const { data, error } = await client
      .from('academic_offerings')
      .delete()
      .eq('id', remoteId)
      .select();
    assertSingleRow(data, error, 'Unable to remove offering.');
    await writeSupabaseAudit({
      actor,
      action: 'OFFERING_DELETE',
      entity: 'academic_offerings',
      recordId: String(id),
      remarks: `Removed offering #${id}.`,
    });
  },

  async getAllocations(academicYearId) {
    const [allocRows, users, offerings] = await Promise.all([
      selectAll('faculty_offering_assignments'),
      fetchUsersList(),
      this.getOfferings(academicYearId, null),
    ]);
    const offeringIds = new Set(offerings.map((o) => o.id));
    const userByUuid = new Map(
      users.filter((u) => u.authId).map((u) => [u.authId!, u])
    );

    return allocRows
      .filter((row) => offeringIds.has(coerceNumericId(row.offering_id as number | string)))
      .map((row) => {
        const facUuid = String(row.faculty_user_id ?? '');
        const matched = userByUuid.get(facUuid);
        return {
          id: coerceNumericId(row.id as number | string),
          facultyUserId: matched?.id ?? registerUuidMapping(facUuid),
          facultyName: matched?.fullName ?? 'Faculty',
          employeeCode: matched?.employeeCode ?? '',
          offeringId: coerceNumericId(row.offering_id as number | string),
          isFaculty: row.is_faculty !== false,
          isSubjectIncharge: Boolean(row.is_subject_incharge),
          validFrom: String(row.valid_from ?? new Date().toISOString().slice(0, 10)),
          validTo: row.valid_to ? String(row.valid_to) : null,
          isPrimary: Boolean(row.is_primary),
          isActive: row.is_active !== false,
        } satisfies FacultyAllocation;
      });
  },

  async saveAllocation(payload, actor) {
    const client = getSupabaseClient();
    const facultyUuid = resolveRemoteUserId(payload.facultyUserId);
    if (!facultyUuid) throw new Error('Faculty reference not found.');

    const dbPayload = {
      faculty_user_id: facultyUuid,
      offering_id: toRemoteId(payload.offeringId),
      is_faculty: payload.isFaculty,
      is_subject_incharge: payload.isSubjectIncharge,
      valid_from: payload.validFrom,
      valid_to: payload.validTo,
      is_primary: payload.isPrimary,
      is_active: payload.isActive,
    };

    const allocUuid = toRemoteId(payload.id);
    const { data, error } = allocUuid
      ? await client
        .from('faculty_offering_assignments')
        .update(dbPayload)
        .eq('id', allocUuid)
        .select()
      : await client
        .from('faculty_offering_assignments')
        .insert(dbPayload)
        .select();

    const row = assertSingleRow(data, error, 'Unable to save allocation.');
    const users = await fetchUsersList();
    const fac = users.find((u) => u.authId === facultyUuid || u.id === payload.facultyUserId);

    await writeSupabaseAudit({
      actor,
      action: payload.id ? 'ALLOCATION_UPDATE' : 'ALLOCATION_CREATE',
      entity: 'faculty_offering_assignments',
      recordId: String(row.id),
      remarks: `Saved faculty allocation for ${fac?.fullName ?? facultyUuid}.`,
    });

    return {
      id: coerceNumericId(row.id as number | string),
      facultyUserId: fac?.id ?? payload.facultyUserId,
      facultyName: fac?.fullName ?? 'Faculty',
      employeeCode: fac?.employeeCode ?? '',
      offeringId: payload.offeringId,
      isFaculty: payload.isFaculty,
      isSubjectIncharge: payload.isSubjectIncharge,
      validFrom: payload.validFrom,
      validTo: payload.validTo,
      isPrimary: payload.isPrimary,
      isActive: payload.isActive,
    };
  },

  async toggleAllocationStatus(id, actor) {
    const client = getSupabaseClient();
    const remoteId = toRemoteId(id) ?? id;
    const { data: existing, error: fetchErr } = await client
      .from('faculty_offering_assignments')
      .select('is_active')
      .eq('id', remoteId)
      .maybeSingle<{ is_active?: boolean }>();
    if (fetchErr) throw mapPostgresError(fetchErr, 'Unable to read allocation status.');
    if (!existing) throw new Error(NO_ACCESS_OR_MISSING_MESSAGE);
    const nextActive = existing.is_active === false;
    const { data, error } = await client
      .from('faculty_offering_assignments')
      .update({ is_active: nextActive })
      .eq('id', remoteId)
      .select();
    const row = assertSingleRow(data, error, 'Unable to toggle allocation.');
    await writeSupabaseAudit({
      actor,
      action: 'ALLOCATION_STATUS_CHANGE',
      entity: 'faculty_offering_assignments',
      recordId: String(id),
      after: { isActive: nextActive },
      remarks: `Toggled allocation #${id} status.`,
    });
    return {
      id: coerceNumericId(row.id as number | string),
      facultyUserId: coerceNumericId(row.faculty_user_id as number | string),
      facultyName: 'Faculty',
      employeeCode: '',
      offeringId: coerceNumericId(row.offering_id as number | string),
      isFaculty: row.is_faculty !== false,
      isSubjectIncharge: Boolean(row.is_subject_incharge),
      validFrom: String(row.valid_from ?? ''),
      validTo: row.valid_to ? String(row.valid_to) : null,
      isPrimary: Boolean(row.is_primary),
      isActive: Boolean(row.is_active),
    };
  },

  async endAllocation(id, actor) {
    const client = getSupabaseClient();
    const today = new Date().toISOString().slice(0, 10);
    const remoteId = toRemoteId(id) ?? id;
    const { data, error } = await client
      .from('faculty_offering_assignments')
      .update({ is_active: false, valid_to: today })
      .eq('id', remoteId)
      .select();
    const row = assertSingleRow(data, error, 'Unable to end allocation.');
    await writeSupabaseAudit({
      actor,
      action: 'ALLOCATION_END',
      entity: 'faculty_offering_assignments',
      recordId: String(id),
      after: { validTo: today, isActive: false },
      remarks: `Ended allocation #${id}.`,
    });
    return {
      id: coerceNumericId(row.id as number | string),
      facultyUserId: coerceNumericId(row.faculty_user_id as number | string),
      facultyName: 'Faculty',
      employeeCode: '',
      offeringId: coerceNumericId(row.offering_id as number | string),
      isFaculty: row.is_faculty !== false,
      isSubjectIncharge: Boolean(row.is_subject_incharge),
      validFrom: String(row.valid_from ?? ''),
      validTo: today,
      isPrimary: false,
      isActive: false,
    };
  },

  async getStudents(filters) {
    const [rawStudents, rawEnrolments, masters] = await Promise.all([
      selectAll('students'),
      selectAll('student_enrolments'),
      this.getMasters(),
    ]);

    const studentMap = new Map(rawStudents.map(mapStudent).map((s) => [s.id, s]));
    const courseMap = new Map(masters.courses.map((c) => [c.id, c]));
    const semMap = new Map(masters.semesters.map((s) => [s.id, s]));
    const divMap = new Map(masters.divisions.map((d) => [d.id, d]));

    let result: StudentWithEnrolment[] = rawEnrolments
      .map(mapEnrolment)
      .filter((enr) => enr.academicYearId === filters.academicYearId)
      .map((enr) => {
        const student = studentMap.get(enr.studentId);
        if (!student) return null;
        const course = courseMap.get(enr.courseId);
        const sem = semMap.get(enr.semesterId);
        const div = divMap.get(enr.divisionId);
        return {
          student,
          enrolment: enr,
          courseName: course?.courseName ?? '',
          courseCode: course?.courseCode ?? '',
          semesterName: sem?.semesterName ?? '',
          divisionName: div?.divisionName ?? '',
        };
      })
      .filter((item): item is StudentWithEnrolment => item !== null);

    if (filters.courseId) {
      result = result.filter((r) => r.enrolment.courseId === filters.courseId);
    }
    if (filters.semesterId) {
      result = result.filter((r) => r.enrolment.semesterId === filters.semesterId);
    }
    if (filters.divisionId) {
      result = result.filter((r) => r.enrolment.divisionId === filters.divisionId);
    }
    if (filters.searchQuery?.trim()) {
      const q = filters.searchQuery.trim().toLowerCase();
      result = result.filter(
        (r) =>
          r.student.fullName.toLowerCase().includes(q) ||
          r.student.admissionNumber.toLowerCase().includes(q) ||
          r.enrolment.rollNumber.toLowerCase().includes(q)
      );
    }

    return result;
  },

  async saveStudent(payload, actor) {
    const client = getSupabaseClient();
    const collegeUuid = toRemoteId(actor?.collegeId);
    if (!collegeUuid) {
      throw new Error('Unable to resolve college reference for this student.');
    }
    const studentDbPayload = {
      college_id: collegeUuid,
      admission_number: payload.admissionNumber,
      university_register_number: payload.universityRegisterNumber,
      full_name: payload.fullName,
      date_of_birth: payload.dateOfBirth ?? null,
      gender: payload.gender,
      email: payload.email,
      phone: payload.phone,
      admission_date: new Date().toISOString().slice(0, 10),
      status: 'ACTIVE',
    };

    const studentUuid = toRemoteId(payload.studentId);
    const { data: stRows, error: stErr } = studentUuid
      ? await client
        .from('students')
        .update(studentDbPayload)
        .eq('id', studentUuid)
        .select()
      : await client.from('students').insert(studentDbPayload).select();

    const stData = assertSingleRow(stRows, stErr, 'Unable to save student.');
    const student = mapStudent(stData as Record<string, unknown>);
    const savedStudentUuid = String((stData as Record<string, unknown>).id);
    const yearUuid = toRemoteId(payload.academicYearId);

    const { data: existingEnr } = await client
      .from('student_enrolments')
      .select('*')
      .eq('student_id', savedStudentUuid)
      .eq('academic_year_id', yearUuid)
      .maybeSingle();

    const enrPayload = {
      student_id: savedStudentUuid,
      academic_year_id: yearUuid,
      course_id: toRemoteId(payload.courseId),
      semester_id: toRemoteId(payload.semesterId),
      division_id: toRemoteId(payload.divisionId),
      roll_number: payload.rollNumber,
      enrolment_status: 'ACTIVE',
      admission_type: payload.admissionType ?? 'REGULAR',
    };

    const { data: enrRows, error: enrErr } = existingEnr
      ? await client
        .from('student_enrolments')
        .update(enrPayload)
        .eq('id', existingEnr.id)
        .select()
      : await client.from('student_enrolments').insert(enrPayload).select();

    const enrData = assertSingleRow(enrRows, enrErr, 'Unable to save enrolment.');
    const enrolment = mapEnrolment(enrData as Record<string, unknown>);

    await writeSupabaseAudit({
      actor,
      action: payload.studentId ? 'STUDENT_UPDATE' : 'STUDENT_CREATE',
      entity: 'students',
      recordId: String(student.id),
      courseId: payload.courseId,
      remarks: `Saved student ${student.fullName}.`,
    });

    const masters = await this.getMasters();
    return {
      student,
      enrolment,
      courseCode: masters.courses.find((c) => c.id === payload.courseId)?.courseCode ?? '',
      courseName: masters.courses.find((c) => c.id === payload.courseId)?.courseName ?? '',
      semesterName:
        masters.semesters.find((s) => s.id === payload.semesterId)?.semesterName ?? '',
      divisionName:
        masters.divisions.find((d) => d.id === payload.divisionId)?.divisionName ?? '',
    };
  },

  async toggleStudentStatus(studentId, actor) {
    const client = getSupabaseClient();
    const remoteStudentId = toRemoteId(studentId) ?? studentId;
    const { data: existing, error: fetchErr } = await client
      .from('students')
      .select('status')
      .eq('id', remoteStudentId)
      .maybeSingle<{ status?: string }>();
    if (fetchErr) throw mapPostgresError(fetchErr, 'Unable to read student status.');
    if (!existing) throw new Error(NO_ACCESS_OR_MISSING_MESSAGE);
    const nextStatus = existing.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE';
    const { data, error } = await client
      .from('students')
      .update({ status: nextStatus })
      .eq('id', remoteStudentId)
      .select();
    const row = assertSingleRow(data, error, 'Unable to update student status.');
    await writeSupabaseAudit({
      actor,
      action: 'STUDENT_STATUS_CHANGE',
      entity: 'students',
      recordId: String(studentId),
      after: { status: nextStatus },
      remarks: `Changed student #${studentId} status to ${nextStatus}.`,
    });
    return mapStudent(row as Record<string, unknown>);
  },

  async validateStudentImport(rows) {
    const validated = rows.map((row, idx) => {
      const errors: Array<{ field: string; value: string; message: string }> = [];
      const fullName = String(row.fullName ?? row['Full Name'] ?? '').trim();
      const admissionNumber = String(row.admissionNumber ?? row['Admission Number'] ?? '').trim();
      const rollNumber = String(row.rollNumber ?? row['Roll Number'] ?? '').trim();
      if (!fullName) {
        errors.push({ field: 'fullName', value: '', message: 'Full name is required.' });
      }
      if (!admissionNumber) {
        errors.push({
          field: 'admissionNumber',
          value: '',
          message: 'Admission number is required.',
        });
      }
      return {
        rowNumber: idx + 1,
        admissionNumber,
        universityRegisterNumber: String(
          row.universityRegisterNumber ?? row['Register Number'] ?? ''
        ).trim(),
        fullName,
        courseCode: String(row.courseCode ?? '').trim(),
        semesterNumber: Number(row.semesterNumber ?? 1),
        divisionCode: String(row.divisionCode ?? 'A').trim(),
        rollNumber,
        gender: (row.gender as Student['gender']) ?? null,
        email: String(row.email ?? '').trim(),
        phone: String(row.phone ?? '').trim(),
        valid: errors.length === 0,
        errors,
      };
    });

    const validRows = validated.filter((r) => r.valid).length;
    return {
      totalRows: validated.length,
      validRows,
      rejectedRows: validated.length - validRows,
      rows: validated,
    };
  },

  async confirmStudentImport(rows, academicYearId, target, actor) {
    const client = getSupabaseClient();
    let importedCount = 0;
    let rejectedCount = 0;
    const rowErrors: Array<{
      row_number: number;
      field_name: string;
      error_message: string;
      raw_row_json: Record<string, unknown> | null;
    }> = [];

    for (const row of rows) {
      if (!row.valid || !target) {
        rejectedCount += 1;
        for (const err of row.errors) {
          rowErrors.push({
            row_number: row.rowNumber,
            field_name: err.field ?? '',
            error_message: err.message,
            raw_row_json: { value: err.value ?? '' },
          });
        }
        continue;
      }
      await this.saveStudent(
        {
          admissionNumber: row.admissionNumber,
          universityRegisterNumber: row.universityRegisterNumber,
          fullName: row.fullName,
          gender: row.gender,
          email: row.email,
          phone: row.phone,
          academicYearId,
          courseId: target.courseId,
          semesterId: target.semesterId,
          divisionId: target.divisionId,
          rollNumber: row.rollNumber,
        },
        actor
      );
      importedCount += 1;
    }

    const actorUuid = actor ? resolveRemoteUserId(actor.id, actor) : null;
    const { data: batchRows, error: batchErr } = await client
      .from('import_batches')
      .insert({
        file_name: target?.fileName ?? 'import.csv',
        academic_year_id: toRemoteId(academicYearId),
        course_id: toRemoteId(target?.courseId),
        semester_id: toRemoteId(target?.semesterId),
        division_id: toRemoteId(target?.divisionId),
        total_rows: rows.length,
        valid_rows: importedCount,
        error_rows: rejectedCount,
        imported_by: actorUuid && !/^\d+$/.test(actorUuid) ? actorUuid : null,
        imported_by_name: actor?.fullName ?? 'Admin',
      })
      .select();

    const batchRow = assertSingleRow(batchRows, batchErr, 'Unable to record import batch.');
    const batchUuid = String(batchRow.id);
    const batchId = coerceNumericId(batchUuid);

    if (rowErrors.length > 0) {
      const { error: errInsert } = await client
        .from('import_row_errors')
        .insert(rowErrors.map((e) => ({ ...e, import_batch_id: batchUuid })));
      if (errInsert) {
        throw mapPostgresError(errInsert, 'Unable to record import row errors.');
      }
    }

    const batch: ImportBatch = {
      id: batchId,
      fileName: String(batchRow.file_name ?? target?.fileName ?? 'import.csv'),
      academicYearId,
      courseId: target?.courseId ?? 0,
      semesterId: target?.semesterId ?? 0,
      divisionId: target?.divisionId ?? 0,
      totalRows: Number(batchRow.total_rows ?? rows.length),
      validRows: Number(batchRow.valid_rows ?? importedCount),
      rejectedRows: Number(batchRow.error_rows ?? rejectedCount),
      importedBy: actor?.id ?? 0,
      importedByName: String(batchRow.imported_by_name ?? actor?.fullName ?? 'Admin'),
      importedAt: String(batchRow.created_at ?? new Date().toISOString()),
    };

    return { importedCount, rejectedCount, batch };
  },

  async getImportBatches() {
    const rows = await selectAll('import_batches', { column: 'created_at', ascending: false });
    return rows.map((row) => ({
      id: coerceNumericId(row.id as number | string),
      fileName: String(row.file_name ?? ''),
      academicYearId: coerceNumericId(row.academic_year_id as number | string),
      courseId: coerceNumericId(row.course_id as number | string),
      semesterId: coerceNumericId(row.semester_id as number | string),
      divisionId: coerceNumericId(row.division_id as number | string),
      totalRows: Number(row.total_rows ?? 0),
      validRows: Number(row.valid_rows ?? 0),
      rejectedRows: Number(row.error_rows ?? row.rejected_rows ?? 0),
      importedBy: coerceNumericId(row.imported_by as number | string),
      importedByName: String(row.imported_by_name ?? 'Admin'),
      importedAt: String(row.created_at ?? row.imported_at ?? new Date().toISOString()),
    }));
  },

  async promoteStudents(payload, actor) {
    const client = getSupabaseClient();
    const items =
      payload.items ??
      payload.enrolmentIds.map((enrolmentId) => ({ enrolmentId, action: 'PROMOTE' as const }));

    let promotedCount = 0;
    let repeatedCount = 0;

    for (const item of items) {
      const enrUuid = toRemoteId(item.enrolmentId) ?? item.enrolmentId;
      const { data: src, error: srcErr } = await client
        .from('student_enrolments')
        .select('*')
        .eq('id', enrUuid)
        .maybeSingle();
      if (srcErr) throw mapPostgresError(srcErr, 'Unable to read enrolment record.');
      if (!src) throw new Error(NO_ACCESS_OR_MISSING_MESSAGE);

      const isRepeat = item.action === 'REPEAT';
      const { data: updRows, error: updErr } = await client
        .from('student_enrolments')
        .update({ enrolment_status: isRepeat ? 'REPEATED' : 'PROMOTED' })
        .eq('id', enrUuid)
        .select();
      assertSingleRow(updRows, updErr, 'Unable to update existing enrolment.');

      const { data: insRows, error: insErr } = await client
        .from('student_enrolments')
        .insert({
          student_id: src.student_id,
          academic_year_id: toRemoteId(payload.targetAcademicYearId),
          course_id: src.course_id,
          semester_id: isRepeat ? src.semester_id : toRemoteId(payload.targetSemesterId),
          division_id: isRepeat
            ? toRemoteId(payload.repeaterDivisionId) ?? src.division_id
            : toRemoteId(payload.targetDivisionId),
          roll_number: src.roll_number,
          enrolment_status: 'ACTIVE',
          admission_type: src.admission_type ?? 'REGULAR',
          promoted_from_enrolment_id: enrUuid,
          is_repeater: isRepeat,
        })
        .select();
      assertSingleRow(insRows, insErr, 'Unable to create promoted enrolment.');

      if (isRepeat) repeatedCount += 1;
      else promotedCount += 1;
    }

    await writeSupabaseAudit({
      actor,
      action: 'STUDENT_PROMOTE',
      entity: 'student_enrolments',
      recordId: `Y-${payload.targetAcademicYearId}`,
      after: { promotedCount, repeatedCount },
      remarks: `Promoted ${promotedCount} and repeated ${repeatedCount} student enrolments.`,
    });

    return { promotedCount, repeatedCount };
  },

  async getExams(academicYearId) {
    const client = getSupabaseClient();
    const yearUuid = await resolveAcademicYearUuid(academicYearId);
    if (!yearUuid) return [];
    const { data, error } = await client
      .from('exam_instances')
      .select('*')
      .eq('academic_year_id', yearUuid);
    if (error) {
      throw mapPostgresError(error, 'Unable to load examinations.');
    }
    return ((data ?? []) as Array<Record<string, unknown>>).map(mapExamInstance);
  },

  async saveExam(payload, actor) {
    const client = getSupabaseClient();
    const academicYearUuid = await resolveAcademicYearUuid(payload.academicYearId);
    const dbPayload = {
      academic_year_id: academicYearUuid,
      course_id: toRemoteId(payload.courseId),
      semester_term: payload.semesterTerm,
      exam_type_id: toRemoteId(payload.examTypeId),
      exam_name: payload.examName,
      exam_sequence: payload.examSequence,
      start_date: payload.startDate,
      end_date: payload.endDate,
      status: payload.status,
    };
    const examUuid = toRemoteId(payload.id);
    const { data, error } = examUuid
      ? await client.from('exam_instances').update(dbPayload).eq('id', examUuid).select()
      : await client.from('exam_instances').insert(dbPayload).select();
    const row = assertSingleRow(data, error, 'Unable to save exam.');
    const mapped = mapExamInstance(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: payload.id ? 'EXAM_UPDATE' : 'EXAM_CREATE',
      entity: 'exam_instances',
      recordId: String(mapped.id),
      courseId: mapped.courseId,
      remarks: `Saved exam ${mapped.examName}.`,
    });
    return mapped;
  },

  async updateExamStatus(examId, status, actor) {
    const client = getSupabaseClient();
    const examUuid = toRemoteId(examId) ?? examId;
    const { data, error } = await client
      .from('exam_instances')
      .update({ status })
      .eq('id', examUuid)
      .select();
    const row = assertSingleRow(data, error, 'Unable to update exam status.');
    const mapped = mapExamInstance(row as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: 'EXAM_STATUS_CHANGE',
      entity: 'exam_instances',
      recordId: String(examId),
      courseId: mapped.courseId,
      after: { status },
      remarks: `Updated exam #${examId} status to ${status}.`,
    });
    return mapped;
  },

  async getExamMarksLockStatus(examId) {
    const client = getSupabaseClient();
    const examUuid = toRemoteId(examId) ?? examId;
    const { data: configs } = await client
      .from('assessment_configs')
      .select('id')
      .eq('exam_id', examUuid);
    const configIds = (configs ?? []).map((c) => c.id);
    if (configIds.length === 0) {
      return { locked: false, marksCount: 0, submissionsCount: 0, reason: '' };
    }
    const [{ count: marksCount }, { count: submissionsCount }] = await Promise.all([
      client
        .from('marks_entries')
        .select('id', { count: 'exact', head: true })
        .in('assessment_config_id', configIds),
      client
        .from('marks_submissions')
        .select('id', { count: 'exact', head: true })
        .eq('exam_id', examUuid),
    ]);
    const mCount = marksCount ?? 0;
    const sCount = submissionsCount ?? 0;
    return {
      locked: mCount > 0 || sCount > 0,
      marksCount: mCount,
      submissionsCount: sCount,
      reason: mCount > 0 ? 'Marks have already been entered for this examination.' : '',
    };
  },

  async getAssessmentConfigs(academicYearId) {
    const [exams, configs] = await Promise.all([
      this.getExams(academicYearId, null),
      selectAll('assessment_configs'),
    ]);
    const examIds = new Set(exams.map((e) => e.id));
    return configs
      .map(mapAssessmentConfig)
      .filter((c) => examIds.has(c.examId));
  },

  async saveAssessmentConfig(payload, actor) {
    const client = getSupabaseClient();
    const dbPayload = {
      offering_id: toRemoteId(payload.offeringId),
      exam_id: toRemoteId(payload.examId),
      max_marks: payload.maxMarks,
      passing_marks: payload.passingMarks,
      weightage: payload.weightage,
      allow_decimal: payload.allowDecimal,
      absent_handling: payload.absentHandling,
      is_active: payload.isActive,
    };
    const cfgUuid = toRemoteId(payload.id);
    const { data, error } = cfgUuid
      ? await client.from('assessment_configs').update(dbPayload).eq('id', cfgUuid).select()
      : await client.from('assessment_configs').insert(dbPayload).select();
    const row = assertSingleRow(data, error, 'Unable to save assessment config.');
    await writeSupabaseAudit({
      actor,
      action: 'ASSESSMENT_CONFIG_SAVE',
      entity: 'assessment_configs',
      recordId: String(row.id),
      remarks: `Saved assessment configuration #${row.id}.`,
    });
    return mapAssessmentConfig(row as Record<string, unknown>);
  },

  async saveAssessmentConfigsBatch(examId, configs, actor) {
    const saved: AssessmentConfig[] = [];
    for (const cfg of configs) {
      saved.push(await this.saveAssessmentConfig({ ...cfg, examId }, actor));
    }
    return saved;
  },

  async getMarksGrid(offeringId, examId) {
    const client = getSupabaseClient();
    const offUuid = toRemoteId(offeringId) ?? offeringId;
    const examUuid = toRemoteId(examId) ?? examId;
    const [{ data: offRow }, { data: examRow }, { data: cfgRow }, { data: subRow }] =
      await Promise.all([
        client.from('academic_offerings').select('*').eq('id', offUuid).maybeSingle(),
        client.from('exam_instances').select('*').eq('id', examUuid).maybeSingle(),
        client
          .from('assessment_configs')
          .select('*')
          .eq('offering_id', offUuid)
          .eq('exam_id', examUuid)
          .maybeSingle(),
        client
          .from('marks_submissions')
          .select('*')
          .eq('offering_id', offUuid)
          .eq('exam_id', examUuid)
          .maybeSingle(),
      ]);

    if (!offRow || !examRow || !cfgRow) {
      throw new Error('Marks configuration for this offering and exam was not found.');
    }

    const offering = mapOffering(offRow as Record<string, unknown>);
    const exam = mapExamInstance(examRow as Record<string, unknown>);
    const config = mapAssessmentConfig(cfgRow as Record<string, unknown>);
    const submission = subRow ? mapSubmission(subRow as Record<string, unknown>) : null;

    const [{ data: enrRows }, { data: markRows }, rawStudents] = await Promise.all([
      client
        .from('student_enrolments')
        .select('*')
        .eq('academic_year_id', (offRow as Record<string, unknown>).academic_year_id)
        .eq('course_id', (offRow as Record<string, unknown>).course_id)
        .eq('semester_id', (offRow as Record<string, unknown>).semester_id)
        .eq('division_id', (offRow as Record<string, unknown>).division_id),
      client
        .from('marks_entries')
        .select('*')
        .eq('assessment_config_id', (cfgRow as Record<string, unknown>).id),
      selectAll('students'),
    ]);

    const studentMap = new Map(rawStudents.map(mapStudent).map((s) => [s.id, s]));
    const markByEnrolment = new Map(
      ((markRows ?? []) as Array<Record<string, unknown>>)
        .map(mapMarksEntry)
        .map((m) => [m.enrolmentId, m])
    );

    const rows = ((enrRows ?? []) as Array<Record<string, unknown>>)
      .map(mapEnrolment)
      .map((enr) => {
        const student = studentMap.get(enr.studentId);
        const existingMark = markByEnrolment.get(enr.id);
        return {
          enrolmentId: enr.id,
          studentId: enr.studentId,
          rollNumber: enr.rollNumber,
          admissionNumber: student?.admissionNumber ?? '',
          fullName: student?.fullName ?? 'Student',
          marksObtained: existingMark?.marksObtained ?? null,
          attendanceStatus: existingMark?.attendanceStatus ?? ('present' as const),
          resultStatus: existingMark?.resultStatus ?? ('PENDING' as const),
          versionNo: existingMark?.versionNo ?? 1,
        };
      });

    return { offering, exam, config, submission, rows };
  },

  async saveMarksDraft(offeringId, examId, rows, actor) {
    const grid = await this.getMarksGrid(offeringId, examId, actor);
    const client = getSupabaseClient();

    const rpcRows = rows.map((row) => ({
      enrolment_id: toRemoteId(row.enrolmentId) ?? row.enrolmentId,
      marks_obtained: row.marksObtained,
      attendance_status: row.attendanceStatus,
      result_status: computeResultStatus(
        row.marksObtained,
        row.attendanceStatus,
        grid.config.passingMarks
      ),
    }));

    const { error: rpcErr } = await client.rpc('save_marks_batch', {
      p_offering_id: toRemoteId(offeringId) ?? offeringId,
      p_exam_id: toRemoteId(examId) ?? examId,
      p_rows: rpcRows,
    });

    if (rpcErr) {
      throw mapPostgresError(rpcErr, 'Unable to save marks batch.');
    }

    await writeSupabaseAudit({
      actor,
      action: 'MARKS_DRAFT_SAVE',
      entity: 'marks_entries',
      recordId: `${offeringId}-${examId}`,
      courseId: grid.offering.courseId,
      remarks: `Saved ${rows.length} marks entries as draft.`,
    });

    return this.getMarksGrid(offeringId, examId, actor);
  },

  async submitMarksBatch(offeringId, examId, actor) {
    const grid = await this.getMarksGrid(offeringId, examId, actor);
    const client = getSupabaseClient();

    const { data, error } = await client.rpc('submit_marks', {
      p_offering_id: toRemoteId(offeringId) ?? offeringId,
      p_exam_id: toRemoteId(examId) ?? examId,
    });

    if (error || !data) {
      throw mapPostgresError(error, 'Unable to submit marks.');
    }
    const sub = mapSubmission(data as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: 'MARKS_SUBMIT',
      entity: 'marks_submissions',
      recordId: String(sub.id),
      courseId: grid.offering.courseId,
      remarks: `Submitted marks batch for offering #${offeringId}.`,
    });
    return sub;
  },

  async getSubmissions(academicYearId) {
    const [rawSubs, offerings, exams, configs, masters] = await Promise.all([
      selectAll('marks_submissions'),
      this.getOfferings(academicYearId, null),
      this.getExams(academicYearId, null),
      this.getAssessmentConfigs(academicYearId, null),
      this.getMasters(),
    ]);

    const offMap = new Map(offerings.map((o) => [o.id, o]));
    const examMap = new Map(exams.map((e) => [e.id, e]));
    const courseMap = new Map(masters.courses.map((c) => [c.id, c]));
    const semMap = new Map(masters.semesters.map((s) => [s.id, s]));
    const divMap = new Map(masters.divisions.map((d) => [d.id, d]));
    const subjMap = new Map(masters.subjects.map((s) => [s.id, s]));

    const views: SubmissionDetailView[] = [];
    for (const raw of rawSubs) {
      const sub = mapSubmission(raw);
      const off = offMap.get(sub.offeringId);
      const exam = examMap.get(sub.examId);
      if (!off || !exam) continue;
      const cfg = configs.find(
        (c) => c.offeringId === sub.offeringId && c.examId === sub.examId
      );
      const course = courseMap.get(off.courseId);
      const sem = semMap.get(off.semesterId);
      const div = divMap.get(off.divisionId);
      const subj = subjMap.get(off.subjectId);

      views.push({
        submission: sub,
        offeringLabel: `${course?.courseCode ?? ''} ${sem?.semesterName ?? ''} ${div?.divisionName ?? ''}`.trim(),
        courseCode: course?.courseCode ?? '',
        semesterName: sem?.semesterName ?? '',
        divisionName: div?.divisionName ?? '',
        subjectCode: subj?.subjectCode ?? '',
        subjectName: subj?.subjectName ?? '',
        examName: exam.examName,
        maxMarks: cfg?.maxMarks ?? 100,
        passingMarks: cfg?.passingMarks ?? 40,
        metrics: computeResultMetrics([], new Map()),
        rows: [],
      });
    }
    return views;
  },

  async reviewSubmission({ submissionId, action, commentOrReason, actor }) {
    const client = getSupabaseClient();
    const { data, error } = await client.rpc('review_submission', {
      p_submission_id: toRemoteId(submissionId) ?? submissionId,
      p_action: action,
      p_comment: commentOrReason ?? null,
    });

    if (error || !data) {
      throw mapPostgresError(error, 'Unable to review submission.');
    }
    const sub = mapSubmission(data as Record<string, unknown>);
    await writeSupabaseAudit({
      actor,
      action: `MARKS_${action.toUpperCase()}`,
      entity: 'marks_submissions',
      recordId: String(submissionId),
      after: { status: sub.status, commentOrReason },
      remarks: `${action} marks submission #${submissionId}.`,
    });
    return sub;
  },

  async getDashboardBundle(filters, currentUser) {
    const [analytics, logs, events, users] = await Promise.all([
      this.getResultsAnalytics(filters, currentUser),
      this.getAuditLogs({}, currentUser),
      loginEventService.list({ limit: 8 }, currentUser).catch(() => []),
      this.getUsers(currentUser).catch(() => []),
    ]);

    return {
      metrics: analytics.metrics,
      subjectBreakdown: analytics.bySubject,
      examBreakdown: analytics.byExam,
      divisionBreakdown: analytics.byDivision,
      semesterTrend: analytics.bySemester.map((s) => ({
        label: s.label,
        passPct: s.metrics.passPct ?? 0,
        average: s.metrics.average ?? 0,
      })),
      topPerformers: analytics.topPerformers,
      backlogDistribution: analytics.backlogDistribution,
      pendingWorkload: [],
      recentActivity: logs.slice(0, 12),
      adminAccounts: users.filter((u) => u.roles.includes('COLLEGE_ADMIN')),
      recentLoginEvents: events,
      yoyTrend: analytics.yearOnYear,
    } satisfies DashboardBundle;
  },

  async getResultsAnalytics(filters) {
    const [
      masters,
      rawMarks,
      rawConfigs,
      rawOfferings,
      rawExams,
      rawEnrolments,
      rawStudents,
      rawYears,
    ] = await Promise.all([
      this.getMasters(),
      selectAll('marks_entries'),
      selectAll('assessment_configs'),
      selectAll('academic_offerings'),
      selectAll('exam_instances'),
      selectAll('student_enrolments'),
      selectAll('students'),
      this.getAcademicYears(),
    ]);

    const marks = rawMarks.map(mapMarksEntry);
    const configs = rawConfigs.map(mapAssessmentConfig);
    const offerings = rawOfferings.map(mapOffering);
    const exams = rawExams.map(mapExamInstance);
    const enrolments = rawEnrolments.map(mapEnrolment);
    const students = rawStudents.map(mapStudent);

    const courseMap = new Map(masters.courses.map((c) => [c.id, c]));
    const semesterMap = new Map(masters.semesters.map((s) => [s.id, s]));
    const divisionMap = new Map(masters.divisions.map((d) => [d.id, d]));
    const subjectMap = new Map(masters.subjects.map((s) => [s.id, s]));
    const examTypeMap = new Map(masters.examTypes.map((t) => [t.id, t]));
    const offeringMap = new Map(offerings.map((o) => [o.id, o]));
    const examMap = new Map(exams.map((e) => [e.id, e]));
    const configMap = new Map(configs.map((c) => [c.id, c]));
    const enrolmentMap = new Map(enrolments.map((e) => [e.id, e]));
    const studentMap = new Map(students.map((s) => [s.id, s]));

    const passingMap = new Map(configs.map((c) => [c.id, c.passingMarks]));
    const maxMap = new Map(configs.map((c) => [c.id, c.maxMarks]));

    const resolvedYearUuid = filters.academicYearId
      ? await resolveAcademicYearUuid(filters.academicYearId)
      : null;
    const filterAcademicYearId = resolvedYearUuid
      ? coerceNumericId(resolvedYearUuid)
      : null;
    const filterCourseId = filters.courseId ?? null;
    const filterSemesterId = filters.semesterId ?? null;
    const filterDivisionId = filters.divisionId ?? null;
    const filterSubjectId = filters.subjectId ?? null;
    const filterExamTypeId = filters.examTypeId ?? null;

    const filteredMarks = marks.filter((m) => {
      const cfg = configMap.get(m.assessmentConfigId);
      if (!cfg) return false;
      const off = offeringMap.get(cfg.offeringId);
      const ex = examMap.get(cfg.examId);
      if (!off || !ex) return false;
      if (filterAcademicYearId && off.academicYearId !== filterAcademicYearId) return false;
      if (filterCourseId && off.courseId !== filterCourseId) return false;
      if (filterSemesterId && off.semesterId !== filterSemesterId) return false;
      if (filterDivisionId && off.divisionId !== filterDivisionId) return false;
      if (filterSubjectId && off.subjectId !== filterSubjectId) return false;
      if (filterExamTypeId && ex.examTypeId !== filterExamTypeId) return false;
      return true;
    });

    const rawEntryMetrics = computeResultMetrics(
      filteredMarks,
      passingMap,
      'EXCLUDE_APPEARED',
      maxMap
    );

    // Aggregate unique student-level KPIs when viewing multiple subjects
    // so "Total Appeared", "Passed Students", "Failed Students", and "Pass %"
    // count real students (e.g. 62) instead of subject-mark entries (e.g. 372).
    const marksByEnrolmentForKpi = new Map<number, MarksEntry[]>();
    for (const m of filteredMarks) {
      const list = marksByEnrolmentForKpi.get(m.enrolmentId) ?? [];
      list.push(m);
      marksByEnrolmentForKpi.set(m.enrolmentId, list);
    }

    let metrics = rawEntryMetrics;
    if (!filterSubjectId && marksByEnrolmentForKpi.size > 0) {
      let stuTotal = 0;
      let stuAppeared = 0;
      let stuPassed = 0;
      let stuFailed = 0;
      let stuAbsent = 0;
      let stuWithheld = 0;
      let stuExempt = 0;
      const pcts: number[] = [];

      for (const stuMarks of marksByEnrolmentForKpi.values()) {
        stuTotal += 1;
        let hasPresent = false;
        let hasFail = false;
        let hasAbsent = false;
        let hasWithheld = false;
        let totalObt = 0;
        let totalMax = 0;

        for (const m of stuMarks) {
          const cfg = configMap.get(m.assessmentConfigId);
          if (m.attendanceStatus === 'present' && m.marksObtained !== null) {
            hasPresent = true;
            if (cfg) {
              totalObt += m.marksObtained;
              totalMax += cfg.maxMarks;
              if (m.marksObtained < cfg.passingMarks) {
                hasFail = true;
              }
            } else if (m.resultStatus === 'FAIL') {
              hasFail = true;
            }
          } else if (m.attendanceStatus === 'absent' || m.resultStatus === 'ABSENT') {
            hasAbsent = true;
          } else if (m.attendanceStatus === 'withheld' || m.resultStatus === 'WITHHELD') {
            hasWithheld = true;
          } else if (m.attendanceStatus === 'exempt' || m.resultStatus === 'EXEMPT') {
            // Ignored for pass/fail
          } else if (m.resultStatus === 'FAIL') {
            hasFail = true;
          }
        }

        if (hasWithheld) {
          stuWithheld += 1;
        } else if (hasPresent) {
          stuAppeared += 1;
          if (hasFail) {
            stuFailed += 1;
          } else {
            stuPassed += 1;
          }
          if (totalMax > 0) {
            pcts.push(Number(((totalObt / totalMax) * 100).toFixed(2)));
          }
        } else if (hasAbsent) {
          stuAbsent += 1;
        } else {
          stuExempt += 1;
        }
      }

      const avg =
        pcts.length > 0
          ? Number((pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(2))
          : null;
      const high = pcts.length > 0 ? Math.max(...pcts) : null;
      const low = pcts.length > 0 ? Math.min(...pcts) : null;

      metrics = {
        ...rawEntryMetrics,
        totalStudents: stuTotal,
        appeared: stuAppeared,
        passed: stuPassed,
        failed: stuFailed,
        absent: stuAbsent,
        withheld: stuWithheld,
        exempt: stuExempt,
        passPct:
          stuAppeared > 0
            ? Number(((stuPassed / stuAppeared) * 100).toFixed(2))
            : null,
        average: avg,
        highest: high,
        lowest: low,
      };
    }

    const groupMarks = <K extends number>(
      keyFn: (m: MarksEntry) => K | null
    ): Map<K, MarksEntry[]> => {
      const groups = new Map<K, MarksEntry[]>();
      for (const m of filteredMarks) {
        const key = keyFn(m);
        if (key === null) continue;
        const list = groups.get(key) ?? [];
        list.push(m);
        groups.set(key, list);
      }
      return groups;
    };

    // By Subject
    const subjectGroups = groupMarks((m) => {
      const cfg = configMap.get(m.assessmentConfigId);
      const off = cfg ? offeringMap.get(cfg.offeringId) : undefined;
      return off ? off.subjectId : null;
    });
    const bySubject: ResultBreakdownRow[] = Array.from(subjectGroups.entries())
      .map(([subjectId, list]) => {
        const subj = subjectMap.get(subjectId);
        return {
          id: subjectId,
          label: subj?.subjectName ?? subj?.subjectCode ?? `Subject ${subjectId}`,
          sublabel: subj?.subjectCode ?? '',
          metrics: computeResultMetrics(list, passingMap, 'EXCLUDE_APPEARED', maxMap),
        };
      })
      .sort((a, b) => (b.metrics.passPct ?? -1) - (a.metrics.passPct ?? -1));

    // By Exam
    const examGroups = groupMarks((m) => {
      const cfg = configMap.get(m.assessmentConfigId);
      return cfg ? cfg.examId : null;
    });
    const byExam: ResultBreakdownRow[] = Array.from(examGroups.entries())
      .map(([examId, list]) => {
        const ex = examMap.get(examId);
        const et = ex ? examTypeMap.get(ex.examTypeId) : undefined;
        return {
          id: examId,
          label: ex?.examName ?? `Exam ${examId}`,
          sublabel: et?.examTypeCode ?? ex?.semesterTerm,
          metrics: computeResultMetrics(list, passingMap, 'EXCLUDE_APPEARED', maxMap),
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));

    // By Semester
    const semGroups = groupMarks((m) => {
      const cfg = configMap.get(m.assessmentConfigId);
      const off = cfg ? offeringMap.get(cfg.offeringId) : undefined;
      return off ? off.semesterId : null;
    });
    const bySemester: ResultBreakdownRow[] = Array.from(semGroups.entries())
      .map(([semesterId, list]) => {
        const sem = semesterMap.get(semesterId);
        return {
          id: semesterId,
          label: sem ? `Sem ${sem.semesterNumber}` : `Sem ${semesterId}`,
          sublabel: sem?.semesterName,
          metrics: computeResultMetrics(list, passingMap, 'EXCLUDE_APPEARED', maxMap),
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));

    // By Division
    const divGroups = groupMarks((m) => {
      const cfg = configMap.get(m.assessmentConfigId);
      const off = cfg ? offeringMap.get(cfg.offeringId) : undefined;
      return off ? off.divisionId : null;
    });
    const byDivision: ResultBreakdownRow[] = Array.from(divGroups.entries())
      .map(([divisionId, list]) => {
        const div = divisionMap.get(divisionId);
        return {
          id: divisionId,
          label: div ? `Div ${div.divisionCode}` : `Div ${divisionId}`,
          sublabel: div?.divisionName,
          metrics: computeResultMetrics(list, passingMap, 'EXCLUDE_APPEARED', maxMap),
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));

    // By Course
    const courseGroups = groupMarks((m) => {
      const cfg = configMap.get(m.assessmentConfigId);
      const off = cfg ? offeringMap.get(cfg.offeringId) : undefined;
      return off ? off.courseId : null;
    });
    const byCourse: ResultBreakdownRow[] = Array.from(courseGroups.entries()).map(
      ([courseId, list]) => {
        const c = courseMap.get(courseId);
        return {
          id: courseId,
          label: c?.courseCode ?? `Course ${courseId}`,
          sublabel: c?.courseName,
          metrics: computeResultMetrics(list, passingMap, 'EXCLUDE_APPEARED', maxMap),
        };
      }
    );

    // Top Performers & Backlogs (per student enrolment)
    const marksByEnrolment = new Map<number, MarksEntry[]>();
    for (const m of filteredMarks) {
      const list = marksByEnrolment.get(m.enrolmentId) ?? [];
      list.push(m);
      marksByEnrolment.set(m.enrolmentId, list);
    }

    const topPerformers: TopPerformerRow[] = [];
    const backlogs: BacklogStudentRow[] = [];
    const backlogCounts = new Map<number, number>();

    for (const [enrolmentId, stuMarks] of marksByEnrolment.entries()) {
      const enr = enrolmentMap.get(enrolmentId);
      const stu = enr ? studentMap.get(enr.studentId) : undefined;
      if (!enr || !stu) continue;

      const course = courseMap.get(enr.courseId);
      const sem = semesterMap.get(enr.semesterId);
      const div = divisionMap.get(enr.divisionId);

      let totalObtained = 0;
      let totalMax = 0;
      let subjectsEvaluated = 0;
      const failedSubjects: string[] = [];

      for (const m of stuMarks) {
        const cfg = configMap.get(m.assessmentConfigId);
        const off = cfg ? offeringMap.get(cfg.offeringId) : undefined;
        const subj = off ? subjectMap.get(off.subjectId) : undefined;
        if (!cfg) continue;

        if (m.attendanceStatus === 'present' && m.marksObtained !== null) {
          totalObtained += m.marksObtained;
          totalMax += cfg.maxMarks;
          subjectsEvaluated += 1;
          if (m.marksObtained < cfg.passingMarks) {
            failedSubjects.push(subj?.subjectCode ?? `SUB-${off?.subjectId ?? ''}`);
          }
        } else if (m.resultStatus === 'FAIL') {
          failedSubjects.push(subj?.subjectCode ?? `SUB-${off?.subjectId ?? ''}`);
        }
      }

      if (totalMax > 0 && failedSubjects.length === 0) {
        topPerformers.push({
          studentId: stu.id,
          admissionNumber: enr.rollNumber || stu.admissionNumber,
          fullName: stu.fullName,
          courseCode: course?.courseCode ?? '',
          semesterName: sem?.semesterName ?? '',
          divisionName: div?.divisionName ?? '',
          totalObtained,
          totalMax,
          percentage: Number(((totalObtained / totalMax) * 100).toFixed(2)),
          subjectsEvaluated,
        });
      }

      if (failedSubjects.length > 0) {
        backlogs.push({
          studentId: stu.id,
          admissionNumber: enr.rollNumber || stu.admissionNumber,
          fullName: stu.fullName,
          courseCode: course?.courseCode ?? '',
          semesterName: sem?.semesterName ?? '',
          divisionName: div?.divisionName ?? '',
          failedSubjectsCount: failedSubjects.length,
          failedSubjects,
        });
        backlogCounts.set(
          failedSubjects.length,
          (backlogCounts.get(failedSubjects.length) ?? 0) + 1
        );
      }
    }

    topPerformers.sort((a, b) => b.percentage - a.percentage);
    backlogs.sort((a, b) => b.failedSubjectsCount - a.failedSubjectsCount);

    const backlogDistribution = Array.from(backlogCounts.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([countKey, count]) => ({
        label: countKey === 1 ? '1 subject' : `${countKey} subjects`,
        count,
      }));

    // Year-on-year trend
    const yearOnYear = rawYears.map((y) => {
      const yMarks = marks.filter((m) => {
        const cfg = configMap.get(m.assessmentConfigId);
        const off = cfg ? offeringMap.get(cfg.offeringId) : undefined;
        if (!off || off.academicYearId !== y.id) return false;
        if (filterCourseId && off.courseId !== filterCourseId) return false;
        return true;
      });
      const ym = computeResultMetrics(yMarks, passingMap, 'EXCLUDE_APPEARED', maxMap);
      return {
        yearLabel: y.yearLabel,
        enrolled: ym.totalStudents,
        appeared: ym.appeared,
        passed: ym.passed,
        passPct: ym.passPct,
        average: ym.average,
        avgScorePct: ym.average,
      };
    });

    return {
      metrics,
      bySubject,
      byExam,
      bySemester,
      byDivision,
      byCourse,
      topPerformers: topPerformers.slice(0, 15),
      backlogs,
      backlogDistribution,
      iaVsEndSem: [],
      yearOnYear,
    };
  },

  async getStudentReport(studentId) {
    const client = getSupabaseClient();
    const remoteStudentId = toRemoteId(studentId) ?? String(studentId);
    const { data: stRow } = await client
      .from('students')
      .select('*')
      .eq('id', remoteStudentId)
      .maybeSingle();
    if (!stRow) {
      throw new Error('Student record not found.');
    }
    return {
      student: mapStudent(stRow as Record<string, unknown>),
      enrolments: [],
      marksHistory: [],
      trend: [],
      backlogs: [],
    } satisfies StudentReportBundle;
  },

  async getFacultyReports(academicYearId) {
    const [allocs, submissions] = await Promise.all([
      this.getAllocations(academicYearId, null),
      selectAll('marks_submissions'),
    ]);
    const byFaculty = new Map<number, FacultyAllocation[]>();
    for (const a of allocs) {
      if (!a.isActive) continue;
      const list = byFaculty.get(a.facultyUserId) ?? [];
      list.push(a);
      byFaculty.set(a.facultyUserId, list);
    }

    const mappedSubs = submissions.map(mapSubmission);
    return Array.from(byFaculty.entries()).map(([facultyUserId, list]) => {
      const offeringSet = new Set(list.map((a) => a.offeringId));
      const facSubs = mappedSubs.filter((s) => offeringSet.has(s.offeringId));
      const approved = facSubs.filter((s) => s.status === 'approved').length;
      const pending = facSubs.filter(
        (s) => s.status === 'submitted' || s.status === 'returned'
      ).length;
      const total = list.length;
      return {
        facultyUserId,
        facultyName: list[0].facultyName,
        employeeCode: list[0].employeeCode,
        department: '',
        assignedOfferingsCount: total,
        submissionsTotal: facSubs.length,
        submissionsApproved: approved,
        submissionsPending: pending,
        completionPct: total > 0 ? Math.round((approved / total) * 100) : 0,
        averagePassPct: null,
      };
    });
  },

  async getAuditLogs(filters) {
    const client = getSupabaseClient();
    let query = client
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (filters?.actionCode) {
      query = query.eq('action_code', filters.actionCode);
    }
    if (filters?.entityName) {
      query = query.eq('entity_name', filters.entityName);
    }
    if (filters?.courseId) {
      const remoteCourseId = toRemoteId(filters.courseId);
      if (remoteCourseId) {
        query = query.eq('course_id', remoteCourseId);
      }
    }
    if (filters?.actorUserId) {
      const actorUuid = resolveRemoteUserId(filters.actorUserId);
      if (actorUuid && !/^\d+$/.test(actorUuid)) {
        query = query.eq('actor_user_id', actorUuid);
      }
    }
    if (filters?.fromDate) {
      query = query.gte('created_at', `${filters.fromDate}T00:00:00Z`);
    }
    if (filters?.toDate) {
      query = query.lte('created_at', `${filters.toDate}T23:59:59.999Z`);
    }

    const { data, error } = await query;
    if (error) {
      throw mapPostgresError(error, 'Unable to load audit logs.');
    }
    if (!Array.isArray(data)) return [];

    let entries: AuditLogEntry[] = (data as Array<Record<string, unknown>>).map((row) => ({
      id: coerceNumericId(row.id as number | string),
      actorUserId: row.actor_user_id
        ? registerUuidMapping(String(row.actor_user_id))
        : 0,
      actorName: String(row.actor_name ?? 'System'),
      actorRole: String(row.actor_role ?? 'FACULTY') as RoleCode,
      actionCode: String(row.action_code ?? ''),
      entityName: String(row.entity_name ?? ''),
      entityRecordId: String(row.entity_record_id ?? ''),
      courseId:
        row.course_id !== null && row.course_id !== undefined
          ? coerceNumericId(row.course_id as number | string)
          : null,
      targetUserId: null,
      oldValueSnapshot:
        (row.old_value_snapshot as Record<string, unknown> | null) ?? null,
      newValueSnapshot:
        (row.new_value_snapshot as Record<string, unknown> | null) ?? null,
      actionTimestamp: String(row.created_at ?? new Date().toISOString()),
      source: String(row.source ?? 'API') as AuditLogEntry['source'],
      remarks: String(row.remarks ?? ''),
    }));

    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      entries = entries.filter(
        (e) =>
          e.actorName.toLowerCase().includes(q) ||
          e.actionCode.toLowerCase().includes(q) ||
          e.entityName.toLowerCase().includes(q) ||
          e.remarks.toLowerCase().includes(q)
      );
    }

    return entries;
  },

  async recordExportAudit(reportTitle, format, actor, courseId) {
    const action =
      format === 'PDF'
        ? 'EXPORT_PDF'
        : format === 'PRINT'
          ? 'EXPORT_PRINT'
          : 'EXPORT_EXCEL';
    await writeSupabaseAudit({
      actor,
      action,
      entity: 'reports',
      recordId: reportTitle,
      courseId: courseId ?? null,
      after: { format, reportTitle },
      remarks: `Exported ${reportTitle} as ${format}.`,
    });
  },
};
