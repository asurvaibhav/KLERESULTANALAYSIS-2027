import React, { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calendar,
  Layers,
  ListPlus,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DatePicker,
  EmptyState,
  ErrorState,
  Input,
  Modal,
  Select,
  StatusChip,
  type DataTableColumn,
} from '@/src/components/ui';
import { useReadOnly } from '@/src/hooks/useReadOnly';
import { formatDate } from '@/src/lib/format';
import { api } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';
import type { AcademicOffering, AcademicYear } from '@/src/types';

const CURRENT_CALENDAR_YEAR = new Date().getFullYear();

const createYearSchema = z
  .object({
    yearLabel: z
      .string()
      .trim()
      .regex(
        /^\d{4}[–-]\d{2}$/,
        'Use format YYYY–YY (e.g. 2026–27).'
      ),
    startDate: z.string().min(1, 'Start date is required.'),
    endDate: z.string().min(1, 'End date is required.'),
  })
  .refine(
    (data) => {
      const startYr = new Date(data.startDate).getFullYear();
      const labelStartYr = Number(data.yearLabel.slice(0, 4));
      return (
        Number.isFinite(startYr) &&
        startYr <= CURRENT_CALENDAR_YEAR &&
        labelStartYr <= CURRENT_CALENDAR_YEAR
      );
    },
    {
      message: `Future academic years cannot be created. Only ${CURRENT_CALENDAR_YEAR} or current session is permitted.`,
      path: ['yearLabel'],
    }
  )
  .refine((data) => data.endDate > data.startDate, {
    message: 'End date must be after start date.',
    path: ['endDate'],
  });

type CreateYearValues = z.infer<typeof createYearSchema>;

export const AcademicYearPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const isSuperAdmin = scopeService.isSuperAdmin(currentUser);
  const addToast = useUiStore((s) => s.addToast);
  const { isReadOnly, selectedYear, returnToCurrentYear } = useReadOnly();
  const setAvailableYears = useFilterStore((s) => s.setAvailableYears);
  const setAcademicYear = useFilterStore((s) => s.setAcademicYear);

  // Builder state
  const [builderCourseId, setBuilderCourseId] = useState<number>(0);
  const [builderSemesterId, setBuilderSemesterId] = useState<number>(0);
  const [builderDivisionId, setBuilderDivisionId] = useState<number>(0);
  const [builderSubjectId, setBuilderSubjectId] = useState<number>(0);

  // Table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCourseId, setFilterCourseId] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('');

  // Create Current Year Modal
  const [yearModalOpen, setYearModalOpen] = useState(false);

  // Confirm dialogs
  const [toggleTarget, setToggleTarget] = useState<AcademicOffering | null>(null);
  const [removeTarget, setRemoveTarget] = useState<AcademicOffering | null>(null);

  const {
    data: academicYears = [],
    isLoading: yearsLoading,
    isError: yearsError,
    error: yearsErrObj,
    refetch: refetchYears,
  } = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => api.getAcademicYears(),
  });

  const { data: masters, isLoading: mastersLoading } = useQuery({
    queryKey: ['masters', currentUser?.id],
    queryFn: () => api.getMasters(currentUser),
  });

  const activeYearId = selectedYear.id;

  const {
    data: offerings = [],
    isLoading: offeringsLoading,
    refetch: refetchOfferings,
  } = useQuery({
    queryKey: ['offerings', activeYearId, currentUser?.id],
    queryFn: () => api.getOfferings(activeYearId, currentUser),
  });

  const currentAcademicYear = useMemo(
    () => academicYears.find((y) => y.isCurrent) ?? null,
    [academicYears]
  );

  const pastAcademicYears = useMemo(
    () => academicYears.filter((y) => !y.isCurrent),
    [academicYears]
  );

  const courseMap = useMemo(
    () => new Map((masters?.courses ?? []).map((c) => [c.id, c])),
    [masters?.courses]
  );
  const semesterMap = useMemo(
    () => new Map((masters?.semesters ?? []).map((s) => [s.id, s])),
    [masters?.semesters]
  );
  const divisionMap = useMemo(
    () => new Map((masters?.divisions ?? []).map((d) => [d.id, d])),
    [masters?.divisions]
  );
  const subjectMap = useMemo(
    () => new Map((masters?.subjects ?? []).map((s) => [s.id, s])),
    [masters?.subjects]
  );

  // Cascading builder lists
  const activeCourses = useMemo(
    () =>
      scopeService.filterByCourse(
        currentUser,
        (masters?.courses ?? []).filter((c) => c.isActive),
        (c) => c.id
      ),
    [currentUser, masters?.courses]
  );

  React.useEffect(() => {
    if (activeCourses.length === 1 && builderCourseId !== activeCourses[0].id) {
      setBuilderCourseId(activeCourses[0].id);
      setBuilderSemesterId(0);
      setBuilderDivisionId(0);
      setBuilderSubjectId(0);
    } else if (
      builderCourseId !== 0 &&
      !activeCourses.some((c) => c.id === builderCourseId)
    ) {
      setBuilderCourseId(0);
      setBuilderSemesterId(0);
      setBuilderDivisionId(0);
      setBuilderSubjectId(0);
    }
  }, [activeCourses, builderCourseId]);
  const builderSemesters = useMemo(
    () =>
      (masters?.semesters ?? []).filter(
        (s) => s.isActive && s.courseId === builderCourseId
      ),
    [masters?.semesters, builderCourseId]
  );
  const builderDivisions = useMemo(
    () =>
      (masters?.divisions ?? []).filter(
        (d) =>
          d.isActive &&
          d.courseId === builderCourseId &&
          d.semesterId === builderSemesterId
      ),
    [masters?.divisions, builderCourseId, builderSemesterId]
  );
  const builderSubjects = useMemo(
    () =>
      (masters?.subjects ?? []).filter(
        (s) => s.isActive && s.courseId === builderCourseId
      ),
    [masters?.subjects, builderCourseId]
  );
  const totalActiveSubjectsCount = useMemo(
    () => (masters?.subjects ?? []).filter((s) => s.isActive).length,
    [masters?.subjects]
  );
  const noSubjectsAtAll =
    !mastersLoading && Boolean(masters) && totalActiveSubjectsCount === 0;
  const noSubjectsForSelectedCourse =
    !mastersLoading && builderCourseId > 0 && builderSubjects.length === 0;

  const yearForm = useForm<CreateYearValues>({
    resolver: zodResolver(createYearSchema),
    defaultValues: {
      yearLabel: `${CURRENT_CALENDAR_YEAR}–${String((CURRENT_CALENDAR_YEAR + 1) % 100).padStart(2, '0')}`,
      startDate: `${CURRENT_CALENDAR_YEAR}-06-01`,
      endDate: `${CURRENT_CALENDAR_YEAR + 1}-05-31`,
    },
  });

  const invalidateYearAndOfferings = () => {
    queryClient.invalidateQueries({ queryKey: ['academic-years'] });
    queryClient.invalidateQueries({ queryKey: ['offerings'] });
    queryClient.invalidateQueries({ queryKey: ['audit'] });
  };

  const createYearMutation = useMutation({
    mutationFn: (values: CreateYearValues) =>
      api.createCurrentAcademicYear(values, currentUser),
    onSuccess: async (created) => {
      const updatedYears = await api.getAcademicYears();
      setAvailableYears(updatedYears);
      setAcademicYear(created.id);
      invalidateYearAndOfferings();
      setYearModalOpen(false);
      addToast({
        title: `Created academic year ${created.yearLabel}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Cannot create academic year',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const createOfferingMutation = useMutation({
    mutationFn: async () => {
      const c = courseMap.get(builderCourseId);
      const sem = semesterMap.get(builderSemesterId);
      const div = divisionMap.get(builderDivisionId);
      const subj = subjectMap.get(builderSubjectId);
      if (!c || !sem || !div || !subj) {
        throw new Error('Select course, semester, division, and subject.');
      }
      return api.createOffering(
        {
          academicYearId: activeYearId,
          courseId: builderCourseId,
          semesterId: builderSemesterId,
          divisionId: builderDivisionId,
          subjectId: builderSubjectId,
          sectionLabel: `${c.courseCode}-S${sem.semesterNumber}-${div.divisionCode}-${subj.subjectCode}`,
          status: 'ACTIVE',
        },
        currentUser
      );
    },
    onSuccess: (created) => {
      invalidateYearAndOfferings();
      setBuilderSubjectId(0);
      addToast({
        title: `Offering added: ${created.sectionLabel}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not add offering',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const bulkCoreMutation = useMutation({
    mutationFn: () =>
      api.bulkCreateCoreOfferings(
        {
          academicYearId: activeYearId,
          courseId: builderCourseId,
          semesterId: builderSemesterId,
          divisionId: builderDivisionId,
        },
        currentUser
      ),
    onSuccess: (res) => {
      invalidateYearAndOfferings();
      if (res.addedCount === 0) {
        addToast({
          title: 'All core subjects already offered',
          description: `${res.skippedCount} existing core offering(s) skipped.`,
          variant: 'info',
        });
      } else {
        addToast({
          title: `Added ${res.addedCount} core subject offering(s)`,
          description:
            res.skippedCount > 0
              ? `${res.skippedCount} duplicate(s) skipped.`
              : undefined,
          variant: 'success',
        });
      }
    },
    onError: (err) => {
      addToast({
        title: 'Bulk add failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const toggleOfferingMutation = useMutation({
    mutationFn: (id: number) => api.toggleOfferingStatus(id, currentUser),
    onSuccess: (updated) => {
      invalidateYearAndOfferings();
      setToggleTarget(null);
      addToast({
        title: `${updated.sectionLabel} marked ${updated.status === 'ACTIVE' ? 'Active' : 'Inactive'}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const removeOfferingMutation = useMutation({
    mutationFn: (id: number) => api.removeOffering(id, currentUser),
    onSuccess: () => {
      invalidateYearAndOfferings();
      setRemoveTarget(null);
      addToast({
        title: 'Offering removed',
        variant: 'success',
      });
    },
    onError: (err) => {
      setRemoveTarget(null);
      addToast({
        title: 'Cannot remove offering',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const filteredOfferings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return offerings.filter((off) => {
      if (filterCourseId && off.courseId !== Number(filterCourseId)) return false;
      if (filterStatus && off.status !== filterStatus) return false;
      if (q) {
        const c = courseMap.get(off.courseId);
        const sem = semesterMap.get(off.semesterId);
        const div = divisionMap.get(off.divisionId);
        const subj = subjectMap.get(off.subjectId);
        const hay = `${off.sectionLabel} ${c?.courseCode ?? ''} ${sem?.semesterName ?? ''} ${div?.divisionName ?? ''} ${subj?.subjectCode ?? ''} ${subj?.subjectName ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    offerings,
    searchQuery,
    filterCourseId,
    filterStatus,
    courseMap,
    semesterMap,
    divisionMap,
    subjectMap,
  ]);

  const offeringColumns: DataTableColumn<AcademicOffering>[] = [
    {
      key: 'section',
      header: 'Offering Code',
      sortable: true,
      sortValue: (o) => o.sectionLabel,
      render: (o) => (
        <span className="font-bold text-ink-900">{o.sectionLabel}</span>
      ),
    },
    {
      key: 'course',
      header: 'Course',
      sortable: true,
      sortValue: (o) => courseMap.get(o.courseId)?.courseCode ?? '',
      render: (o) => courseMap.get(o.courseId)?.courseCode ?? '—',
    },
    {
      key: 'semester',
      header: 'Semester',
      sortable: true,
      sortValue: (o) => semesterMap.get(o.semesterId)?.semesterNumber ?? 0,
      render: (o) => semesterMap.get(o.semesterId)?.semesterName ?? '—',
    },
    {
      key: 'division',
      header: 'Division',
      sortable: true,
      sortValue: (o) => divisionMap.get(o.divisionId)?.divisionCode ?? '',
      render: (o) => divisionMap.get(o.divisionId)?.divisionName ?? '—',
    },
    {
      key: 'subject',
      header: 'Subject',
      sortable: true,
      sortValue: (o) => subjectMap.get(o.subjectId)?.subjectName ?? '',
      render: (o) => {
        const subj = subjectMap.get(o.subjectId);
        return subj ? (
          <div className="flex items-center gap-2 min-w-[200px]">
            <span className="font-bold text-ink-900">{subj.subjectCode}</span>
            <span className="text-ink-700 truncate">{subj.subjectName}</span>
            <Badge variant={subj.subjectCategory === 'core' ? 'outline' : 'primary'}>
              {subj.subjectCategory.toUpperCase()}
            </Badge>
          </div>
        ) : (
          '—'
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (o) => o.status,
      render: (o) => (
        <StatusChip
          label={o.status === 'ACTIVE' ? 'Active' : 'Inactive'}
          status={o.status === 'ACTIVE' ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  const pastYearColumns: DataTableColumn<AcademicYear>[] = [
    {
      key: 'yearLabel',
      header: 'Academic Year',
      sortable: true,
      sortValue: (y) => y.yearLabel,
      render: (y) => <span className="font-bold text-ink-900">{y.yearLabel}</span>,
    },
    {
      key: 'dates',
      header: 'Session Duration',
      render: (y) => `${formatDate(y.startDate)} — ${formatDate(y.endDate)}`,
    },
    {
      key: 'status',
      header: 'Status',
      render: () => <StatusChip label="Archived (Read-only)" status="archived" />,
    },
  ];

  if (yearsError) {
    return (
      <ErrorState
        title="Unable to load Academic Years"
        message={
          yearsErrObj instanceof Error ? yearsErrObj.message : 'Please try again.'
        }
        onRetry={() => refetchYears()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic Year & Offerings"
        subtitle="Manage the active academic session, review archived years, and configure subject offerings per division."
        breadcrumbs={[{ label: 'Academic Setup' }, { label: 'Academic Year & Offerings' }]}
      />

      {isReadOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[14px] bg-[#FEF3DA] border border-[#F5D692] text-[#8B5900] text-[13px]">
          <div className="flex items-center gap-2 font-bold">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Viewing archived Academic Year {selectedYear.yearLabel}. Adding or removing offerings is disabled.
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={returnToCurrentYear}>
            Switch to current year
          </Button>
        </div>
      )}

      {/* Top Card: Current Academic Year */}
      <Card>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="h-12 w-12 rounded-[14px] bg-[#FFF7EA] text-primary-600 flex items-center justify-center shrink-0">
              <Calendar className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-[20px] font-extrabold text-ink-900">
                  {currentAcademicYear
                    ? `Current Academic Year: ${currentAcademicYear.yearLabel}`
                    : 'No Active Current Academic Year'}
                </h2>
                {currentAcademicYear ? (
                  <StatusChip label="Current" status="current" />
                ) : (
                  <StatusChip label="Setup Required" status="warning" />
                )}
              </div>
              {currentAcademicYear ? (
                <p className="text-[13px] text-ink-500 mt-1">
                  Session window: {formatDate(currentAcademicYear.startDate)} to{' '}
                  {formatDate(currentAcademicYear.endDate)} · Only one current academic year may be active at a time.
                </p>
              ) : (
                <p className="text-[13px] text-ink-500 mt-1">
                  Create the current academic year ({CURRENT_CALENDAR_YEAR}) to enable offerings, student enrolments, and marks entry.
                </p>
              )}
            </div>
          </div>

          {!currentAcademicYear && isSuperAdmin && (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setYearModalOpen(true)}
            >
              Create current academic year
            </Button>
          )}
          {!currentAcademicYear && !isSuperAdmin && (
            <span className="text-[12px] text-ink-500">
              Only the Super Admin can create the current academic year.
            </span>
          )}
        </div>
      </Card>

      {/* Offerings Builder */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#ECECEC]">
          <div>
            <h2 className="text-[17px] font-bold text-ink-900">
              Subject Offerings Builder ({selectedYear.yearLabel})
            </h2>
            <p className="text-[13px] text-ink-500 mt-0.5">
              Map subjects to a course, semester, and division for {selectedYear.yearLabel}. Duplicate offerings are prevented automatically.
            </p>
          </div>
          <Badge variant="outline">
            {offerings.length} offerings configured
          </Badge>
        </div>

        {noSubjectsAtAll ? (
          <div className="pt-4">
            <EmptyState
              icon={<Layers className="h-6 w-6 text-primary-600" />}
              title="No subjects configured yet"
              description="Add subjects in Institution Masters before building academic offerings."
              actionLabel="Add subjects in Institution Masters"
              onAction={() => navigate('/masters?tab=subjects')}
            />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4">
              <Select
                label="Course"
                placeholder="Select course"
                disabled={isReadOnly || mastersLoading}
                value={builderCourseId ? String(builderCourseId) : ''}
                onChange={(e) => {
                  const cid = Number(e.target.value) || 0;
                  setBuilderCourseId(cid);
                  setBuilderSemesterId(0);
                  setBuilderDivisionId(0);
                  setBuilderSubjectId(0);
                }}
                options={activeCourses.map((c) => ({
                  value: String(c.id),
                  label: `${c.courseCode} — ${c.courseName}`,
                }))}
              />
              <Select
                label="Semester"
                placeholder={builderCourseId ? 'Select semester' : 'Select course first'}
                disabled={isReadOnly || !builderCourseId}
                value={builderSemesterId ? String(builderSemesterId) : ''}
                onChange={(e) => {
                  const sid = Number(e.target.value) || 0;
                  setBuilderSemesterId(sid);
                  setBuilderDivisionId(0);
                }}
                options={builderSemesters.map((s) => ({
                  value: String(s.id),
                  label: s.semesterName,
                }))}
              />
              <Select
                label="Division"
                placeholder={builderSemesterId ? 'Select division' : 'Select semester first'}
                disabled={isReadOnly || !builderSemesterId}
                value={builderDivisionId ? String(builderDivisionId) : ''}
                onChange={(e) => setBuilderDivisionId(Number(e.target.value) || 0)}
                options={builderDivisions.map((d) => ({
                  value: String(d.id),
                  label: d.divisionName,
                }))}
              />
              {noSubjectsForSelectedCourse ? (
                <div className="space-y-1.5">
                  <span className="block text-[13px] font-bold text-ink-900">
                    Subject
                  </span>
                  <div className="p-2.5 rounded-[10px] border border-amber-300 bg-amber-50 text-[12px] text-amber-950 space-y-1.5">
                    <p>No subjects for this course.</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => navigate('/masters?tab=subjects')}
                    >
                      Add subjects in Institution Masters
                    </Button>
                  </div>
                </div>
              ) : (
                <Select
                  label="Subject"
                  placeholder={builderCourseId ? 'Select subject' : 'Select course first'}
                  disabled={isReadOnly || !builderCourseId}
                  value={builderSubjectId ? String(builderSubjectId) : ''}
                  onChange={(e) => setBuilderSubjectId(Number(e.target.value) || 0)}
                  options={builderSubjects.map((s) => ({
                    value: String(s.id),
                    label: `${s.subjectCode} — ${s.subjectName} (${s.subjectCategory})`,
                  }))}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4">
              <Button
                variant="secondary"
                leftIcon={<ListPlus className="h-4 w-4" />}
                disabled={
                  isReadOnly ||
                  !builderCourseId ||
                  !builderSemesterId ||
                  !builderDivisionId ||
                  noSubjectsForSelectedCourse
                }
                loading={bulkCoreMutation.isPending}
                onClick={() => bulkCoreMutation.mutate()}
              >
                Add all core subjects for this semester and division
              </Button>
              <Button
                leftIcon={<Plus className="h-4 w-4" />}
                disabled={
                  isReadOnly ||
                  !builderCourseId ||
                  !builderSemesterId ||
                  !builderDivisionId ||
                  !builderSubjectId
                }
                loading={createOfferingMutation.isPending}
                onClick={() => createOfferingMutation.mutate()}
              >
                Add offering
              </Button>
            </div>
          </>
        )}
      </Card>

      {/* Offerings Table */}
      <DataTable
        data={filteredOfferings}
        columns={offeringColumns}
        rowKey={(o) => o.id}
        loading={offeringsLoading || mastersLoading}
        emptyTitle="No subject offerings in this view"
        emptyDescription="Use the offerings builder above to map subjects to divisions."
        toolbar={
          <div className="flex flex-wrap items-center gap-2.5 w-full">
            <div className="relative w-full sm:w-64">
              <Search className="h-4 w-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search offering or subject..."
                className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
            <div className="w-40">
              <Select
                placeholder="All courses"
                value={filterCourseId}
                onChange={(e) => setFilterCourseId(e.target.value)}
                options={activeCourses.map((c) => ({
                  value: String(c.id),
                  label: c.courseCode,
                }))}
              />
            </div>
            <div className="w-36">
              <Select
                placeholder="All statuses"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                options={[
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'INACTIVE', label: 'Inactive' },
                ]}
              />
            </div>
          </div>
        }
        rowActions={(o) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={isReadOnly}
              onClick={() => setToggleTarget(o)}
            >
              {o.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<Trash2 className="h-3.5 w-3.5 text-danger" />}
              disabled={isReadOnly}
              onClick={() => setRemoveTarget(o)}
            >
              Remove
            </Button>
          </div>
        )}
      />

      {/* Past Academic Years */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Layers className="h-4 w-4 text-ink-500" />
          <h3 className="text-[16px] font-bold text-ink-900">
            Past Academic Years (Read-Only Archives)
          </h3>
        </div>
        <DataTable
          data={pastAcademicYears}
          columns={pastYearColumns}
          rowKey={(y) => y.id}
          loading={yearsLoading}
          showColumnToggle={false}
          pageSize={10}
          emptyTitle="No archived academic years"
          rowActions={(y) => (
            <Button
              size="sm"
              variant={selectedYear.id === y.id ? 'primary' : 'secondary'}
              onClick={() => {
                setAcademicYear(y.id);
                refetchOfferings();
              }}
            >
              {selectedYear.id === y.id ? 'Viewing archive' : 'Inspect archive'}
            </Button>
          )}
        />
      </div>

      {/* Create Current Academic Year Modal */}
      <Modal
        open={yearModalOpen}
        onClose={() => setYearModalOpen(false)}
        title="Create Current Academic Year"
        subtitle={`Only the current calendar year (${CURRENT_CALENDAR_YEAR}) can be created. Future academic years are blocked.`}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setYearModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              loading={createYearMutation.isPending}
              onClick={yearForm.handleSubmit((vals) =>
                createYearMutation.mutate(vals)
              )}
            >
              Create academic year
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <Input
            label="Academic Year Label"
            required
            placeholder={`${CURRENT_CALENDAR_YEAR}–${String((CURRENT_CALENDAR_YEAR + 1) % 100).padStart(2, '0')}`}
            error={yearForm.formState.errors.yearLabel?.message}
            {...yearForm.register('yearLabel')}
          />
          <DatePicker
            label="Start Date"
            required
            max={`${CURRENT_CALENDAR_YEAR}-12-31`}
            error={yearForm.formState.errors.startDate?.message}
            {...yearForm.register('startDate')}
          />
          <DatePicker
            label="End Date"
            required
            error={yearForm.formState.errors.endDate?.message}
            {...yearForm.register('endDate')}
          />
        </form>
      </Modal>

      {/* Toggle Offering Status Confirm */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => {
          if (toggleTarget) {
            toggleOfferingMutation.mutate(toggleTarget.id);
          }
        }}
        title={
          toggleTarget?.status === 'ACTIVE'
            ? `Deactivate offering ${toggleTarget.sectionLabel}?`
            : `Activate offering ${toggleTarget?.sectionLabel}?`
        }
        description={
          toggleTarget?.status === 'ACTIVE'
            ? 'Inactive offerings are hidden from new marks entry and faculty allocations while preserving existing marks.'
            : 'Restores this offering to active status for faculty allocations and marks entry.'
        }
        confirmLabel={
          toggleTarget?.status === 'ACTIVE' ? 'Deactivate' : 'Activate'
        }
        variant={toggleTarget?.status === 'ACTIVE' ? 'danger' : 'primary'}
        loading={toggleOfferingMutation.isPending}
      />

      {/* Remove Offering Confirm */}
      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) {
            removeOfferingMutation.mutate(removeTarget.id);
          }
        }}
        title={`Remove offering ${removeTarget?.sectionLabel ?? ''}?`}
        description="Removes this offering from the selected academic year. Offerings with existing marks entries or submitted batches cannot be deleted and must be deactivated instead."
        confirmLabel="Remove offering"
        variant="danger"
        loading={removeOfferingMutation.isPending}
      />
    </div>
  );
};
