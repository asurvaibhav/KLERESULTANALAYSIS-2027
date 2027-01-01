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
  LoginEvent,
  MarksEntry,
  MarksSubmission,
  NotificationItem,
  NotificationLogEntry,
  ProgrammeLevel,
  ResultMetrics,
  RoleCode,
  Semester,
  SemesterTerm,
  Student,
  StudentEnrolment,
  Subject,
  UserDataScope,
} from '@/src/types';

export interface ChannelDeliveryOutcome {
  channel: 'EMAIL' | 'SMS';
  status: 'SENT' | 'FAILED' | 'QUEUED';
  attempts: number;
  destinationMasked: string;
  error: string | null;
  logId: number;
  retrySource?: 'express' | 'outbox';
}

export interface LoginPayload {
  identifier: string;
  password: string;
}

export interface LoginResponse {
  user: AuthUser;
  accessToken: string;
}

export interface StudentWithEnrolment {
  student: Student;
  enrolment: StudentEnrolment;
  courseName: string;
  courseCode: string;
  semesterName: string;
  divisionName: string;
}

export interface StudentImportValidationRow {
  rowNumber: number;
  admissionNumber: string;
  universityRegisterNumber: string;
  fullName: string;
  courseCode: string;
  semesterNumber: number;
  divisionCode: string;
  rollNumber: string;
  gender: Student['gender'];
  email: string;
  phone: string;
  valid: boolean;
  errors: Array<{ field: string; value: string; message: string }>;
}

export interface StudentImportValidationResult {
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  rows: StudentImportValidationRow[];
}

export interface MarksRowView {
  enrolmentId: number;
  studentId: number;
  rollNumber: string;
  admissionNumber: string;
  fullName: string;
  marksObtained: number | null;
  attendanceStatus: MarksEntry['attendanceStatus'];
  resultStatus: MarksEntry['resultStatus'];
  versionNo: number;
}

export interface MarksGridData {
  offering: AcademicOffering;
  exam: ExamInstance;
  config: AssessmentConfig;
  submission: MarksSubmission | null;
  rows: MarksRowView[];
}

export interface SubmissionDetailView {
  submission: MarksSubmission;
  offeringLabel: string;
  courseCode: string;
  semesterName: string;
  divisionName: string;
  subjectCode: string;
  subjectName: string;
  examName: string;
  maxMarks: number;
  passingMarks: number;
  metrics: ResultMetrics;
  rows: MarksRowView[];
}

export interface ResultBreakdownRow {
  id: number | string;
  label: string;
  sublabel?: string;
  metrics: ResultMetrics;
}

export interface TopPerformerRow {
  studentId: number;
  admissionNumber: string;
  fullName: string;
  courseCode: string;
  semesterName: string;
  divisionName: string;
  totalObtained: number;
  totalMax: number;
  percentage: number;
  subjectsEvaluated: number;
}

export interface BacklogStudentRow {
  studentId: number;
  admissionNumber: string;
  fullName: string;
  courseCode: string;
  semesterName: string;
  divisionName: string;
  failedSubjectsCount: number;
  failedSubjects: string[];
}

export interface CourseAtAGlanceRow {
  courseId: number;
  courseCode: string;
  courseName: string;
  students: number;
  appeared: number;
  passPct: number | null;
  marksEntryCompletionPct: number | null;
}

export interface DashboardBundle {
  metrics: ResultMetrics;
  subjectBreakdown: ResultBreakdownRow[];
  examBreakdown: ResultBreakdownRow[];
  divisionBreakdown: ResultBreakdownRow[];
  semesterTrend: Array<{ label: string; passPct: number; average: number }>;
  topPerformers: TopPerformerRow[];
  backlogDistribution: Array<{ label: string; count: number }>;
  pendingWorkload: Array<{
    id: number;
    title: string;
    subtitle: string;
    status: string;
    link: string;
    actorUserId?: number | null;
    actorName?: string;
  }>;
  recentActivity: AuditLogEntry[];
  adminAccounts?: AuthUser[];
  recentLoginEvents?: LoginEvent[];
  yoyTrend: Array<{
    yearLabel: string;
    enrolled: number;
    appeared: number;
    passed: number;
    passPct: number | null;
    average: number | null;
    avgScorePct: number | null;
  }>;
  coursesAtAGlance?: CourseAtAGlanceRow[];
  collegePerformance?: {
    totalStudents: number;
    examsCompleted: number;
    overallPassPct: number | null;
    overallAverage: number | null;
    marksEntryCompletionPct: number | null;
    courseComparison: ResultBreakdownRow[];
    yoyTrend: Array<{
      yearLabel: string;
      enrolled: number;
      appeared: number;
      passed: number;
      passPct: number | null;
      average: number | null;
      avgScorePct: number | null;
    }>;
    semesterAverages: Array<{
      label: string;
      average: number | null;
      passPct: number | null;
    }>;
    topSubjects: ResultBreakdownRow[];
    bottomSubjects: ResultBreakdownRow[];
    facultyCompletion: FacultyReportRow[];
  };
}

export interface StudentReportBundle {
  student: Student;
  enrolments: StudentWithEnrolment[];
  marksHistory: Array<{
    academicYearLabel: string;
    semesterName: string;
    examName: string;
    subjectCode: string;
    subjectName: string;
    maxMarks: number;
    passingMarks: number;
    marksObtained: number | null;
    attendanceStatus: MarksEntry['attendanceStatus'];
    resultStatus: MarksEntry['resultStatus'];
  }>;
  trend: Array<{ label: string; percentage: number }>;
  backlogs: Array<{ subjectCode: string; subjectName: string; examName: string; marksObtained: number | null }>;
}

export interface FacultyReportRow {
  facultyUserId: number;
  facultyName: string;
  employeeCode: string;
  department: string;
  assignedOfferingsCount: number;
  submissionsTotal: number;
  submissionsApproved: number;
  submissionsPending: number;
  completionPct: number;
  averagePassPct: number | null;
}

export interface ResultFiltersParam {
  academicYearId: number | null;
  programmeLevelId?: number | null;
  courseId?: number | null;
  semesterId?: number | null;
  semesterTerm?: SemesterTerm | null;
  divisionId?: number | null;
  subjectId?: number | null;
  examTypeId?: number | null;
  searchQuery?: string;
}

export interface MastersBundle {
  colleges: College[];
  programmeLevels: ProgrammeLevel[];
  courses: Course[];
  semesters: Semester[];
  divisions: Division[];
  subjects: Subject[];
  examTypes: ExamType[];
}

export type MasterEntityType =
  | 'programmeLevel'
  | 'course'
  | 'semester'
  | 'division'
  | 'subject'
  | 'examType';

export interface MasterUsageInfo {
  inUse: boolean;
  usageCount: number;
  reason: string;
}

export interface CollegeResultService {
  // Auth
  login(payload: LoginPayload): Promise<LoginResponse>;
  forgotPassword(email: string): Promise<{ message: string }>;
  activateAccount(token: string, newPassword: string): Promise<{ message: string }>;
  changePassword(currentPassword: string, newPassword: string): Promise<{ message: string }>;
  getNotifications(userId: number): Promise<NotificationItem[]>;

  // Reference / Masters
  getMasters(currentUser?: AuthUser | null): Promise<MastersBundle>;
  getMasterUsage(entityType: MasterEntityType, id: number): Promise<MasterUsageInfo>;
  toggleMasterStatus(entityType: MasterEntityType, id: number, actor?: AuthUser | null): Promise<void>;
  saveCollege(college: Partial<College> & { id?: number }, actor?: AuthUser | null): Promise<College>;
  saveProgrammeLevel(level: Partial<ProgrammeLevel> & { id?: number }, actor?: AuthUser | null): Promise<ProgrammeLevel>;
  saveCourse(course: Partial<Course> & { id?: number }, actor?: AuthUser | null): Promise<Course>;
  saveSemester(semester: Partial<Semester> & { id?: number }, actor?: AuthUser | null): Promise<Semester>;
  saveDivision(division: Partial<Division> & { id?: number }, actor?: AuthUser | null): Promise<Division>;
  saveSubject(subject: Partial<Subject> & { id?: number }, actor?: AuthUser | null): Promise<Subject>;
  saveExamType(examType: Partial<ExamType> & { id?: number }, actor?: AuthUser | null): Promise<ExamType>;

  // Users & Scopes
  getUsers(currentUser?: AuthUser | null): Promise<AuthUser[]>;
  saveUser(payload: {
    id?: number;
    fullName: string;
    email: string;
    phone?: string;
    username: string;
    designation: string;
    department: string;
    employeeCode: string;
    roles: RoleCode[];
    scopes: Omit<UserDataScope, 'id' | 'userId'>[];
    sendEmail?: boolean;
    actor?: AuthUser | null;
  }): Promise<{
    user: AuthUser;
    onboardingEmailSent: boolean;
    emailQueued?: boolean;
    deliveries?: ChannelDeliveryOutcome[];
    canRevealOnce?: boolean;
    expressInvitePassword?: string;
  }>;
  revealUserCredentials(
    userId: number,
    actor?: AuthUser | null
  ): Promise<{ temporaryPassword: string; username?: string }>;
  toggleUserStatus(userId: number, status: AuthUser['accountStatus'], actor?: AuthUser | null): Promise<AuthUser>;
  resetUserLock(userId: number, actor?: AuthUser | null): Promise<AuthUser>;
  unlockUser(userId: number, actor?: AuthUser | null): Promise<AuthUser>;
  resendCredentials(
    userId: number,
    options?: { sendEmail?: boolean },
    actor?: AuthUser | null
  ): Promise<{
    message: string;
    deliveries: ChannelDeliveryOutcome[];
    canRevealOnce: boolean;
  }>;
  resendInvite(userId: number): Promise<{
    message: string;
    deliveries?: ChannelDeliveryOutcome[];
    canRevealOnce?: boolean;
  }>;
  getNotificationLogs(currentUser?: AuthUser | null): Promise<NotificationLogEntry[]>;

  // Academic Years & Offerings
  getAcademicYears(): Promise<AcademicYear[]>;
  createCurrentAcademicYear(
    payload: {
      yearLabel: string;
      startDate: string;
      endDate: string;
    },
    actor?: AuthUser | null
  ): Promise<AcademicYear>;
  getOfferings(academicYearId: number, currentUser: AuthUser | null): Promise<AcademicOffering[]>;
  createOffering(payload: Omit<AcademicOffering, 'id'>, actor?: AuthUser | null): Promise<AcademicOffering>;
  bulkCreateCoreOfferings(
    payload: {
      academicYearId: number;
      courseId: number;
      semesterId: number;
      divisionId: number;
    },
    actor?: AuthUser | null
  ): Promise<{ addedCount: number; skippedCount: number; created: AcademicOffering[] }>;
  toggleOfferingStatus(id: number, actor?: AuthUser | null): Promise<AcademicOffering>;
  removeOffering(id: number, actor?: AuthUser | null): Promise<void>;

  // Allocations
  getAllocations(academicYearId: number, currentUser?: AuthUser | null): Promise<FacultyAllocation[]>;
  saveAllocation(
    payload: Omit<FacultyAllocation, 'id' | 'facultyName' | 'employeeCode'> & { id?: number },
    actor?: AuthUser | null
  ): Promise<FacultyAllocation>;
  toggleAllocationStatus(id: number, actor?: AuthUser | null): Promise<FacultyAllocation>;
  endAllocation(id: number, actor?: AuthUser | null): Promise<FacultyAllocation>;

  // Students
  getStudents(
    filters: {
      academicYearId: number;
      courseId?: number | null;
      semesterId?: number | null;
      divisionId?: number | null;
      searchQuery?: string;
    },
    currentUser?: AuthUser | null
  ): Promise<StudentWithEnrolment[]>;
  saveStudent(
    payload: {
      studentId?: number;
      admissionNumber: string;
      universityRegisterNumber: string;
      fullName: string;
      dateOfBirth?: string | null;
      gender: Student['gender'];
      email: string;
      phone: string;
      academicYearId: number;
      courseId: number;
      semesterId: number;
      divisionId: number;
      rollNumber: string;
      admissionType?: StudentEnrolment['admissionType'];
    },
    actor?: AuthUser | null
  ): Promise<StudentWithEnrolment>;
  toggleStudentStatus(studentId: number, actor?: AuthUser | null): Promise<Student>;
  validateStudentImport(
    rows: Array<Record<string, string>>,
    target?: {
      academicYearId: number;
      courseId: number;
      semesterId: number;
      divisionId: number;
    },
    actor?: AuthUser | null
  ): Promise<StudentImportValidationResult>;
  confirmStudentImport(
    rows: StudentImportValidationRow[],
    academicYearId: number,
    target?: {
      courseId: number;
      semesterId: number;
      divisionId: number;
      fileName?: string;
    },
    actor?: AuthUser | null
  ): Promise<{ importedCount: number; rejectedCount: number; batch: ImportBatch }>;
  getImportBatches(currentUser?: AuthUser | null): Promise<ImportBatch[]>;
  promoteStudents(
    payload: {
      enrolmentIds: number[];
      items?: Array<{ enrolmentId: number; action: 'PROMOTE' | 'REPEAT' }>;
      targetAcademicYearId: number;
      targetSemesterId: number;
      targetDivisionId: number;
      repeaterDivisionId?: number;
    },
    actor?: AuthUser | null
  ): Promise<{ promotedCount: number; repeatedCount: number }>;

  // Exams & Assessment Configs
  getExams(academicYearId: number, currentUser?: AuthUser | null): Promise<ExamInstance[]>;
  saveExam(payload: Omit<ExamInstance, 'id'> & { id?: number }, actor?: AuthUser | null): Promise<ExamInstance>;
  updateExamStatus(examId: number, status: ExamInstance['status'], actor?: AuthUser | null): Promise<ExamInstance>;
  getExamMarksLockStatus(examId: number, currentUser?: AuthUser | null): Promise<{
    locked: boolean;
    marksCount: number;
    submissionsCount: number;
    reason: string;
  }>;
  getAssessmentConfigs(academicYearId: number, currentUser?: AuthUser | null): Promise<AssessmentConfig[]>;
  saveAssessmentConfig(
    payload: Omit<AssessmentConfig, 'id'> & { id?: number },
    actor?: AuthUser | null
  ): Promise<AssessmentConfig>;
  saveAssessmentConfigsBatch(
    examId: number,
    configs: Array<Omit<AssessmentConfig, 'id'> & { id?: number }>,
    actor?: AuthUser | null
  ): Promise<AssessmentConfig[]>;

  // Marks Entry & Review Queue
  getMarksGrid(offeringId: number, examId: number, currentUser: AuthUser | null): Promise<MarksGridData>;
  saveMarksDraft(
    offeringId: number,
    examId: number,
    rows: Array<{
      enrolmentId: number;
      marksObtained: number | null;
      attendanceStatus: MarksEntry['attendanceStatus'];
    }>,
    actor: AuthUser
  ): Promise<MarksGridData>;
  submitMarksBatch(
    offeringId: number,
    examId: number,
    actor: AuthUser
  ): Promise<MarksSubmission>;
  getSubmissions(academicYearId: number, currentUser: AuthUser | null): Promise<SubmissionDetailView[]>;
  reviewSubmission(payload: {
    submissionId: number;
    action: 'approve' | 'return' | 'reopen';
    commentOrReason: string;
    actor: AuthUser;
  }): Promise<MarksSubmission>;

  // Dashboard, Results, Reports & Audit
  getDashboardBundle(filters: ResultFiltersParam, currentUser: AuthUser | null): Promise<DashboardBundle>;
  getResultsAnalytics(
    filters: ResultFiltersParam,
    currentUser: AuthUser | null
  ): Promise<{
    metrics: ResultMetrics;
    bySubject: ResultBreakdownRow[];
    byExam: ResultBreakdownRow[];
    bySemester: ResultBreakdownRow[];
    byDivision: ResultBreakdownRow[];
    byCourse: ResultBreakdownRow[];
    topPerformers: TopPerformerRow[];
    backlogs: BacklogStudentRow[];
    backlogDistribution: Array<{ label: string; count: number }>;
    iaVsEndSem: Array<{
      subjectCode: string;
      subjectName: string;
      iaAvgPct: number | null;
      endSemAvgPct: number | null;
    }>;
    yearOnYear: Array<{
      yearLabel: string;
      enrolled: number;
      appeared: number;
      passed: number;
      passPct: number | null;
      average: number | null;
      avgScorePct: number | null;
    }>;
  }>;
  getStudentReport(studentId: number, currentUser: AuthUser | null): Promise<StudentReportBundle>;
  getFacultyReports(academicYearId: number, currentUser: AuthUser | null): Promise<FacultyReportRow[]>;
  getAuditLogs(
    filters?: {
      search?: string;
      actorUserId?: number | null;
      courseId?: number | null;
      actionCode?: string;
      entityName?: string;
      fromDate?: string;
      toDate?: string;
    },
    currentUser?: AuthUser | null
  ): Promise<AuditLogEntry[]>;
  recordExportAudit(
    reportTitle: string,
    format: 'PDF' | 'EXCEL' | 'PRINT',
    actor: AuthUser,
    courseId?: number | null
  ): Promise<void>;
}
