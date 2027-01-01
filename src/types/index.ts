export type RoleCode =
  | 'SUPER_ADMIN'
  | 'COLLEGE_ADMIN'
  | 'ACADEMIC_COORDINATOR'
  | 'SUBJECT_INCHARGE'
  | 'FACULTY';

export type PermissionCode =
  | 'COLLEGE_VIEW'
  | 'COLLEGE_EDIT'
  | 'MASTERS_VIEW'
  | 'MASTERS_CREATE'
  | 'MASTERS_EDIT'
  | 'MASTERS_DELETE'
  | 'USERS_VIEW'
  | 'USERS_CREATE'
  | 'USERS_EDIT'
  | 'USERS_DELETE'
  | 'ACADEMIC_YEAR_VIEW'
  | 'ACADEMIC_YEAR_CREATE'
  | 'ACADEMIC_YEAR_EDIT'
  | 'ALLOCATION_VIEW'
  | 'ALLOCATION_CREATE'
  | 'ALLOCATION_EDIT'
  | 'ALLOCATION_DELETE'
  | 'STUDENT_VIEW'
  | 'STUDENT_CREATE'
  | 'STUDENT_EDIT'
  | 'STUDENT_IMPORT'
  | 'STUDENT_PROMOTE'
  | 'EXAM_VIEW'
  | 'EXAM_CREATE'
  | 'EXAM_EDIT'
  | 'MARKS_VIEW'
  | 'MARKS_EDIT'
  | 'MARKS_IMPORT'
  | 'MARKS_IMPORT_APPROVE'
  | 'MARKS_SUBMIT'
  | 'MARKS_APPROVE'
  | 'MARKS_REOPEN'
  | 'RESULTS_VIEW'
  | 'REPORTS_VIEW'
  | 'REPORT_EXPORT'
  | 'AUDIT_VIEW'
  | 'LOGIN_AUDIT_VIEW'
  | 'LOGIN_AUDIT_EXPORT'
  | 'COMMS_VIEW'
  | 'COMMS_TEST'
  | 'COMMS_RETRY'
  | 'SECURITY_SETTINGS_EDIT'
  | 'CREDENTIALS_RESEND'
  | 'COLLEGE_PERFORMANCE_VIEW';

export type ScopeType =
  | 'course'
  | 'year'
  | 'semester'
  | 'division'
  | 'subject'
  | 'offering';

export interface UserDataScope {
  id: number;
  userId: number;
  scopeType: ScopeType;
  scopeRecordId: number;
  scopeLabel: string;
  accessLevel: 'READ' | 'WRITE';
  validFrom: string;
  validTo: string | null;
  isActive: boolean;
}

export type AccountStatus = 'invited' | 'active' | 'inactive' | 'locked';

export interface AuthUser {
  id: number;
  authId?: string;
  collegeId: number | null;
  username: string;
  email: string;
  phone?: string;
  fullName: string;
  designation: string;
  department: string;
  employeeCode: string;
  avatarUrl?: string;
  hasAvatar?: boolean;
  hasBanner?: boolean;
  avatarUpdatedAt?: string | null;
  bannerUpdatedAt?: string | null;
  bannerPosition?: string;
  accountStatus: AccountStatus;
  mustChangePassword?: boolean;
  createdVia?: 'SELF_SIGNUP' | 'ADMIN' | 'SEED';
  activatedAt?: string | null;
  activationExpiresAt?: string | null;
  failedLoginCount?: number;
  lockedUntil?: string | null;
  passwordChangedAt?: string | null;
  roles: RoleCode[];
  effectiveRoles?: RoleCode[];
  inchargeOfferingIds?: number[];
  facultyOfferingIds?: number[];
  permissions: PermissionCode[];
  scopes: UserDataScope[];
  lastLoginAt: string | null;
}

export interface FacultyProfile {
  id: number;
  userId: number;
  qualification: string;
  specialization: string;
  joinedDate: string;
}

export type NotificationType =
  | 'marks_submitted'
  | 'marks_approved'
  | 'marks_returned'
  | 'marks_reopened'
  | 'import_completed'
  | 'invite_sent'
  | 'user_created'
  | 'delivery_failed'
  | 'activation_expired'
  | 'account_locked'
  | 'repeated_failed_logins'
  | 'password_reset_completed'
  | 'system';

export type NotificationSeverity = 'success' | 'info' | 'warning' | 'error';

export interface NotificationItem {
  id: number;
  userId: number;
  type: NotificationType;
  severity: NotificationSeverity;
  title: string;
  description: string;
  actorName: string;
  actorRole: RoleCode | 'SYSTEM';
  entity: {
    type: string;
    id: number | string;
  };
  route: string;
  actionable: boolean;
  actionStatus: string;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationPreferences {
  userId: number;
  marksSubmitted: boolean;
  marksReviewed: boolean;
  importsCompleted: boolean;
  userInvites: boolean;
}

export interface College {
  id: number;
  collegeCode: string;
  name: string;
  address: string;
  city: string;
  state: string;
  postalCode: string;
  email: string;
  phone: string;
  affiliationName: string;
  isActive: boolean;
}

export interface ProgrammeLevel {
  id: number;
  levelCode: 'UG' | 'PG';
  levelName: string;
  isActive: boolean;
}

export interface Course {
  id: number;
  collegeId: number;
  programmeLevelId: number;
  courseCode: string;
  courseName: string;
  durationSemesters: number;
  isActive: boolean;
}

export type AcademicYearStatus = 'CURRENT' | 'ARCHIVED';

export interface AcademicYear {
  id: number;
  collegeId: number;
  yearLabel: string;
  startDate: string;
  endDate: string;
  status: AcademicYearStatus;
  isCurrent: boolean;
}

export interface Semester {
  id: number;
  courseId: number;
  semesterNumber: number;
  semesterName: string;
  isActive: boolean;
}

export interface Division {
  id: number;
  courseId: number;
  semesterId: number;
  divisionCode: string;
  divisionName: string;
  isActive: boolean;
}

export type SubjectCategory = 'core' | 'elective' | 'special';

export interface Subject {
  id: number;
  courseId: number;
  subjectCode: string;
  subjectName: string;
  subjectCategory: SubjectCategory;
  isSpecialSubject: boolean;
  credits: number;
  isActive: boolean;
}

export interface AcademicOffering {
  id: number;
  academicYearId: number;
  courseId: number;
  semesterId: number;
  divisionId: number;
  subjectId: number;
  sectionLabel: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface FacultyAllocation {
  id: number;
  facultyUserId: number;
  facultyName: string;
  employeeCode: string;
  offeringId: number;
  isFaculty: boolean;
  isSubjectIncharge: boolean;
  validFrom: string;
  validTo: string | null;
  isPrimary: boolean;
  isActive: boolean;
}

export interface Student {
  id: number;
  collegeId: number;
  admissionNumber: string;
  universityRegisterNumber: string;
  fullName: string;
  dateOfBirth: string | null;
  gender: 'Male' | 'Female' | 'Other' | null;
  email: string | null;
  phone: string | null;
  admissionDate: string;
  status: 'ACTIVE' | 'INACTIVE' | 'GRADUATED';
}

export interface StudentEnrolment {
  id: number;
  studentId: number;
  academicYearId: number;
  courseId: number;
  semesterId: number;
  divisionId: number;
  rollNumber: string;
  enrolmentStatus: 'ACTIVE' | 'PROMOTED' | 'REPEATED' | 'DROPPED';
  admissionType: 'REGULAR' | 'LATERAL';
  promotedFromEnrolmentId: number | null;
  isRepeater?: boolean;
}

export interface ExamType {
  id: number;
  collegeId: number;
  examTypeCode: string;
  examTypeName: string;
  category: 'INTERNAL' | 'END_SEMESTER' | 'MAKEUP';
  defaultSequence: number;
  isActive: boolean;
}

export type SemesterTerm = 'ODD' | 'EVEN';

export interface ExamInstance {
  id: number;
  academicYearId: number;
  courseId: number;
  semesterTerm: SemesterTerm;
  examTypeId: number;
  examName: string;
  examSequence: number;
  startDate: string;
  endDate: string;
  status: 'SCHEDULED' | 'OPEN' | 'COMPLETED';
}

export type AbsentHandling = 'MARK_ABSENT' | 'EXCLUDE_APPEARED';

export interface AssessmentConfig {
  id: number;
  offeringId: number;
  examId: number;
  maxMarks: number;
  passingMarks: number;
  weightage: number;
  allowDecimal: boolean;
  absentHandling: AbsentHandling;
  isActive: boolean;
}

export type AttendanceStatus =
  | 'present'
  | 'absent'
  | 'withheld'
  | 'exempt'
  | 'not_applicable';

export type ResultStatus = 'PASS' | 'FAIL' | 'ABSENT' | 'WITHHELD' | 'EXEMPT' | 'PENDING';

export interface MarksEntry {
  id: number;
  enrolmentId: number;
  assessmentConfigId: number;
  marksObtained: number | null;
  attendanceStatus: AttendanceStatus;
  resultStatus: ResultStatus;
  enteredBy: number;
  updatedBy: number;
  submissionId: number | null;
  versionNo: number;
}

export type SubmissionStatus = 'draft' | 'submitted' | 'approved' | 'returned' | 'reopened';

export interface MarksSubmission {
  id: number;
  offeringId: number;
  examId: number;
  submittedBy: number;
  submittedByName: string;
  submittedAt: string | null;
  status: SubmissionStatus;
  reviewedBy: number | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewerComments: string | null;
  approvedAt: string | null;
  reopenReason: string | null;
  totalStudents: number;
  enteredCount: number;
  exceptionsCount: number;
}

export interface AuditLogEntry {
  id: number;
  actorUserId: number;
  actorName: string;
  actorRole: RoleCode;
  actionCode: string;
  entityName: string;
  entityRecordId: string;
  courseId?: number | null;
  targetUserId?: number | null;
  oldValueSnapshot: Record<string, unknown> | null;
  newValueSnapshot: Record<string, unknown> | null;
  actionTimestamp: string;
  source: 'WEB_UI' | 'IMPORT' | 'API' | 'SUPER_ADMIN_OVERRIDE';
  remarks: string;
}

export interface NotificationLogEntry {
  id: number;
  collegeId?: number | null;
  userId: number | null;
  userName?: string | null;
  recipientEmail: string;
  channel: 'EMAIL' | 'SMS' | 'IN_APP';
  templateCode?: string | null;
  notificationType:
    | 'ONBOARDING_INVITE'
    | 'ONBOARDING'
    | 'PASSWORD_RESET'
    | 'PASSWORD_RESET_COMPLETED'
    | 'SUBMISSION_ALERT'
    | 'LOGIN_OTP'
    | 'ACCOUNT_LOCKED'
    | 'ACCOUNT_ACTIVATED'
    | 'PASSWORD_CHANGED'
    | 'TEST_MESSAGE'
    | 'ACTIVATION_OTP';
  subject: string;
  deliveryStatus: 'SENT' | 'QUEUED' | 'RETRYING' | 'FAILED';
  attempts: number;
  sentAt: string;
  failureReason: string | null;
}

export type LoginEventType =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILURE'
  | 'LOGOUT'
  | 'ACCOUNT_LOCKED'
  | 'ACCOUNT_UNLOCKED'
  | 'OTP_SENT'
  | 'OTP_VERIFIED'
  | 'OTP_FAILED'
  | 'PASSWORD_RESET_REQUESTED'
  | 'PASSWORD_RESET_COMPLETED'
  | 'PASSWORD_CHANGED'
  | 'ACTIVATION_COMPLETED'
  | 'ACTIVATION_FAILED';

export type LoginEventMethod =
  | 'PASSWORD'
  | 'ACTIVATION_CODE'
  | 'OTP_EMAIL'
  | 'OTP_SMS'
  | 'SYSTEM';

export type LoginFailureReason =
  | 'UNKNOWN_USER'
  | 'WRONG_PASSWORD'
  | 'ACCOUNT_INACTIVE'
  | 'ACCOUNT_LOCKED'
  | 'ACTIVATION_REQUIRED'
  | 'OTP_EXPIRED'
  | 'OTP_INVALID'
  | 'CODE_EXPIRED'
  | 'CODE_INVALID'
  | 'TOO_MANY_ATTEMPTS';

export interface LoginEvent {
  id: number;
  collegeId: number | null;
  userId: number | null;
  userName?: string | null;
  userRole?: RoleCode | null;
  identifierAttempted: string;
  eventType: LoginEventType;
  method: LoginEventMethod;
  failureReason: LoginFailureReason | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceLabel: string | null;
  createdAt: string;
}

export interface CommunicationStatusResponse {
  email: {
    configured: boolean;
    provider: string;
    senderMasked: string | null;
    lastSuccessAt: string | null;
  };
  sms: {
    configured: boolean;
    provider: string;
    senderIdMasked: string | null;
    lastSuccessAt: string | null;
    dltNote: string;
  };
  security: {
    requireLoginOtp: boolean;
  };
}

export interface ImportBatch {
  id: number;
  fileName: string;
  academicYearId: number;
  courseId: number;
  semesterId: number;
  divisionId: number;
  totalRows: number;
  validRows: number;
  rejectedRows: number;
  importedBy: number;
  importedByName: string;
  importedAt: string;
}

export interface FilterState {
  academicYearId: number | null;
  programmeLevelId: number | null;
  courseId: number | null;
  semesterId: number | null;
  semesterTerm?: SemesterTerm | null;
  divisionId: number | null;
  subjectId: number | null;
  examTypeId: number | null;
  searchQuery: string;
}

export interface ResultMetrics {
  totalStudents: number;
  appeared: number;
  passed: number;
  failed: number;
  absent: number;
  withheld: number;
  exempt: number;
  notEntered: number;
  passPct: number | null;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  avgScorePct: number | null;
}
