import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  RotateCcw,
  Search,
  User,
  XCircle,
} from 'lucide-react';
import {
  Button,
  ConfirmDialog,
  Drawer,
  Input,
  Modal,
  StatusChip,
  UserAvatar,
} from '@/src/components/ui';
import { formatDate, formatDateTime } from '@/src/lib/format';
import { hasPermission } from '@/src/lib/permissions';
import { api } from '@/src/services';
import type { SubmissionDetailView } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';

export interface SubmissionReviewDrawerProps {
  open: boolean;
  onClose: () => void;
  submissionDetail: SubmissionDetailView | null;
  isReadOnlyYear?: boolean;
}

export const SubmissionReviewDrawer: React.FC<SubmissionReviewDrawerProps> = ({
  open,
  onClose,
  submissionDetail,
  isReadOnlyYear = false,
}) => {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);

  const [studentSearch, setStudentSearch] = useState('');

  // Modals for Actions
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [returnModalOpen, setReturnModalOpen] = useState(false);
  const [returnComment, setReturnComment] = useState('');
  const [returnCommentError, setReturnCommentError] = useState<string | null>(
    null
  );

  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [reopenReasonError, setReopenReasonError] = useState<string | null>(
    null
  );

  const sub = submissionDetail?.submission;
  const metrics = submissionDetail?.metrics;

  // Review Action Mutation
  const reviewMutation = useMutation({
    mutationFn: async ({
      action,
      commentOrReason,
    }: {
      action: 'approve' | 'return' | 'reopen';
      commentOrReason: string;
    }) => {
      if (!sub || !user) throw new Error('Missing submission or user');
      return api.reviewSubmission({
        submissionId: sub.id,
        action,
        commentOrReason,
        actor: user,
      });
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['submissions'] });
      queryClient.invalidateQueries({ queryKey: ['marks-grid'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['results-analytics'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });

      const actionText =
        variables.action === 'approve'
          ? 'approved'
          : variables.action === 'return'
          ? 'returned for revision'
          : 'reopened';

      addToast({
        title: `Batch ${actionText}`,
        description: `Marks batch for ${submissionDetail?.subjectName ?? 'offering'} has been ${actionText}.`,
        variant: variables.action === 'approve' ? 'success' : 'info',
      });

      setApproveConfirmOpen(false);
      setReturnModalOpen(false);
      setReopenModalOpen(false);
      setReturnComment('');
      setReopenReason('');
      onClose();
    },
    onError: (err: unknown) => {
      addToast({
        title: 'Action failed',
        description:
          err instanceof Error ? err.message : 'Could not update submission.',
        variant: 'error',
      });
    },
  });

  if (!submissionDetail || !sub) {
    return null;
  }

  // Calculate high absence rate
  const totalStudents = metrics?.totalStudents ?? sub.totalStudents;
  const absentCount = metrics?.absent ?? 0;
  const absenceRate =
    totalStudents > 0 ? (absentCount / totalStudents) * 100 : 0;
  const hasHighAbsenceWarning = totalStudents >= 5 && absenceRate > 25;

  // Exceptions list (absent, withheld, exempt)
  const exceptionRows =
    submissionDetail.rows.filter((r) => r.attendanceStatus !== 'present') ?? [];

  // Filtered rows for drawer table search
  const filteredRows = submissionDetail.rows.filter((r) => {
    if (!studentSearch.trim()) return true;
    const q = studentSearch.toLowerCase().trim();
    return (
      r.rollNumber.toLowerCase().includes(q) ||
      r.admissionNumber.toLowerCase().includes(q) ||
      r.fullName.toLowerCase().includes(q)
    );
  });

  const handleReturnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnComment.trim()) {
      setReturnCommentError('Please enter a feedback comment for the faculty.');
      return;
    }
    setReturnCommentError(null);
    reviewMutation.mutate({
      action: 'return',
      commentOrReason: returnComment.trim(),
    });
  };

  const handleReopenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenReason.trim()) {
      setReopenReasonError(
        'A mandatory reason is required to reopen an approved batch.'
      );
      return;
    }
    setReopenReasonError(null);
    reviewMutation.mutate({
      action: 'reopen',
      commentOrReason: reopenReason.trim(),
    });
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        title={`${submissionDetail.subjectCode} — ${submissionDetail.subjectName}`}
        subtitle={`${submissionDetail.offeringLabel} • ${submissionDetail.examName}`}
        width="xl"
        footer={
          <div className="w-full flex items-center justify-between">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Close Panel
            </Button>

            {!isReadOnlyYear && hasPermission(user, 'MARKS_APPROVE') && (
              <div className="flex items-center gap-2">
                {sub.status === 'submitted' && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="text-[#AE2E2E] border-[#F5C2C2] hover:bg-[#FDECEC]"
                      leftIcon={<XCircle className="h-4 w-4" />}
                      onClick={() => setReturnModalOpen(true)}
                    >
                      Return with Comments
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      leftIcon={<CheckCircle2 className="h-4 w-4" />}
                      onClick={() => setApproveConfirmOpen(true)}
                    >
                      Approve & Publish
                    </Button>
                  </>
                )}

                {sub.status === 'approved' && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="text-[#245E96] border-[#B8D7F5] hover:bg-[#E9F2FB]"
                    leftIcon={<RotateCcw className="h-4 w-4" />}
                    onClick={() => setReopenModalOpen(true)}
                  >
                    Reopen Batch
                  </Button>
                )}
              </div>
            )}
          </div>
        }
      >
        <div className="space-y-6">
          {/* HEADER SUMMARY CARD */}
          <div className="bg-[#FAF7EE] border border-[#ECE0CA] rounded-[8px] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <StatusChip
                  status={sub.status}
                  label={sub.status.toUpperCase()}
                />
                <span className="text-[12px] text-ink-600">
                  Batch #SUB-{String(sub.id).padStart(3, '0')}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[13px] text-ink-900 font-semibold mt-1">
                <UserAvatar
                  userId={sub.submittedBy}
                  name={sub.submittedByName}
                  size="sm"
                />
                <p>
                  Submitted by{' '}
                  <span className="font-bold">{sub.submittedByName}</span>
                  {sub.submittedAt && (
                    <span className="text-ink-500 font-normal ml-1">
                      on {formatDateTime(sub.submittedAt)}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-[12px] bg-white px-3 py-2 rounded-[6px] border border-[#ECE0CA]">
              <span className="text-ink-600">Assessment:</span>
              <span className="font-bold text-ink-900 tabular-nums">
                Max {submissionDetail.maxMarks} / Pass{' '}
                {submissionDetail.passingMarks}
              </span>
            </div>
          </div>

          {/* EXCEPTIONS & HIGH ABSENCE RATE ALERTS */}
          {hasHighAbsenceWarning && (
            <div className="bg-[#FEF3DA] border border-[#FADBA0] rounded-[8px] p-4 flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 text-[#A86D00] shrink-0 mt-0.5" />
              <div className="space-y-1 text-[13px]">
                <p className="font-bold text-[#A86D00]">
                  High Absence Rate Warning ({absenceRate.toFixed(1)}%)
                </p>
                <p className="text-ink-800 text-[12px]">
                  <strong>{absentCount} out of {totalStudents}</strong> students
                  were marked absent for this examination. This exceeds the
                  institutional 25% threshold and requires reviewer verification
                  prior to approval.
                </p>
              </div>
            </div>
          )}

          {exceptionRows.length > 0 && (
            <div className="bg-sand-50 border border-[#ECECEC] rounded-[8px] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-bold text-ink-900 flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 text-ink-600" />
                  Attendance Exceptions ({exceptionRows.length} students)
                </span>
                <span className="text-ink-500 text-[11px]">
                  Absent / Withheld / Exempt
                </span>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                {exceptionRows.map((r) => (
                  <span
                    key={r.enrolmentId}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#D4D4D8] rounded text-[11px] font-medium text-ink-800"
                  >
                    <span className="font-mono font-bold text-ink-900">
                      {r.rollNumber}
                    </span>
                    <span>{r.fullName}</span>
                    <StatusChip
                      status={r.attendanceStatus}
                      label={r.attendanceStatus.toUpperCase()}
                      className="text-[10px] py-0 px-1.5"
                    />
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* PERFORMANCE METRICS CARDS */}
          {metrics && (
            <div>
              <h4 className="text-[12px] font-bold text-ink-600 uppercase tracking-wider mb-2.5">
                Batch Result Statistics
              </h4>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3">
                  <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
                    Enrolled / Appeared
                  </p>
                  <p className="text-[18px] font-extrabold text-ink-900 mt-1 tabular-nums">
                    {metrics.appeared}{' '}
                    <span className="text-[13px] text-ink-400 font-normal">
                      / {metrics.totalStudents}
                    </span>
                  </p>
                </div>

                <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3">
                  <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
                    Pass Rate
                  </p>
                  <p className="text-[18px] font-extrabold text-[#1D7340] mt-1 tabular-nums">
                    {metrics.passPct !== null
                      ? `${metrics.passPct.toFixed(1)}%`
                      : '—'}
                  </p>
                </div>

                <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3">
                  <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
                    Class Average
                  </p>
                  <p className="text-[18px] font-extrabold text-ink-900 mt-1 tabular-nums">
                    {metrics.average !== null ? metrics.average.toFixed(1) : '—'}
                  </p>
                </div>

                <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3">
                  <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
                    High / Low
                  </p>
                  <p className="text-[18px] font-extrabold text-ink-900 mt-1 tabular-nums">
                    <span className="text-[#1D7340]">
                      {metrics.highest !== null ? metrics.highest : '—'}
                    </span>
                    <span className="text-ink-300 font-normal"> / </span>
                    <span className="text-[#AE2E2E]">
                      {metrics.lowest !== null ? metrics.lowest : '—'}
                    </span>
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* SUBMISSION & REVIEW TIMELINE / COMMENTS */}
          <div className="border border-[#ECECEC] rounded-[8px] p-4 bg-white space-y-3">
            <h4 className="text-[12px] font-bold text-ink-600 uppercase tracking-wider">
              Verification & Audit Trail
            </h4>

            <div className="space-y-3 text-[12px]">
              <div className="flex items-start gap-3">
                <Clock className="h-4 w-4 text-ink-400 mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold text-ink-900">
                    Submitted by {sub.submittedByName}
                  </p>
                  <p className="text-ink-500">
                    {formatDateTime(sub.submittedAt)}
                  </p>
                </div>
              </div>

              {sub.reviewedAt && (
                <div className="flex items-start gap-3 pt-2 border-t border-[#ECECEC]">
                  {sub.status === 'approved' ? (
                    <CheckCircle2 className="h-4 w-4 text-success mt-0.5 shrink-0" />
                  ) : sub.status === 'returned' ? (
                    <XCircle className="h-4 w-4 text-danger mt-0.5 shrink-0" />
                  ) : (
                    <RotateCcw className="h-4 w-4 text-[#245E96] mt-0.5 shrink-0" />
                  )}
                  <div className="space-y-1">
                    <p className="font-semibold text-ink-900">
                      Reviewed by {sub.reviewedByName ?? 'Reviewer'} (
                      {sub.status.toUpperCase()})
                    </p>
                    <p className="text-ink-500">
                      {formatDateTime(sub.reviewedAt)}
                    </p>
                    {sub.reviewerComments && (
                      <p className="text-ink-800 bg-sand-100 p-2 rounded border border-[#ECECEC] font-mono text-[11px] mt-1">
                        &quot;{sub.reviewerComments}&quot;
                      </p>
                    )}
                    {sub.reopenReason && (
                      <p className="text-ink-800 bg-[#E9F2FB] p-2 rounded border border-[#B8D7F5] font-mono text-[11px] mt-1">
                        Reopen Reason: &quot;{sub.reopenReason}&quot;
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* FULL STUDENT MARKS TABLE */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h4 className="text-[12px] font-bold text-ink-600 uppercase tracking-wider">
                Full Marks Sheet ({submissionDetail.rows.length} Students)
              </h4>
              <div className="w-56">
                <Input
                  placeholder="Filter student..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  leftIcon={<Search className="h-3.5 w-3.5 text-ink-400" />}
                  className="h-9 text-[12px]"
                />
              </div>
            </div>

            <div className="border border-[#ECECEC] rounded-[8px] overflow-hidden max-h-[360px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-[12px]">
                <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC] sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3 w-12 text-center text-ink-400 font-mono text-[11px]">
                      #
                    </th>
                    <th className="py-2.5 px-3">Roll No</th>
                    <th className="py-2.5 px-3">Admission No</th>
                    <th className="py-2.5 px-3">Student Name</th>
                    <th className="py-2.5 px-3">Attendance</th>
                    <th className="py-2.5 px-3 text-right">
                      Marks (/ {submissionDetail.maxMarks})
                    </th>
                    <th className="py-2.5 px-3 text-right">Percentage</th>
                    <th className="py-2.5 px-3 text-center">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#ECECEC]">
                  {filteredRows.map((r, idx) => {
                    const isPresent = r.attendanceStatus === 'present';
                    const percentage =
                      isPresent && r.marksObtained !== null
                        ? (
                            (r.marksObtained / submissionDetail.maxMarks) *
                            100
                          ).toFixed(1)
                        : null;

                    return (
                      <tr key={r.enrolmentId} className="hover:bg-sand-50/50">
                        <td className="py-2 px-3 text-center text-ink-400 font-mono text-[11px]">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-mono font-bold text-ink-900">
                          {r.rollNumber}
                        </td>
                        <td className="py-2 px-3 font-mono text-ink-600 text-[11px]">
                          {r.admissionNumber}
                        </td>
                        <td className="py-2 px-3 font-medium text-ink-900">
                          {r.fullName}
                        </td>
                        <td className="py-2 px-3">
                          <StatusChip
                            status={r.attendanceStatus}
                            label={
                              r.attendanceStatus.charAt(0).toUpperCase() +
                              r.attendanceStatus.slice(1)
                            }
                          />
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold text-ink-900 tabular-nums">
                          {isPresent
                            ? r.marksObtained !== null
                              ? r.marksObtained
                              : '—'
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-ink-700">
                          {percentage !== null ? `${percentage}%` : '—'}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <StatusChip
                            status={r.resultStatus}
                            label={r.resultStatus}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </Drawer>

      {/* APPROVE CONFIRM DIALOG */}
      <ConfirmDialog
        open={approveConfirmOpen}
        onClose={() => setApproveConfirmOpen(false)}
        title="Approve Marks Batch?"
        description={`Approving this batch will verify the entered marks for ${submissionDetail.subjectName} (${submissionDetail.examName}). Approved marks will immediately reflect in Dashboard Analytics and Student Reports.`}
        confirmLabel="Confirm & Approve"
        variant="primary"
        loading={reviewMutation.isPending}
        onConfirm={() =>
          reviewMutation.mutate({
            action: 'approve',
            commentOrReason: 'Approved after verification.',
          })
        }
      />

      {/* RETURN MODAL WITH MANDATORY COMMENT */}
      <Modal
        open={returnModalOpen}
        onClose={() => {
          setReturnModalOpen(false);
          setReturnCommentError(null);
        }}
        title="Return Marks Batch for Revision"
        subtitle={`Return ${submissionDetail.subjectCode} to ${sub.submittedByName} for corrections`}
        size="md"
      >
        <form onSubmit={handleReturnSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-[13px] font-bold text-ink-900">
              Reviewer Feedback / Revision Comments{' '}
              <span className="text-[#AE2E2E]">*</span>
            </label>
            <p className="text-[12px] text-ink-500">
              State the exact issues found (e.g. incorrect marks range, absent
              students flagged, or missing entries) so faculty can correct them.
            </p>
            <textarea
              rows={4}
              required
              value={returnComment}
              onChange={(e) => {
                setReturnComment(e.target.value);
                if (returnCommentError) setReturnCommentError(null);
              }}
              placeholder="e.g. Please verify student roll BCAA08 marks; absent status was recorded for roll BCAA12 who appeared..."
              className="w-full text-[13px] p-3 border border-[#D4D4D8] rounded-[6px] focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
            {returnCommentError && (
              <p className="text-[12px] text-[#AE2E2E] font-medium">
                {returnCommentError}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-[#ECECEC]">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setReturnModalOpen(false);
                setReturnCommentError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              className="bg-danger hover:bg-danger/90 text-white"
              loading={reviewMutation.isPending}
            >
              Return to Faculty
            </Button>
          </div>
        </form>
      </Modal>

      {/* REOPEN MODAL WITH MANDATORY REASON */}
      <Modal
        open={reopenModalOpen}
        onClose={() => {
          setReopenModalOpen(false);
          setReopenReasonError(null);
        }}
        title="Reopen Approved Marks Batch"
        subtitle="Reopening unlocks marks for editing and temporarily removes them from published analytics."
        size="md"
      >
        <form onSubmit={handleReopenSubmit} className="space-y-4">
          <div className="bg-[#FEF3DA] border border-[#FADBA0] rounded-[8px] p-3 text-[12px] text-[#A86D00]">
            Notice: While reopened, this batch is treated as in-progress. Its
            marks will temporarily not count towards live dashboard performance
            percentages until re-approved.
          </div>

          <div className="space-y-1.5">
            <label className="block text-[13px] font-bold text-ink-900">
              Mandatory Reopen Reason <span className="text-[#AE2E2E]">*</span>
            </label>
            <textarea
              rows={3}
              required
              value={reopenReason}
              onChange={(e) => {
                setReopenReason(e.target.value);
                if (reopenReasonError) setReopenReasonError(null);
              }}
              placeholder="e.g. Discrepancy discovered during university revaluation audit..."
              className="w-full text-[13px] p-3 border border-[#D4D4D8] rounded-[6px] focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
            {reopenReasonError && (
              <p className="text-[12px] text-[#AE2E2E] font-medium">
                {reopenReasonError}
              </p>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-[#ECECEC]">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setReopenModalOpen(false);
                setReopenReasonError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={reviewMutation.isPending}
            >
              Confirm Reopen
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
};
