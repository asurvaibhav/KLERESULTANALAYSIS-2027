import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  FileSpreadsheet,
  Lock,
  Search,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  Input,
  StatusChip,
  Tabs,
  UserAvatar,
} from '@/src/components/ui';
import { NotFoundPage } from '@/src/features/errors/NotFoundPage';
import { formatDate } from '@/src/lib/format';
import { api } from '@/src/services';
import type { SubmissionDetailView } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { SubmissionReviewDrawer } from '../components/SubmissionReviewDrawer';

export const ReviewQueuePage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const isReadOnlyYear = useFilterStore((s) => s.isReadOnlyYear);
  const [searchParams, setSearchParams] = useSearchParams();

  const [activeTab, setActiveTab] = useState<'pending' | 'returned' | 'approved' | 'reopened' | 'all'>('pending');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSubmission, setSelectedSubmission] =
    useState<SubmissionDetailView | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Fetch all submissions for current academic year & user scope
  const { data: submissions = [], isLoading } = useQuery({
    queryKey: ['submissions', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear
        ? api.getSubmissions(selectedYear.id, user)
        : Promise.resolve([]),
    enabled: Boolean(selectedYear),
  });

  // Auto-open review drawer when navigated via notification deep-link (?submissionId=)
  const deepLinkedSubmissionId = searchParams.get('submissionId');
  const parsedSubmissionId = deepLinkedSubmissionId
    ? Number(deepLinkedSubmissionId)
    : null;
  const invalidSubmissionRequested =
    !isLoading &&
    Boolean(deepLinkedSubmissionId) &&
    (!parsedSubmissionId ||
      !Number.isInteger(parsedSubmissionId) ||
      parsedSubmissionId <= 0 ||
      !submissions.some((s) => s.submission.id === parsedSubmissionId));

  useEffect(() => {
    if (!deepLinkedSubmissionId || submissions.length === 0) return;
    const targetId = Number(deepLinkedSubmissionId);
    if (Number.isNaN(targetId)) return;
    const matched = submissions.find((s) => s.submission.id === targetId);
    if (matched) {
      const status = matched.submission.status;
      setActiveTab(
        status === 'submitted'
          ? 'pending'
          : status === 'returned'
          ? 'returned'
          : status === 'approved'
          ? 'approved'
          : status === 'reopened'
          ? 'reopened'
          : 'all'
      );
      setSelectedSubmission(matched);
      setDrawerOpen(true);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete('submissionId');
      setSearchParams(nextParams, { replace: true });
    }
  }, [deepLinkedSubmissionId, submissions, searchParams, setSearchParams]);

  // Keep drawer data in sync if query updates
  const activeDetail = useMemo(() => {
    if (!selectedSubmission) return null;
    return (
      submissions.find((s) => s.submission.id === selectedSubmission.submission.id) ??
      selectedSubmission
    );
  }, [submissions, selectedSubmission]);

  // Counts by status
  const counts = useMemo(() => {
    let pending = 0;
    let returned = 0;
    let approved = 0;
    let reopened = 0;

    for (const item of submissions) {
      if (item.submission.status === 'submitted') pending += 1;
      else if (item.submission.status === 'returned') returned += 1;
      else if (item.submission.status === 'approved') approved += 1;
      else if (item.submission.status === 'reopened') reopened += 1;
    }

    return {
      pending,
      returned,
      approved,
      reopened,
      all: submissions.length,
    };
  }, [submissions]);

  // Filtered submissions by tab and search
  const filteredSubmissions = useMemo(() => {
    return submissions.filter((item) => {
      // Tab filter
      if (activeTab === 'pending' && item.submission.status !== 'submitted') {
        return false;
      }
      if (activeTab === 'returned' && item.submission.status !== 'returned') {
        return false;
      }
      if (activeTab === 'approved' && item.submission.status !== 'approved') {
        return false;
      }
      if (activeTab === 'reopened' && item.submission.status !== 'reopened') {
        return false;
      }

      // Search query filter
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        item.offeringLabel.toLowerCase().includes(q) ||
        item.subjectCode.toLowerCase().includes(q) ||
        item.subjectName.toLowerCase().includes(q) ||
        item.examName.toLowerCase().includes(q) ||
        item.submission.submittedByName.toLowerCase().includes(q)
      );
    });
  }, [submissions, activeTab, searchQuery]);

  if (invalidSubmissionRequested) {
    return <NotFoundPage />;
  }

  const handleOpenReview = (submission: SubmissionDetailView) => {
    setSelectedSubmission(submission);
    setDrawerOpen(true);
  };

  const columns: DataTableColumn<SubmissionDetailView>[] = [
    {
      key: 'offering',
      header: 'Offering',
      sortable: true,
      sortValue: (r) => r.offeringLabel,
      render: (r) => (
        <div className="space-y-0.5">
          <p className="font-bold text-ink-900">{r.offeringLabel}</p>
          <p className="text-[11px] text-ink-500 font-mono">
            {r.courseCode} • {r.semesterName}
          </p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: 'Subject',
      sortable: true,
      sortValue: (r) => r.subjectCode,
      render: (r) => (
        <div className="space-y-0.5">
          <p className="font-bold text-ink-900 flex items-center gap-1.5">
            <span className="font-mono text-primary-700 bg-sand-100 px-1.5 py-0.5 rounded text-[11px]">
              {r.subjectCode}
            </span>
            <span className="truncate max-w-[200px]" title={r.subjectName}>
              {r.subjectName}
            </span>
          </p>
        </div>
      ),
    },
    {
      key: 'exam',
      header: 'Exam Instance',
      sortable: true,
      sortValue: (r) => r.examName,
      render: (r) => (
        <div className="space-y-0.5">
          <p className="font-semibold text-ink-900">{r.examName}</p>
          <p className="text-[11px] text-ink-500">
            Max {r.maxMarks} • Pass {r.passingMarks}
          </p>
        </div>
      ),
    },
    {
      key: 'faculty',
      header: 'Submitted By',
      sortable: true,
      sortValue: (r) => r.submission.submittedByName,
      render: (r) => (
        <div className="flex items-center gap-2.5 min-w-[160px]">
          <UserAvatar
            userId={r.submission.submittedBy}
            name={r.submission.submittedByName}
            size="sm"
          />
          <div className="space-y-0.5 min-w-0">
            <p className="font-medium text-ink-900 truncate">
              {r.submission.submittedByName}
            </p>
            <p className="text-[11px] text-ink-500">
              {formatDate(r.submission.submittedAt)}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      render: (r) => (
        <span className="font-mono text-[13px] font-bold text-ink-900 tabular-nums">
          {r.metrics.appeared}{' '}
          <span className="text-[11px] font-normal text-ink-400">
            / {r.metrics.totalStudents}
          </span>
        </span>
      ),
    },
    {
      key: 'passRate',
      header: 'Pass Rate',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.metrics.passPct ?? -1,
      render: (r) => {
        const pct = r.metrics.passPct;
        return (
          <span
            className={`font-mono text-[13px] font-bold tabular-nums ${
              pct !== null && pct >= 75
                ? 'text-[#1D7340]'
                : pct !== null && pct >= 40
                ? 'text-primary-700'
                : 'text-[#AE2E2E]'
            }`}
          >
            {pct !== null ? `${pct.toFixed(1)}%` : '—'}
          </span>
        );
      },
    },
    {
      key: 'exceptions',
      header: 'Exceptions',
      align: 'center',
      render: (r) => {
        const total =
          r.metrics.absent + r.metrics.withheld + r.metrics.exempt;
        const isHighAbsence =
          r.metrics.totalStudents >= 5 &&
          r.metrics.absent / r.metrics.totalStudents > 0.25;

        return (
          <div className="flex items-center justify-center gap-1.5">
            {isHighAbsence && (
              <span title="High absence rate (>25%)">
                <AlertTriangle className="h-4 w-4 text-[#A86D00]" />
              </span>
            )}
            <span
              className={`font-mono text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded ${
                total > 0
                  ? isHighAbsence
                    ? 'bg-[#FEF3DA] text-[#A86D00] border border-[#FADBA0]'
                    : 'bg-sand-100 text-ink-800'
                  : 'text-ink-400'
              }`}
            >
              {total}
            </span>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      align: 'center',
      render: (r) => (
        <StatusChip
          status={r.submission.status}
          label={r.submission.status.toUpperCase()}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (r) => (
        <Button
          type="button"
          size="sm"
          variant={r.submission.status === 'submitted' ? 'primary' : 'secondary'}
          leftIcon={<Eye className="h-3.5 w-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
            handleOpenReview(r);
          }}
        >
          {r.submission.status === 'submitted' ? 'Review Batch' : 'View Details'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5 pb-12">
      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold text-ink-900 tracking-tight">
            Marks Review Queue
          </h1>
          <p className="text-[13px] text-ink-600 mt-0.5">
            Verify faculty marks submissions, evaluate attendance anomalies,
            and approve batches to publish into Result Analytics.
          </p>
        </div>

        {/* Status Count Summary Badge & Import Link */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {user?.permissions.includes('MARKS_IMPORT') && (
            <Link
              to="/marks-import"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-[#E0E0E0] bg-white text-[12px] font-bold text-ink-900 hover:bg-[#F7F7F8] transition-colors"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-primary-600" />
              <span>Import Mark Sheet</span>
            </Link>
          )}
          {counts.pending > 0 ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-bold bg-[#FEF3DA] text-[#A86D00] border border-[#FADBA0]">
              <Clock className="h-4 w-4 animate-spin-slow" />
              {counts.pending} Batch{counts.pending === 1 ? '' : 'es'} Awaiting
              Review
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[12px] font-bold bg-[#E8F7EE] text-[#1D7340] border border-[#C5E8D1]">
              <CheckCircle2 className="h-4 w-4" />
              All Review Queues Clear
            </span>
          )}
        </div>
      </div>

      {/* READ-ONLY BANNER IF ARCHIVED YEAR */}
      {isReadOnlyYear && (
        <div className="bg-[#FAF7EE] border border-[#ECE0CA] rounded-[8px] p-3.5 flex items-center gap-3 text-ink-800 text-[13px]">
          <Lock className="h-4 w-4 text-primary-600 shrink-0" />
          <span>
            Viewing archived academic year ({selectedYear?.yearLabel}). Submissions
            are displayed in audit-only view.
          </span>
        </div>
      )}

      {/* STATS OVERVIEW CARDS */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3.5">
          <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
            Pending Review
          </p>
          <p className="text-[22px] font-extrabold text-[#A86D00] mt-1 tabular-nums">
            {counts.pending}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3.5">
          <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
            Approved &amp; Live
          </p>
          <p className="text-[22px] font-extrabold text-[#1D7340] mt-1 tabular-nums">
            {counts.approved}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3.5">
          <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
            Returned for Revision
          </p>
          <p className="text-[22px] font-extrabold text-[#AE2E2E] mt-1 tabular-nums">
            {counts.returned}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-3.5">
          <p className="text-[11px] font-bold text-ink-500 uppercase tracking-wide">
            Reopened
          </p>
          <p className="text-[22px] font-extrabold text-[#245E96] mt-1 tabular-nums">
            {counts.reopened}
          </p>
        </div>
      </div>

      {/* MAIN DATA SECTION */}
      <Card className="bg-white border border-[#ECECEC] overflow-hidden p-0">
        {/* TABS & SEARCH BAR */}
        <div className="p-4 border-b border-[#ECECEC] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <Tabs
            tabs={[
              { id: 'pending', label: 'Pending', count: counts.pending },
              { id: 'returned', label: 'Returned', count: counts.returned },
              { id: 'approved', label: 'Approved', count: counts.approved },
              { id: 'reopened', label: 'Reopened', count: counts.reopened },
              { id: 'all', label: 'All Batches', count: counts.all },
            ]}
            activeTab={activeTab}
            onChange={(tabId) => setActiveTab(tabId as typeof activeTab)}
          />

          <div className="w-full sm:w-72">
            <Input
              placeholder="Search offering, subject, or faculty..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leftIcon={<Search className="h-3.5 w-3.5 text-ink-400" />}
              className="h-9 text-[13px]"
            />
          </div>
        </div>

        {/* SUBMISSIONS TABLE */}
        <DataTable
          data={filteredSubmissions}
          columns={columns}
          rowKey={(r) => r.submission.id}
          loading={isLoading}
          emptyTitle={`No ${activeTab} submissions found`}
          emptyDescription={
            activeTab === 'pending'
              ? 'There are currently no marks batches submitted for review.'
              : 'Try selecting a different status tab or adjusting your search query.'
          }
          onRowClick={(r) => handleOpenReview(r)}
        />
      </Card>

      {/* SUBMISSION REVIEW DRAWER */}
      <SubmissionReviewDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        submissionDetail={activeDetail}
        isReadOnlyYear={isReadOnlyYear}
      />
    </div>
  );
};
