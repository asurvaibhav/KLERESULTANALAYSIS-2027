import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowUpRight, Check, RotateCcw, Send } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { UserAvatar } from '@/src/components/ui/UserAvatar';
import { Button } from '@/src/components/ui/Button';
import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';
import { cn, formatNotificationTimestamp } from '@/src/lib/format';
import { MOTION_DURATIONS } from '@/src/lib/motion';
import { api, reviewService } from '@/src/services';
import type { SubmissionDetailView } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';

export interface FeaturedActionCardProps {
  onClosePopover: () => void;
  onModalActiveChange?: (active: boolean) => void;
}

export const FeaturedActionCard: React.FC<FeaturedActionCardProps> = ({
  onClosePopover,
  onModalActiveChange,
}) => {
  const user = useAuthStore((s) => s.user);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const isReadOnlyYear = useFilterStore((s) => s.isReadOnlyYear);
  const addToast = useUiStore((s) => s.addToast);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const prefersReducedMotion = useReducedMotion();

  const [returnExpanded, setReturnExpanded] = useState(false);
  const [returnComment, setReturnComment] = useState('');
  const [returnError, setReturnError] = useState<string | null>(null);
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);

  const isSuperAdminOnly = Boolean(
    user &&
      user.roles.includes('SUPER_ADMIN') &&
      user.roles.length === 1
  );

  const isApprover = Boolean(
    user &&
      user.permissions.includes('MARKS_APPROVE') &&
      user.roles.some((r) =>
        ['COLLEGE_ADMIN', 'ACADEMIC_COORDINATOR', 'SUBJECT_INCHARGE'].includes(r)
      )
  );

  const isFaculty = Boolean(
    user &&
      user.roles.some((r) => r === 'FACULTY' || r === 'SUBJECT_INCHARGE')
  );

  useEffect(() => {
    onModalActiveChange?.(approveConfirmOpen);
  }, [approveConfirmOpen, onModalActiveChange]);

  const { data: submissions = [] } = useQuery({
    queryKey: ['submissions', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear && user
        ? api.getSubmissions(selectedYear.id, user)
        : Promise.resolve([]),
    enabled: Boolean(selectedYear && user && !isSuperAdminOnly && !isReadOnlyYear),
  });

  const pendingApprovals = useMemo(() => {
    if (!isApprover || !user) return [];
    return submissions
      .filter((s) => s.submission.status === 'submitted')
      .sort(
        (a, b) =>
          new Date(b.submission.submittedAt ?? 0).getTime() -
          new Date(a.submission.submittedAt ?? 0).getTime()
      );
  }, [submissions, isApprover, user]);

  const returnedForFaculty = useMemo(() => {
    if (!isFaculty || !user) return [];
    return submissions
      .filter(
        (s) =>
          (s.submission.status === 'returned' ||
            s.submission.status === 'reopened') &&
          s.submission.submittedBy === user.id
      )
      .sort(
        (a, b) =>
          new Date(b.submission.reviewedAt ?? b.submission.submittedAt ?? 0).getTime() -
          new Date(a.submission.reviewedAt ?? a.submission.submittedAt ?? 0).getTime()
      );
  }, [submissions, isFaculty, user]);

  const topApproval: SubmissionDetailView | null =
    pendingApprovals[0] ?? null;
  const topReturned: SubmissionDetailView | null =
    !topApproval && returnedForFaculty[0] ? returnedForFaculty[0] : null;

  useEffect(() => {
    setReturnExpanded(false);
    setReturnComment('');
    setReturnError(null);
  }, [topApproval?.submission.id]);

  const invalidateRelated = () => {
    queryClient.invalidateQueries({ queryKey: ['submissions'] });
    queryClient.invalidateQueries({ queryKey: ['marks-grid'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['results-analytics'] });
    queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const approveMutation = useMutation({
    mutationFn: async (submissionId: number) => {
      if (!user) throw new Error('User session required');
      return reviewService.approve(submissionId, user);
    },
    onSuccess: () => {
      invalidateRelated();
      setApproveConfirmOpen(false);
      addToast({
        title: 'Marks batch approved',
        description: topApproval
          ? `${topApproval.subjectName} (${topApproval.examName}) is now published.`
          : 'Submission approved.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      addToast({
        title: 'Approval failed',
        description:
          err instanceof Error ? err.message : 'Unable to approve batch.',
        variant: 'error',
      });
    },
  });

  const returnMutation = useMutation({
    mutationFn: async ({
      submissionId,
      comment,
    }: {
      submissionId: number;
      comment: string;
    }) => {
      if (!user) throw new Error('User session required');
      return reviewService.returnSubmission(submissionId, comment, user);
    },
    onSuccess: () => {
      invalidateRelated();
      setReturnExpanded(false);
      setReturnComment('');
      setReturnError(null);
      addToast({
        title: 'Batch returned to faculty',
        description: 'Faculty has been notified with your review feedback.',
        variant: 'info',
      });
    },
    onError: (err: unknown) => {
      addToast({
        title: 'Return failed',
        description:
          err instanceof Error ? err.message : 'Unable to return batch.',
        variant: 'error',
      });
    },
  });

  if (isReadOnlyYear || isSuperAdminOnly || (!topApproval && !topReturned)) {
    return null;
  }

  const handleReturnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!topApproval) return;
    if (!returnComment.trim()) {
      setReturnError('Please enter feedback for the faculty.');
      return;
    }
    setReturnError(null);
    returnMutation.mutate({
      submissionId: topApproval.submission.id,
      comment: returnComment.trim(),
    });
  };

  const handleOpenMarksEntry = () => {
    if (!topReturned) return;
    onClosePopover();
    navigate(
      `/marks-entry?offeringId=${topReturned.submission.offeringId}&examId=${topReturned.submission.examId}`
    );
  };

  const cardKey = topApproval
    ? `approve-${topApproval.submission.id}`
    : `returned-${topReturned?.submission.id}`;

  return (
    <>
      <AnimatePresence mode="wait">
        <motion.div
          key={cardKey}
          initial={
            prefersReducedMotion
              ? { opacity: 1 }
              : { opacity: 0, height: 0, marginBottom: 0 }
          }
          animate={
            prefersReducedMotion
              ? { opacity: 1 }
              : { opacity: 1, height: 'auto', marginBottom: 14 }
          }
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, height: 0, marginBottom: 0 }
          }
          transition={{ duration: MOTION_DURATIONS.base }}
          className="overflow-hidden shrink-0"
        >
          <div className="rounded-[18px] p-4 bg-white border border-[#F5E6CC] shadow-[0_6px_20px_rgba(120,70,0,0.10)]">
            {topApproval ? (
              <div>
                <div className="flex items-start gap-3">
                  <UserAvatar
                    userId={topApproval.submission.submittedBy}
                    name={topApproval.submission.submittedByName}
                    size="md"
                    className="h-10 w-10 mt-0.5"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-bold text-ink-900 leading-[19px] truncate">
                      {topApproval.submission.submittedByName} submitted marks
                    </p>
                    <p className="text-[13px] text-ink-500 leading-[18px] truncate mt-0.5">
                      {topApproval.offeringLabel} - {topApproval.subjectName} -{' '}
                      {topApproval.examName}
                    </p>
                    <p className="text-[12px] text-ink-300 mt-1">
                      {topApproval.submission.submittedAt
                        ? formatNotificationTimestamp(
                            topApproval.submission.submittedAt
                          )
                        : 'Pending review'}
                    </p>
                  </div>
                </div>

                {!returnExpanded ? (
                  <div className="mt-3.5 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setReturnExpanded(true)}
                      className="h-8 px-3.5 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] font-bold text-ink-700 hover:bg-[#F7F7F8] hover:border-[#DCDCDC] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Return
                    </button>
                    <button
                      type="button"
                      onClick={() => setApproveConfirmOpen(true)}
                      className="h-8 px-3.5 rounded-[10px] bg-primary-100 text-primary-700 text-[13px] font-bold hover:bg-primary-500 hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleReturnSubmit} className="mt-3 space-y-2.5">
                    <div>
                      <textarea
                        rows={2}
                        autoFocus
                        value={returnComment}
                        onChange={(e) => {
                          setReturnComment(e.target.value);
                          if (returnError) setReturnError(null);
                        }}
                        placeholder="State reason or corrections required..."
                        className={cn(
                          'w-full rounded-[12px] border px-3 py-2 text-[13px] text-ink-900 placeholder:text-ink-300 bg-[#FFFDF9] focus:outline-none focus:ring-2 focus:ring-primary-500/40',
                          returnError ? 'border-danger' : 'border-[#E5D6BC]'
                        )}
                      />
                      {returnError && (
                        <p className="text-[12px] text-danger font-medium mt-1">
                          {returnError}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setReturnExpanded(false);
                          setReturnError(null);
                        }}
                        className="h-8 px-3 rounded-[10px] text-[12px] font-bold text-ink-500 hover:bg-[#F4F4F5] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <Button
                        type="submit"
                        size="sm"
                        variant="danger"
                        loading={returnMutation.isPending}
                        leftIcon={<Send className="h-3.5 w-3.5" />}
                      >
                        Send back
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            ) : topReturned ? (
              <div>
                <div className="flex items-start gap-3">
                  <UserAvatar
                    userId={topReturned.submission.reviewedBy}
                    name={topReturned.submission.reviewedByName ?? 'Reviewer'}
                    size="md"
                    className="h-10 w-10 mt-0.5"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-bold text-ink-900 leading-[19px] truncate">
                      {topReturned.submission.reviewedByName ?? 'Reviewer'}{' '}
                      {topReturned.submission.status === 'reopened'
                        ? 'reopened'
                        : 'returned'}{' '}
                      marks
                    </p>
                    <p className="text-[13px] text-ink-500 leading-[18px] truncate mt-0.5">
                      {topReturned.offeringLabel} - {topReturned.subjectName} -{' '}
                      {topReturned.examName}
                    </p>
                  </div>
                </div>

                {(topReturned.submission.reviewerComments ||
                  topReturned.submission.reopenReason) && (
                  <p className="mt-2.5 text-[12px] text-ink-700 bg-[#FFF7EA] border border-[#F5E6CC] rounded-[10px] px-3 py-2 line-clamp-2 leading-[17px]">
                    &ldquo;
                    {topReturned.submission.status === 'reopened'
                      ? topReturned.submission.reopenReason
                      : topReturned.submission.reviewerComments}
                    &rdquo;
                  </p>
                )}

                <div className="mt-3 flex items-center justify-between gap-2">
                  <span className="text-[12px] text-ink-300">
                    {topReturned.submission.reviewedAt
                      ? formatNotificationTimestamp(
                          topReturned.submission.reviewedAt
                        )
                      : 'Action needed'}
                  </span>
                  <button
                    type="button"
                    onClick={handleOpenMarksEntry}
                    className="h-8 px-3.5 rounded-[10px] bg-primary-500 text-white text-[13px] font-bold hover:bg-primary-600 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    Open marks entry
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </motion.div>
      </AnimatePresence>

      {topApproval && (
        <ConfirmDialog
          open={approveConfirmOpen}
          onClose={() => setApproveConfirmOpen(false)}
          title="Approve marks batch?"
          description={`Approve ${topApproval.subjectName} (${topApproval.examName}) submitted by ${topApproval.submission.submittedByName}? Approved marks immediately reflect in Result Analytics.`}
          confirmLabel="Approve & publish"
          variant="primary"
          loading={approveMutation.isPending}
          onConfirm={() => approveMutation.mutate(topApproval.submission.id)}
        />
      )}
    </>
  );
};
