import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  BookOpen,
  Calendar,
  Mail,
  Phone,
  UserCheck,
} from 'lucide-react';
import {
  Badge,
  Drawer,
  ErrorState,
  Skeleton,
  StatusChip,
} from '@/src/components/ui';
import { formatDate } from '@/src/lib/format';
import { api } from '@/src/services';
import { useAuthStore } from '@/src/store/authStore';
import type { AcademicYear } from '@/src/types';

export interface StudentDetailDrawerProps {
  studentId: number | null;
  onClose: () => void;
  academicYears: AcademicYear[];
}

const ENROLMENT_STATUS_MAP: Record<string, { label: string; status: string }> = {
  ACTIVE: { label: 'Current Active', status: 'active' },
  PROMOTED: { label: 'Promoted', status: 'info' },
  REPEATED: { label: 'Repeated', status: 'warning' },
  DROPPED: { label: 'Inactive', status: 'inactive' },
};

export const StudentDetailDrawer: React.FC<StudentDetailDrawerProps> = ({
  studentId,
  onClose,
  academicYears,
}) => {
  const currentUser = useAuthStore((s) => s.user);

  const yearMap = React.useMemo(
    () => new Map(academicYears.map((y) => [y.id, y.yearLabel])),
    [academicYears]
  );

  const {
    data: report,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['student-drawer-report', studentId, currentUser?.id],
    queryFn: () => api.getStudentReport(studentId!, currentUser),
    enabled: Boolean(studentId),
  });

  const marksSummary = React.useMemo(() => {
    const list = report?.marksHistory ?? [];
    const evaluated = list.filter(
      (m) => m.attendanceStatus === 'present' && m.marksObtained !== null
    );
    const passed = list.filter((m) => m.resultStatus === 'PASS').length;
    const failed = list.filter((m) => m.resultStatus === 'FAIL').length;
    const pcts = evaluated.map((m) => ((m.marksObtained ?? 0) / m.maxMarks) * 100);
    const avgPct =
      pcts.length > 0
        ? (pcts.reduce((a, b) => a + b, 0) / pcts.length).toFixed(1)
        : null;
    return {
      totalEntries: list.length,
      passed,
      failed,
      avgPct,
    };
  }, [report?.marksHistory]);

  return (
    <Drawer
      open={Boolean(studentId)}
      onClose={onClose}
      title={report?.student.fullName ?? 'Student Profile'}
      subtitle={
        report
          ? `Admission No: ${report.student.admissionNumber}`
          : 'Loading student details...'
      }
      width="lg"
    >
      {isLoading && (
        <div className="space-y-4">
          <Skeleton className="h-32 w-full rounded-[16px]" />
          <Skeleton className="h-44 w-full rounded-[16px]" />
          <Skeleton className="h-56 w-full rounded-[16px]" />
        </div>
      )}

      {isError && (
        <ErrorState
          title="Unable to load student profile"
          message={error instanceof Error ? error.message : 'Please try again.'}
          onRetry={() => refetch()}
        />
      )}

      {report && (
        <div className="space-y-6">
          {/* Personal Details */}
          <div className="p-4 rounded-[16px] border border-[#ECECEC] bg-[#FAFAFA] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-ink-900">
                <UserCheck className="h-4 w-4 text-primary-600" />
                <h3 className="text-[14px] font-bold">Personal Details</h3>
              </div>
              <StatusChip
                label={
                  report.student.status === 'ACTIVE'
                    ? 'Active'
                    : report.student.status === 'GRADUATED'
                    ? 'Graduated'
                    : 'Inactive'
                }
                status={report.student.status.toLowerCase()}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
              <div>
                <p className="text-[11px] font-bold uppercase text-ink-500">
                  Admission Number
                </p>
                <p className="font-bold text-ink-900 mt-0.5">
                  {report.student.admissionNumber}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-ink-500">
                  University Register No
                </p>
                <p className="font-bold text-ink-900 mt-0.5">
                  {report.student.universityRegisterNumber || '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-ink-500">
                  Date of Birth
                </p>
                <p className="text-ink-900 mt-0.5">
                  {report.student.dateOfBirth
                    ? formatDate(report.student.dateOfBirth)
                    : 'Not recorded'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-bold uppercase text-ink-500">
                  Gender & Admission Date
                </p>
                <p className="text-ink-900 mt-0.5">
                  {report.student.gender ?? '—'} ·{' '}
                  {formatDate(report.student.admissionDate)}
                </p>
              </div>
              <div className="flex items-center gap-2 text-ink-700">
                <Mail className="h-3.5 w-3.5 text-ink-400 shrink-0" />
                <span className="truncate">
                  {report.student.email ?? 'No email recorded'}
                </span>
              </div>
              <div className="flex items-center gap-2 text-ink-700">
                <Phone className="h-3.5 w-3.5 text-ink-400 shrink-0" />
                <span>{report.student.phone ?? 'No phone recorded'}</span>
              </div>
            </div>
          </div>

          {/* Enrolment History Timeline */}
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-ink-900">
              <Calendar className="h-4 w-4 text-primary-600" />
              <h3 className="text-[14px] font-bold">
                Enrolment History Timeline ({report.enrolments.length})
              </h3>
            </div>
            <div className="space-y-2.5 relative pl-4 before:content-[''] before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-[2px] before:bg-[#ECECEC]">
              {report.enrolments.map((item) => {
                const chip = ENROLMENT_STATUS_MAP[item.enrolment.enrolmentStatus] ?? {
                  label: item.enrolment.enrolmentStatus,
                  status: 'neutral',
                };
                return (
                  <div
                    key={item.enrolment.id}
                    className="relative p-3.5 rounded-[12px] border border-[#ECECEC] bg-white"
                  >
                    <span className="absolute -left-[13px] top-4 h-2.5 w-2.5 rounded-full bg-primary-500 ring-4 ring-white" />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-bold text-ink-900">
                          {yearMap.get(item.enrolment.academicYearId) ??
                            `Year #${item.enrolment.academicYearId}`}{' '}
                          · {item.courseCode} · {item.semesterName} ·{' '}
                          {item.divisionName}
                        </p>
                        <p className="text-[12px] text-ink-500 mt-0.5 tabular-nums">
                          Roll No: {item.enrolment.rollNumber} ·{' '}
                          {item.enrolment.admissionType === 'LATERAL'
                            ? 'Lateral Entry'
                            : 'Regular'}
                          {item.enrolment.promotedFromEnrolmentId
                            ? ` · Transitioned from enrolment #${item.enrolment.promotedFromEnrolmentId}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {item.enrolment.isRepeater && (
                          <StatusChip tone="warning" label="Repeater" />
                        )}
                        <StatusChip label={chip.label} status={chip.status} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Marks Summary */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-ink-900">
                <BarChart3 className="h-4 w-4 text-primary-600" />
                <h3 className="text-[14px] font-bold">Marks Summary</h3>
              </div>
              {marksSummary.avgPct !== null && (
                <Badge variant="primary">Avg: {marksSummary.avgPct}%</Badge>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-3 rounded-[12px] border border-[#ECECEC] bg-white">
                <p className="text-[11px] font-bold uppercase text-ink-500">
                  Evaluations
                </p>
                <p className="text-[18px] font-extrabold text-ink-900 tabular-nums mt-0.5">
                  {marksSummary.totalEntries}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-[#CBEAD7] bg-[#F2FBF5]">
                <p className="text-[11px] font-bold uppercase text-[#1D7340]">
                  Passed
                </p>
                <p className="text-[18px] font-extrabold text-[#1D7340] tabular-nums mt-0.5">
                  {marksSummary.passed}
                </p>
              </div>
              <div className="p-3 rounded-[12px] border border-[#F5C6C6] bg-[#FFF5F5]">
                <p className="text-[11px] font-bold uppercase text-[#AE2E2E]">
                  Failed
                </p>
                <p className="text-[18px] font-extrabold text-[#AE2E2E] tabular-nums mt-0.5">
                  {marksSummary.failed}
                </p>
              </div>
            </div>

            {report.marksHistory.length === 0 ? (
              <div className="p-4 rounded-[12px] border border-[#ECECEC] bg-[#FAFAFA] text-[13px] text-ink-500 flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-ink-400" />
                <span>
                  No marks entries recorded within your access scope yet.
                </span>
              </div>
            ) : (
              <div className="border border-[#ECECEC] rounded-[12px] overflow-hidden">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[#FAFAFA] border-b border-[#ECECEC]">
                    <tr>
                      <th className="px-3 py-2 text-[11px] font-bold uppercase text-ink-500">
                        Semester / Exam
                      </th>
                      <th className="px-3 py-2 text-[11px] font-bold uppercase text-ink-500">
                        Subject
                      </th>
                      <th className="px-3 py-2 text-[11px] font-bold uppercase text-ink-500 text-right">
                        Marks
                      </th>
                      <th className="px-3 py-2 text-[11px] font-bold uppercase text-ink-500 text-right">
                        Result
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0F0F2] text-[12px]">
                    {report.marksHistory.map((m, idx) => (
                      <tr key={`${m.examName}-${m.subjectCode}-${idx}`}>
                        <td className="px-3 py-2">
                          <p className="font-bold text-ink-900">
                            {m.semesterName}
                          </p>
                          <p className="text-ink-500">{m.examName}</p>
                        </td>
                        <td className="px-3 py-2">
                          <p className="font-bold text-ink-900">
                            {m.subjectCode}
                          </p>
                          <p className="text-ink-500 truncate max-w-[160px]">
                            {m.subjectName}
                          </p>
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-ink-900">
                          {m.attendanceStatus === 'present'
                            ? m.marksObtained !== null
                              ? `${m.marksObtained} / ${m.maxMarks}`
                              : 'Pending'
                            : m.attendanceStatus.toUpperCase()}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <StatusChip
                            label={m.resultStatus}
                            status={m.resultStatus.toLowerCase()}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
};
