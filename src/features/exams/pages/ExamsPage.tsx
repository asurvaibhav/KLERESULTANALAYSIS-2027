import React, { useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarRange,
  CheckCircle2,
  Copy,
  Lock,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Save,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DatePicker,
  ErrorState,
  Input,
  Modal,
  Select,
  Skeleton,
  StatusChip,
  Switch,
  type DataTableColumn,
} from '@/src/components/ui';
import { usePermission } from '@/src/hooks/usePermission';
import { useReadOnly } from '@/src/hooks/useReadOnly';
import {
  formatDefaultExamName,
  formatTermLabel,
  getSemestersForTerm,
  semesterTerm,
} from '@/src/lib/academic';
import { formatDate } from '@/src/lib/format';
import { api } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';
import type {
  AbsentHandling,
  AcademicOffering,
  AssessmentConfig,
  ExamInstance,
  SemesterTerm,
} from '@/src/types';

const examSchema = z
  .object({
    courseId: z.number().int().min(1, 'Select a course.'),
    semesterTerm: z.enum(['ODD', 'EVEN'], {
      message: 'Select a semester term.',
    }),
    examTypeId: z.number().int().min(1, 'Select an exam type.'),
    examName: z
      .string()
      .trim()
      .min(2, 'Exam name is required.')
      .max(100, 'Exam name cannot exceed 100 characters.'),
    examSequence: z
      .number()
      .int('Sequence must be a whole number.')
      .min(1, 'Sequence must be at least 1.')
      .max(20, 'Sequence cannot exceed 20.'),
    startDate: z.string().min(1, 'Start date is required.'),
    endDate: z.string().min(1, 'End date is required.'),
  })
  .refine((v) => v.endDate >= v.startDate, {
    path: ['endDate'],
    message: 'End date must be on or after the start date.',
  });

type ExamFormValues = z.infer<typeof examSchema>;

interface ConfigDraftRow {
  existingConfigId?: number;
  offering: AcademicOffering;
  subjectCode: string;
  subjectName: string;
  subjectCategory: string;
  divisionName: string;
  maxMarks: number;
  passingMarks: number;
  weightage: number;
  allowDecimal: boolean;
  absentHandling: AbsentHandling;
  isActive: boolean;
}

const STATUS_DISPLAY: Record<
  ExamInstance['status'],
  { label: string; chipStatus: string }
> = {
  SCHEDULED: { label: 'Scheduled', chipStatus: 'scheduled' },
  OPEN: { label: 'Ongoing', chipStatus: 'open' },
  COMPLETED: { label: 'Completed', chipStatus: 'completed' },
};

export const ExamsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);
  const { user, hasPermission } = usePermission();
  const { isReadOnly, selectedYear, currentYear, returnToCurrentYear } =
    useReadOnly();
  const availableYears = useFilterStore((s) => s.availableYears);
  const setAvailableYears = useFilterStore((s) => s.setAvailableYears);
  const setAcademicYear = useFilterStore((s) => s.setAcademicYear);

  // Filters
  const [courseFilter, setCourseFilter] = useState<number | null>(null);
  const [termFilter, setTermFilter] = useState<'' | SemesterTerm>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Selected Exam for Assessment Config grid
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);

  // Create/Edit Exam Modal
  const [examModal, setExamModal] = useState<{
    open: boolean;
    editing: ExamInstance | null;
  }>({ open: false, editing: null });
  const [examNameEditedManually, setExamNameEditedManually] = useState(false);

  // Row status dropdown menu & ConfirmDialog
  const [openMenuExamId, setOpenMenuExamId] = useState<number | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<{
    exam: ExamInstance;
    nextStatus: ExamInstance['status'];
  } | null>(null);

  // Inline Assessment Config drafts
  const [configDrafts, setConfigDrafts] = useState<ConfigDraftRow[]>([]);
  const [draftDirty, setDraftDirty] = useState(false);

  const canCreate = !isReadOnly && hasPermission('EXAM_CREATE');
  const canEdit = !isReadOnly && hasPermission('EXAM_EDIT');

  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(e.target as Node)
      ) {
        setOpenMenuExamId(null);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const { data: academicYears = availableYears } = useQuery({
    queryKey: ['academicYears'],
    queryFn: async () => {
      const years = await api.getAcademicYears();
      setAvailableYears(years);
      return years;
    },
  });

  const {
    data: exams = [],
    isLoading: loadingExams,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['exams', selectedYear.id, user?.id],
    queryFn: () => api.getExams(selectedYear.id, user),
  });

  const { data: offerings = [] } = useQuery({
    queryKey: ['offerings', selectedYear.id, user?.id],
    queryFn: () => api.getOfferings(selectedYear.id, user),
  });

  const { data: assessmentConfigs = [] } = useQuery({
    queryKey: ['assessmentConfigs', selectedYear.id, user?.id],
    queryFn: () => api.getAssessmentConfigs(selectedYear.id, user),
  });

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) ?? null,
    [exams, selectedExamId]
  );

  // Reset selected exam if year switches away
  useEffect(() => {
    if (selectedExamId && !exams.some((e) => e.id === selectedExamId)) {
      setSelectedExamId(null);
    }
  }, [exams, selectedExamId]);

  const { data: lockStatus, isLoading: loadingLock } = useQuery({
    queryKey: ['exam-marks-lock', selectedExamId, user?.id],
    queryFn: () => api.getExamMarksLockStatus(selectedExamId!, user),
    enabled: Boolean(selectedExamId),
  });

  // Lookup maps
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
  const examTypeMap = useMemo(
    () => new Map((masters?.examTypes ?? []).map((t) => [t.id, t])),
    [masters?.examTypes]
  );

  const scopedCourses = useMemo(
    () =>
      scopeService.filterByCourse(
        user,
        (masters?.courses ?? []).filter((c) => c.isActive),
        (c) => c.id
      ),
    [masters?.courses, user]
  );

  const isSingleCourseAdmin = useMemo(() => {
    if (scopeService.isSuperAdmin(user)) return false;
    const allowed = scopeService.getAllowedCourseIds(user);
    return (
      Boolean(user?.roles.includes('COLLEGE_ADMIN')) &&
      Array.isArray(allowed) &&
      allowed.length === 1
    );
  }, [user]);

  useEffect(() => {
    if (isSingleCourseAdmin && scopedCourses.length === 1) {
      if (courseFilter !== scopedCourses[0].id) {
        setCourseFilter(scopedCourses[0].id);
      }
    } else if (
      courseFilter !== null &&
      scopedCourses.length > 0 &&
      !scopedCourses.some((c) => c.id === courseFilter)
    ) {
      setCourseFilter(null);
    }
  }, [isSingleCourseAdmin, scopedCourses, courseFilter]);

  const orderedExamTypes = useMemo(() => {
    return [...(masters?.examTypes ?? [])]
      .filter((t) => t.isActive)
      .sort((a, b) => {
        if (a.category === 'MAKEUP' && b.category !== 'MAKEUP') return 1;
        if (a.category !== 'MAKEUP' && b.category === 'MAKEUP') return -1;
        return a.defaultSequence - b.defaultSequence;
      });
  }, [masters?.examTypes]);

  // Config coverage counts per exam (only offerings whose semester parity matches exam.semesterTerm)
  const examCoverageMap = useMemo(() => {
    const map = new Map<number, { configured: number; totalOfferings: number }>();
    for (const ex of exams) {
      const matchingOfferings = offerings.filter((o) => {
        if (
          o.academicYearId !== ex.academicYearId ||
          o.courseId !== ex.courseId ||
          o.status !== 'ACTIVE'
        ) {
          return false;
        }
        const sem = semesterMap.get(o.semesterId);
        return sem ? semesterTerm(sem.semesterNumber) === ex.semesterTerm : false;
      });
      const offeringIdSet = new Set(matchingOfferings.map((o) => o.id));
      const configured = assessmentConfigs.filter(
        (c) => c.examId === ex.id && offeringIdSet.has(c.offeringId)
      ).length;
      map.set(ex.id, {
        configured,
        totalOfferings: matchingOfferings.length,
      });
    }
    return map;
  }, [exams, offerings, assessmentConfigs, semesterMap]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exams
      .filter((ex) => {
        if (courseFilter && ex.courseId !== courseFilter) return false;
        if (termFilter && ex.semesterTerm !== termFilter) return false;
        if (statusFilter && ex.status !== statusFilter) return false;
        if (q) {
          const crs = courseMap.get(ex.courseId);
          const et = examTypeMap.get(ex.examTypeId);
          const termText = formatTermLabel(ex.semesterTerm);
          const hay = `${ex.examName} ${crs?.courseCode ?? ''} ${crs?.courseName ?? ''} ${termText} ${ex.semesterTerm} ${et?.examTypeName ?? ''} ${et?.examTypeCode ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.courseId !== b.courseId) return a.courseId - b.courseId;
        if (a.semesterTerm !== b.semesterTerm) return a.semesterTerm.localeCompare(b.semesterTerm);
        return a.examSequence - b.examSequence;
      });
  }, [
    exams,
    courseFilter,
    termFilter,
    statusFilter,
    searchQuery,
    courseMap,
    examTypeMap,
  ]);

  // Build Assessment Config Drafts whenever selectedExam changes
  useEffect(() => {
    if (!selectedExam) {
      setConfigDrafts([]);
      setDraftDirty(false);
      return;
    }

    const existingForExam = assessmentConfigs.filter(
      (c) => c.examId === selectedExam.id
    );
    const cfgByOffering = new Map<number, AssessmentConfig>(
      existingForExam.map((c) => [c.offeringId, c])
    );

    const matchingOfferings = offerings
      .filter((o) => {
        if (
          o.academicYearId !== selectedExam.academicYearId ||
          o.courseId !== selectedExam.courseId
        ) {
          return false;
        }
        const sem = semesterMap.get(o.semesterId);
        const sameTerm = sem
          ? semesterTerm(sem.semesterNumber) === selectedExam.semesterTerm
          : false;
        return sameTerm && (o.status === 'ACTIVE' || cfgByOffering.has(o.id));
      })
      .sort((a, b) => a.sectionLabel.localeCompare(b.sectionLabel));

    const examType = examTypeMap.get(selectedExam.examTypeId);
    const isEndSem = examType?.category === 'END_SEMESTER';

    const rows: ConfigDraftRow[] = matchingOfferings.map((off) => {
      const existing = cfgByOffering.get(off.id);
      const subj = subjectMap.get(off.subjectId);
      const div = divisionMap.get(off.divisionId);
      const sem = semesterMap.get(off.semesterId);
      return {
        existingConfigId: existing?.id,
        offering: off,
        subjectCode: subj?.subjectCode ?? '—',
        subjectName: subj?.subjectName ?? 'Unknown Subject',
        subjectCategory: subj?.subjectCategory ?? 'core',
        divisionName: sem ? `${sem.semesterName} · ${div?.divisionName ?? '—'}` : (div?.divisionName ?? '—'),
        maxMarks: existing?.maxMarks ?? (isEndSem ? 100 : 25),
        passingMarks: existing?.passingMarks ?? (isEndSem ? 40 : 10),
        weightage: existing?.weightage ?? (isEndSem ? 60 : 20),
        allowDecimal: existing?.allowDecimal ?? false,
        absentHandling: existing?.absentHandling ?? 'EXCLUDE_APPEARED',
        isActive: existing?.isActive ?? true,
      };
    });

    setConfigDrafts(rows);
    setDraftDirty(false);
  }, [
    selectedExam,
    offerings,
    assessmentConfigs,
    subjectMap,
    divisionMap,
    semesterMap,
    examTypeMap,
  ]);

  // Create / Edit Exam Form
  const examForm = useForm<ExamFormValues>({
    resolver: zodResolver(examSchema),
    defaultValues: {
      courseId: 0,
      semesterTerm: 'ODD',
      examTypeId: 0,
      examName: '',
      examSequence: 1,
      startDate: '',
      endDate: '',
    },
  });

  const modalCourseId = examForm.watch('courseId');
  const modalTerm = examForm.watch('semesterTerm');
  const modalExamTypeId = examForm.watch('examTypeId');
  const coveredSemesters = useMemo(() => {
    const crs = courseMap.get(modalCourseId);
    const duration = crs?.durationSemesters ?? 6;
    return getSemestersForTerm(duration, modalTerm);
  }, [courseMap, modalCourseId, modalTerm]);

  useEffect(() => {
    if (!examModal.open) return;
    const editing = examModal.editing;
    if (editing) {
      setExamNameEditedManually(true);
      examForm.reset({
        courseId: editing.courseId,
        semesterTerm: editing.semesterTerm,
        examTypeId: editing.examTypeId,
        examName: editing.examName,
        examSequence: editing.examSequence,
        startDate: editing.startDate,
        endDate: editing.endDate,
      });
    } else {
      setExamNameEditedManually(false);
      const defCourse = courseFilter ?? scopedCourses[0]?.id ?? 0;
      const defTerm: SemesterTerm = termFilter || 'ODD';
      const firstType = orderedExamTypes[0];
      const today = new Date().toISOString().slice(0, 10);

      examForm.reset({
        courseId: defCourse,
        semesterTerm: defTerm,
        examTypeId: firstType?.id ?? 0,
        examName: firstType
          ? formatDefaultExamName(firstType.examTypeName, defTerm, selectedYear.yearLabel)
          : '',
        examSequence: firstType?.defaultSequence ?? 1,
        startDate: today,
        endDate: today,
      });
    }
  }, [
    examModal,
    examForm,
    courseFilter,
    termFilter,
    scopedCourses,
    orderedExamTypes,
    selectedYear.yearLabel,
  ]);

  // Auto-update exam name when creating and user has not manually edited name
  useEffect(() => {
    if (!examModal.open || examModal.editing || examNameEditedManually) return;
    const et = examTypeMap.get(modalExamTypeId);
    if (!et) return;
    examForm.setValue(
      'examName',
      formatDefaultExamName(et.examTypeName, modalTerm, selectedYear.yearLabel),
      { shouldValidate: false }
    );
  }, [
    examModal,
    examNameEditedManually,
    modalExamTypeId,
    modalTerm,
    selectedYear.yearLabel,
    examTypeMap,
    examForm,
  ]);

  const saveExamMutation = useMutation({
    mutationFn: (vals: ExamFormValues) =>
      api.saveExam(
        {
          id: examModal.editing?.id,
          academicYearId: selectedYear.id,
          courseId: vals.courseId,
          semesterTerm: vals.semesterTerm,
          examTypeId: vals.examTypeId,
          examName: vals.examName,
          examSequence: vals.examSequence,
          startDate: vals.startDate,
          endDate: vals.endDate,
          status: examModal.editing?.status ?? 'SCHEDULED',
        },
        user
      ),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['exams'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      setExamModal({ open: false, editing: null });
      addToast({
        title: examModal.editing
          ? `Updated exam "${saved.examName}"`
          : `Created exam "${saved.examName}"`,
        description: `Sequence #${saved.examSequence} · Status: ${STATUS_DISPLAY[saved.status].label}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save exam',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({
      examId,
      nextStatus,
    }: {
      examId: number;
      nextStatus: ExamInstance['status'];
    }) => api.updateExamStatus(examId, nextStatus, user),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['exams'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      setStatusConfirm(null);
      addToast({
        title: `Exam marked as ${STATUS_DISPLAY[updated.status].label}`,
        description: updated.examName,
        variant: 'success',
      });
    },
    onError: (err) => {
      setStatusConfirm(null);
      addToast({
        title: 'Status transition failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  // Config grid validation
  const rowValidationErrors = useMemo(() => {
    const errs = new Map<number, string>();
    for (const row of configDrafts) {
      if (!Number.isFinite(row.maxMarks) || row.maxMarks <= 0) {
        errs.set(row.offering.id, 'Max marks must be greater than 0.');
      } else if (
        !Number.isFinite(row.passingMarks) ||
        row.passingMarks < 0 ||
        row.passingMarks > row.maxMarks
      ) {
        errs.set(
          row.offering.id,
          `Passing marks must be between 0 and ${row.maxMarks}.`
        );
      } else if (
        !Number.isFinite(row.weightage) ||
        row.weightage < 0 ||
        row.weightage > 100
      ) {
        errs.set(row.offering.id, 'Weightage must be between 0 and 100%.');
      }
    }
    return errs;
  }, [configDrafts]);

  const updateDraftRow = (
    offeringId: number,
    patch: Partial<ConfigDraftRow>
  ) => {
    setConfigDrafts((prev) =>
      prev.map((row) =>
        row.offering.id === offeringId ? { ...row, ...patch } : row
      )
    );
    setDraftDirty(true);
  };

  const copyConfigToAll = (sourceRow?: ConfigDraftRow) => {
    const source = sourceRow ?? configDrafts[0];
    if (!source) return;
    setConfigDrafts((prev) =>
      prev.map((row) => ({
        ...row,
        maxMarks: source.maxMarks,
        passingMarks: source.passingMarks,
        weightage: source.weightage,
        allowDecimal: source.allowDecimal,
        absentHandling: source.absentHandling,
      }))
    );
    setDraftDirty(true);
    addToast({
      title: 'Configuration copied to all offerings',
      description: `Applied Max ${source.maxMarks} / Pass ${source.passingMarks} (${source.weightage}%) across ${configDrafts.length} rows. Click Save to apply.`,
      variant: 'info',
    });
  };

  const saveConfigsMutation = useMutation({
    mutationFn: () => {
      if (!selectedExam) throw new Error('No exam selected.');
      return api.saveAssessmentConfigsBatch(
        selectedExam.id,
        configDrafts.map((row) => ({
          id: row.existingConfigId,
          offeringId: row.offering.id,
          examId: selectedExam.id,
          maxMarks: row.maxMarks,
          passingMarks: row.passingMarks,
          weightage: row.weightage,
          allowDecimal: row.allowDecimal,
          absentHandling: row.absentHandling,
          isActive: row.isActive,
        })),
        user
      );
    },
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['assessmentConfigs'] });
      queryClient.invalidateQueries({ queryKey: ['exam-marks-lock'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      setDraftDirty(false);
      addToast({
        title: 'Assessment configurations saved',
        description: `Saved rules for ${saved.length} subject offering(s).`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Failed to save assessment configurations',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const isConfigLocked = Boolean(
    isReadOnly || lockStatus?.locked || selectedExam?.status === 'COMPLETED'
  );

  const columns: DataTableColumn<ExamInstance>[] = [
    {
      key: 'year',
      header: 'Year',
      render: (ex) => (
        <span className="text-[13px] font-bold text-ink-700 tabular-nums">
          {academicYears.find((y) => y.id === ex.academicYearId)?.yearLabel ??
            selectedYear.yearLabel}
        </span>
      ),
    },
    {
      key: 'courseTerm',
      header: 'Course & Term',
      sortable: true,
      sortValue: (ex) =>
        `${courseMap.get(ex.courseId)?.courseCode ?? ''} ${ex.semesterTerm}`,
      render: (ex) => {
        const crs = courseMap.get(ex.courseId);
        const sems = getSemestersForTerm(crs?.durationSemesters ?? 6, ex.semesterTerm);
        return (
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-ink-900">
                {crs?.courseCode ?? '—'}
              </span>
              <Badge variant={ex.semesterTerm === 'ODD' ? 'primary' : 'outline'}>
                {ex.semesterTerm === 'ODD' ? 'Odd' : 'Even'}
              </Badge>
            </div>
            <p className="text-[12px] text-ink-500 truncate max-w-[220px]">
              Semesters {sems.join(', ')}
            </p>
          </div>
        );
      },
    },
    {
      key: 'examType',
      header: 'Exam Type',
      sortable: true,
      sortValue: (ex) => examTypeMap.get(ex.examTypeId)?.examTypeName ?? '',
      render: (ex) => {
        const et = examTypeMap.get(ex.examTypeId);
        return (
          <div className="flex items-center gap-1.5">
            <Badge
              variant={
                et?.category === 'END_SEMESTER'
                  ? 'primary'
                  : et?.category === 'MAKEUP'
                  ? 'outline'
                  : 'default'
              }
              className={
                et?.category === 'MAKEUP'
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : undefined
              }
            >
              {et?.examTypeCode ?? 'EXAM'}
            </Badge>
            <span className="text-[13px] text-ink-700">
              {et?.examTypeName}
            </span>
          </div>
        );
      },
    },
    {
      key: 'examName',
      header: 'Exam Name',
      sortable: true,
      sortValue: (ex) => ex.examName,
      render: (ex) => (
        <span className="font-bold text-ink-900">{ex.examName}</span>
      ),
    },
    {
      key: 'sequence',
      header: 'Seq',
      align: 'center',
      sortable: true,
      sortValue: (ex) => ex.examSequence,
      render: (ex) => (
        <span className="font-bold tabular-nums text-ink-700">
          #{ex.examSequence}
        </span>
      ),
    },
    {
      key: 'dates',
      header: 'Schedule',
      sortable: true,
      sortValue: (ex) => ex.startDate,
      render: (ex) => (
        <span className="text-[13px] text-ink-700 tabular-nums whitespace-nowrap">
          {formatDate(ex.startDate)} – {formatDate(ex.endDate)}
        </span>
      ),
    },
    {
      key: 'coverage',
      header: 'Offerings Configured',
      align: 'center',
      render: (ex) => {
        const cov = examCoverageMap.get(ex.id) ?? {
          configured: 0,
          totalOfferings: 0,
        };
        return (
          <StatusChip
            tone={
              cov.totalOfferings > 0 && cov.configured >= cov.totalOfferings
                ? 'success'
                : cov.configured > 0
                ? 'warning'
                : 'neutral'
            }
            label={`${cov.configured} / ${cov.totalOfferings}`}
          />
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (ex) => ex.status,
      render: (ex) => {
        const disp = STATUS_DISPLAY[ex.status];
        return <StatusChip label={disp.label} status={disp.chipStatus} />;
      },
    },
  ];

  const hasFilters = Boolean(
    courseFilter || termFilter || statusFilter || searchQuery.trim()
  );

  // Selected exam detail view: Assessment Configuration Grid
  if (selectedExam) {
    const crs = courseMap.get(selectedExam.courseId);
    const coveredSems = getSemestersForTerm(
      crs?.durationSemesters ?? 6,
      selectedExam.semesterTerm
    );
    const et = examTypeMap.get(selectedExam.examTypeId);
    const disp = STATUS_DISPLAY[selectedExam.status];

    return (
      <div className="space-y-6">
        <PageHeader
          title={`Assessment Config — ${selectedExam.examName}`}
          subtitle={`${selectedYear.yearLabel} · ${crs?.courseCode ?? ''} ${formatTermLabel(selectedExam.semesterTerm)} (Sem ${coveredSems.join(', ')}) · ${et?.examTypeName ?? ''} (Seq #${selectedExam.examSequence})`}
          breadcrumbs={[
            { label: 'Dashboard', to: '/dashboard' },
            { label: 'Exam Setup' },
            { label: selectedExam.examName },
          ]}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                leftIcon={<ArrowLeft className="h-4 w-4" />}
                onClick={() => setSelectedExamId(null)}
              >
                Back to Exams
              </Button>
              {!isConfigLocked && configDrafts.length > 0 && (
                <>
                  <Button
                    variant="secondary"
                    leftIcon={<Copy className="h-4 w-4" />}
                    onClick={() => copyConfigToAll()}
                  >
                    Copy config to all subjects
                  </Button>
                  <Button
                    leftIcon={<Save className="h-4 w-4" />}
                    loading={saveConfigsMutation.isPending}
                    disabled={rowValidationErrors.size > 0}
                    onClick={() => saveConfigsMutation.mutate()}
                  >
                    Save Configurations
                  </Button>
                </>
              )}
            </div>
          }
        />

        {/* Exam Metadata Banner */}
        <Card className="p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-[13px]">
            <div className="flex items-center gap-2 text-ink-700">
              <CalendarRange className="h-4 w-4 text-primary-600" />
              <span className="font-bold text-ink-900">
                {formatDate(selectedExam.startDate)} –{' '}
                {formatDate(selectedExam.endDate)}
              </span>
            </div>
            <span className="text-ink-300">|</span>
            <span className="text-ink-700">
              Offerings in cohort:{' '}
              <strong className="text-ink-900">{configDrafts.length}</strong>
            </span>
            <StatusChip label={disp.label} status={disp.chipStatus} />
          </div>
          {draftDirty && !isConfigLocked && (
            <StatusChip tone="warning" label="Unsaved changes" />
          )}
        </Card>

        {loadingLock ? (
          <Skeleton className="h-14 w-full rounded-[14px]" />
        ) : lockStatus?.locked ? (
          <Card className="p-4 border-[#F5C6C6] bg-[#FFF5F5] flex items-start gap-3">
            <Lock className="h-5 w-5 text-[#AE2E2E] shrink-0 mt-0.5" />
            <div>
              <p className="text-[14px] font-bold text-[#AE2E2E]">
                Assessment Configurations Locked
              </p>
              <p className="text-[13px] text-[#AE2E2E]/90 mt-0.5">
                {lockStatus.reason} Max marks, passing marks, weightage, and
                decimal settings cannot be modified once marks exist for this
                exam.
              </p>
            </div>
          </Card>
        ) : isReadOnly ? (
          <Card className="p-4 border-[#F5D89B] bg-[#FFFBEB] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[#A86D00]">
              <Lock className="h-4 w-4 shrink-0" />
              <span className="text-[13px] font-bold">
                Archived academic year {selectedYear.yearLabel} is read-only.
              </span>
            </div>
            <Button size="sm" variant="secondary" onClick={returnToCurrentYear}>
              Switch to {currentYear.yearLabel}
            </Button>
          </Card>
        ) : selectedExam.status === 'COMPLETED' ? (
          <Card className="p-4 border-[#ECECEC] bg-[#FAFAFA] flex items-center gap-2.5 text-ink-700">
            <Lock className="h-4 w-4 text-ink-500 shrink-0" />
            <span className="text-[13px] font-bold">
              This exam is marked Completed and its assessment rules are read-only.
            </span>
          </Card>
        ) : null}

        {/* Assessment Config Inline Editable Grid */}
        <Card className="overflow-hidden">
          {configDrafts.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <SlidersHorizontal className="h-8 w-8 text-ink-300 mx-auto" />
              <p className="text-[15px] font-bold text-ink-900">
                No Subject Offerings Found
              </p>
              <p className="text-[13px] text-ink-500 max-w-md mx-auto">
                No active subject offerings exist for {crs?.courseCode}{' '}
                {formatTermLabel(selectedExam.semesterTerm)} (Semesters {coveredSems.join(', ')}) in {selectedYear.yearLabel}. Add offerings in
                Academic Year &amp; Offerings first.
              </p>
            </div>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead className="bg-[#FAFAFA] border-b border-[#ECECEC]">
                  <tr>
                    <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                      Subject Offering
                    </th>
                    <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                      Division
                    </th>
                    <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 w-32">
                      Max Marks
                    </th>
                    <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 w-32">
                      Passing Marks
                    </th>
                    <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 w-32">
                      Weightage (%)
                    </th>
                    <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 text-center">
                      Allow Decimal
                    </th>
                    <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                      Absent Handling
                    </th>
                    {!isConfigLocked && (
                      <th className="px-4 h-12 text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 text-right">
                        Apply
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F0F2] text-[13px]">
                  {configDrafts.map((row) => {
                    const rowErr = rowValidationErrors.get(row.offering.id);
                    return (
                      <tr
                        key={row.offering.id}
                        className={
                          rowErr ? 'bg-[#FFF5F5]/60' : 'even:bg-[#FAFAFA]/50'
                        }
                      >
                        <td className="px-4 py-3 align-top">
                          <div className="min-w-[200px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-ink-900">
                                {row.subjectCode}
                              </span>
                              <Badge variant="default">
                                {row.subjectCategory}
                              </Badge>
                            </div>
                            <p className="text-[12px] text-ink-500 mt-0.5">
                              {row.subjectName}
                            </p>
                            {rowErr && (
                              <p className="text-[12px] font-bold text-[#AE2E2E] mt-1 flex items-center gap-1">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>{rowErr}</span>
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <span className="font-bold text-ink-900">
                            {row.divisionName}
                          </span>
                          <p className="text-[11px] text-ink-400">
                            {row.offering.sectionLabel}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <input
                            type="number"
                            min={1}
                            disabled={isConfigLocked}
                            value={row.maxMarks}
                            aria-label={`Max marks for ${row.subjectCode} ${row.divisionName}`}
                            onChange={(e) =>
                              updateDraftRow(row.offering.id, {
                                maxMarks: Number(e.target.value),
                              })
                            }
                            className="w-24 h-9 px-2.5 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] font-bold tabular-nums text-ink-900 disabled:bg-[#F4F4F5] disabled:text-ink-500"
                          />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <input
                            type="number"
                            min={0}
                            max={row.maxMarks}
                            disabled={isConfigLocked}
                            value={row.passingMarks}
                            aria-label={`Passing marks for ${row.subjectCode} ${row.divisionName}`}
                            onChange={(e) =>
                              updateDraftRow(row.offering.id, {
                                passingMarks: Number(e.target.value),
                              })
                            }
                            className="w-24 h-9 px-2.5 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] font-bold tabular-nums text-ink-900 disabled:bg-[#F4F4F5] disabled:text-ink-500"
                          />
                        </td>
                        <td className="px-4 py-3 align-top">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            disabled={isConfigLocked}
                            value={row.weightage}
                            aria-label={`Weightage for ${row.subjectCode} ${row.divisionName}`}
                            onChange={(e) =>
                              updateDraftRow(row.offering.id, {
                                weightage: Number(e.target.value),
                              })
                            }
                            className="w-24 h-9 px-2.5 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] font-bold tabular-nums text-ink-900 disabled:bg-[#F4F4F5] disabled:text-ink-500"
                          />
                        </td>
                        <td className="px-4 py-3 align-top text-center">
                          <div className="inline-flex justify-center pt-1">
                            <Switch
                              checked={row.allowDecimal}
                              disabled={isConfigLocked}
                              onChange={(val) =>
                                updateDraftRow(row.offering.id, {
                                  allowDecimal: val,
                                })
                              }
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top min-w-[205px]">
                          <Select
                            disabled={isConfigLocked}
                            value={row.absentHandling}
                            aria-label={`Absent handling for ${row.subjectCode} ${row.divisionName}`}
                            onChange={(e) =>
                              updateDraftRow(row.offering.id, {
                                absentHandling: e.target.value as AbsentHandling,
                              })
                            }
                            options={[
                              { value: 'EXCLUDE_APPEARED', label: 'Exclude from Appeared' },
                              { value: 'MARK_ABSENT', label: 'Mark Absent (0 in aggregate)' },
                            ]}
                          />
                        </td>
                        {!isConfigLocked && (
                          <td className="px-4 py-3 align-top text-right whitespace-nowrap">
                            <Button
                              size="sm"
                              variant="ghost"
                              leftIcon={<Copy className="h-3.5 w-3.5" />}
                              onClick={() => copyConfigToAll(row)}
                            >
                              Copy to all
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6" ref={menuContainerRef}>
      <PageHeader
        title="Exam Setup"
        subtitle={`Schedule examination instances, status lifecycle, and subject assessment rules for ${selectedYear.yearLabel}.`}
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Exam Setup' },
        ]}
        actions={
          canCreate && (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setExamModal({ open: true, editing: null })}
            >
              Create Exam
            </Button>
          )
        }
      />

      {isReadOnly && (
        <Card className="p-4 border-[#F5D89B] bg-[#FFFBEB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#A86D00]">
            <Lock className="h-4 w-4 shrink-0" />
            <span className="text-[13px] font-bold">
              Viewing archived academic year {selectedYear.yearLabel}. Exam schedules and assessment configurations are read-only.
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={returnToCurrentYear}>
            Switch to {currentYear.yearLabel}
          </Button>
        </Card>
      )}

      {/* Filter Bar */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Select
            label="Academic Year"
            value={String(selectedYear.id)}
            onChange={(e) => {
              setAcademicYear(Number(e.target.value));
              setTermFilter('');
            }}
            options={academicYears.map((y) => ({
              value: String(y.id),
              label: `${y.yearLabel}${y.isCurrent ? ' (Current)' : ' (Archived)'}`,
            }))}
          />
          <Select
            label="Course"
            disabled={isSingleCourseAdmin}
            placeholder={isSingleCourseAdmin ? undefined : 'All courses'}
            value={courseFilter ? String(courseFilter) : ''}
            onChange={(e) => {
              setCourseFilter(e.target.value ? Number(e.target.value) : null);
            }}
            options={scopedCourses.map((c) => ({
              value: String(c.id),
              label: `${c.courseCode} — ${c.courseName}`,
            }))}
          />
          <Select
            label="Semester Term"
            placeholder="All terms"
            value={termFilter}
            onChange={(e) =>
              setTermFilter((e.target.value as '' | SemesterTerm) ?? '')
            }
            options={[
              { value: 'ODD', label: 'Odd semesters' },
              { value: 'EVEN', label: 'Even semesters' },
            ]}
          />
          <Select
            label="Status"
            placeholder="All statuses"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'SCHEDULED', label: 'Scheduled' },
              { value: 'OPEN', label: 'Ongoing' },
              { value: 'COMPLETED', label: 'Completed' },
            ]}
          />
        </div>
      </Card>

      {isError ? (
        <ErrorState
          title="Unable to load exam instances"
          message={error instanceof Error ? error.message : 'Please try again.'}
          onRetry={() => refetch()}
        />
      ) : (
        <DataTable
          data={filteredExams}
          columns={columns}
          rowKey={(ex) => ex.id}
          loading={loadingExams}
          onRowClick={(ex) => setSelectedExamId(ex.id)}
          emptyTitle="No exam instances scheduled"
          emptyDescription="Click a row after creating an exam to configure max marks, passing marks, weightage, and decimal rules."
          toolbar={
            <div className="flex flex-wrap items-center gap-2.5 w-full">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="h-4 w-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search exam name, course, exam type..."
                  className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                />
              </div>
              {hasFilters && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCourseFilter(
                      isSingleCourseAdmin && scopedCourses[0]
                        ? scopedCourses[0].id
                        : null
                    );
                    setTermFilter('');
                    setStatusFilter('');
                    setSearchQuery('');
                  }}
                >
                  Clear filters
                </Button>
              )}
              <span className="text-[12px] text-ink-500">
                Click any exam row to configure subject assessments
              </span>
            </div>
          }
          rowActions={(ex) => {
            const menuOpen = openMenuExamId === ex.id;
            const nextStatus: ExamInstance['status'] | null =
              ex.status === 'SCHEDULED'
                ? 'OPEN'
                : ex.status === 'OPEN'
                ? 'COMPLETED'
                : null;
            return (
              <div className="inline-flex items-center justify-end gap-1.5 relative">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                  onClick={() => setSelectedExamId(ex.id)}
                >
                  Configure
                </Button>
                <div className="relative">
                  <button
                    type="button"
                    aria-label={`Actions for ${ex.examName}`}
                    aria-expanded={menuOpen}
                    onClick={() =>
                      setOpenMenuExamId(menuOpen ? null : ex.id)
                    }
                    className="h-8 w-8 rounded-[8px] border border-[#ECECEC] bg-white hover:bg-[#F7F7F8] flex items-center justify-center text-ink-700 cursor-pointer"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                  {menuOpen && (
                    <div className="absolute right-0 mt-1.5 w-52 bg-white border border-[#ECECEC] rounded-[12px] shadow-card-hover py-1.5 z-30 text-left">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuExamId(null);
                          setSelectedExamId(ex.id);
                        }}
                        className="w-full px-3.5 py-2 text-[13px] font-normal text-ink-900 hover:bg-[#F7F7F8] flex items-center gap-2 cursor-pointer"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-ink-500" />
                        <span>Assessment Config Grid</span>
                      </button>
                      {canEdit && ex.status !== 'COMPLETED' && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuExamId(null);
                            setExamModal({ open: true, editing: ex });
                          }}
                          className="w-full px-3.5 py-2 text-[13px] font-normal text-ink-900 hover:bg-[#F7F7F8] flex items-center gap-2 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5 text-ink-500" />
                          <span>Edit Exam Details</span>
                        </button>
                      )}
                      {canEdit && nextStatus && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuExamId(null);
                            setStatusConfirm({ exam: ex, nextStatus });
                          }}
                          className="w-full px-3.5 py-2 text-[13px] font-bold text-primary-700 hover:bg-primary-50 flex items-center gap-2 cursor-pointer"
                        >
                          {nextStatus === 'OPEN' ? (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              <span>Mark as Ongoing</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Mark as Completed</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          }}
        />
      )}

      {/* Create / Edit Exam Modal */}
      <Modal
        open={examModal.open}
        onClose={() => setExamModal({ open: false, editing: null })}
        title={
          examModal.editing ? `Edit Exam — ${examModal.editing.examName}` : 'Create Exam Instance'
        }
        subtitle={`Academic Year: ${selectedYear.yearLabel}. Sequence must be unique per academic year, course, semester term, and exam type.`}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setExamModal({ open: false, editing: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveExamMutation.isPending}
              onClick={examForm.handleSubmit((vals) =>
                saveExamMutation.mutate(vals)
              )}
            >
              {examModal.editing ? 'Save Changes' : 'Create Exam'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select
              label="Course"
              required
              placeholder="Select course"
              value={String(modalCourseId || '')}
              error={examForm.formState.errors.courseId?.message}
              onChange={(e) => {
                const nextCourse = Number(e.target.value);
                examForm.setValue('courseId', nextCourse, {
                  shouldValidate: true,
                });
              }}
              options={scopedCourses.map((c) => ({
                value: String(c.id),
                label: `${c.courseCode} — ${c.courseName}`,
              }))}
            />
            <div>
              <Select
                label="Semester term"
                required
                value={modalTerm}
                error={examForm.formState.errors.semesterTerm?.message}
                onChange={(e) => {
                  examForm.setValue(
                    'semesterTerm',
                    e.target.value === 'EVEN' ? 'EVEN' : 'ODD',
                    { shouldValidate: true }
                  );
                }}
                options={[
                  { value: 'ODD', label: 'Odd semesters' },
                  { value: 'EVEN', label: 'Even semesters' },
                ]}
              />
              <p className="text-[12px] text-ink-500 mt-1">
                Covers Semesters {coveredSemesters.join(', ')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <Select
                label="Exam Type"
                required
                placeholder="Select exam type"
                error={examForm.formState.errors.examTypeId?.message}
                options={orderedExamTypes.map((t) => ({
                  value: String(t.id),
                  label: `${t.examTypeCode} — ${t.examTypeName}`,
                }))}
                {...examForm.register('examTypeId', {
                  setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
                  onChange: (e) => {
                    const id = Number(e.target.value);
                    const et = examTypeMap.get(id);
                    if (et && !examModal.editing) {
                      examForm.setValue('examSequence', et.defaultSequence, {
                        shouldValidate: true,
                      });
                    }
                  },
                })}
              />
            </div>
            <Input
              label="Sequence"
              type="number"
              min={1}
              max={20}
              required
              error={examForm.formState.errors.examSequence?.message}
              {...examForm.register('examSequence', {
                setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
              })}
            />
          </div>

          <Input
            label="Exam Name"
            required
            placeholder="e.g. Makeup Exam - Odd Semester 2026–27"
            error={examForm.formState.errors.examName?.message}
            {...examForm.register('examName', {
              onChange: () => setExamNameEditedManually(true),
            })}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <DatePicker
              label="Start Date"
              required
              error={examForm.formState.errors.startDate?.message}
              {...examForm.register('startDate')}
            />
            <DatePicker
              label="End Date"
              required
              error={examForm.formState.errors.endDate?.message}
              {...examForm.register('endDate')}
            />
          </div>
        </form>
      </Modal>

      {/* Status Transition ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(statusConfirm)}
        onClose={() => setStatusConfirm(null)}
        onConfirm={() => {
          if (statusConfirm) {
            updateStatusMutation.mutate({
              examId: statusConfirm.exam.id,
              nextStatus: statusConfirm.nextStatus,
            });
          }
        }}
        title={
          statusConfirm?.nextStatus === 'OPEN'
            ? `Mark "${statusConfirm.exam.examName}" as Ongoing?`
            : `Mark "${statusConfirm?.exam.examName}" as Completed?`
        }
        description={
          statusConfirm?.nextStatus === 'OPEN'
            ? 'Transitioning from Scheduled to Ongoing activates this exam window for faculty marks entry and submission.'
            : 'Transitioning from Ongoing to Completed closes the examination schedule as finalized.'
        }
        confirmLabel={
          statusConfirm?.nextStatus === 'OPEN'
            ? 'Mark as Ongoing'
            : 'Mark as Completed'
        }
        variant="primary"
        loading={updateStatusMutation.isPending}
      />
    </div>
  );
};
