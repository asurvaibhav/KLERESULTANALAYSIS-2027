import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Info,
  Lock,
  RotateCcw,
  Save,
  Search,
  Send,
  TrendingUp,
} from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Button,
  Card,
  ConfirmDialog,
  Input,
  Modal,
  Select,
  StatusChip,
} from '@/src/components/ui';
import { NotFoundPage } from '@/src/features/errors/NotFoundPage';
import { formatDate, formatDateTime } from '@/src/lib/format';
import { api } from '@/src/services';
import type { MarksRowView } from '@/src/services/types';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';
import type { AttendanceStatus, ResultStatus } from '@/src/types';
import { MarksImportModal } from '../components/MarksImportModal';

interface EditableRow extends MarksRowView {
  error?: string | null;
}

export const MarksEntryPage: React.FC = () => {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const isReadOnlyYear = useFilterStore((s) => s.isReadOnlyYear);
  const addToast = useUiStore((s) => s.addToast);
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedOfferingId, setSelectedOfferingId] = useState<number | null>(null);
  const [selectedExamId, setSelectedExamId] = useState<number | null>(null);
  const [rows, setRows] = useState<EditableRow[]>([]);
  const [isDirty, setIsDirty] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Confirmation dialogs
  const [pendingSelection, setPendingSelection] = useState<{
    offeringId: number | null;
    examId: number | null;
  } | null>(null);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [validationModalOpen, setValidationModalOpen] = useState(false);
  const [validationIssues, setValidationIssues] = useState<
    Array<{ rollNumber: string; fullName: string; reason: string }>
  >([]);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Refs for keyboard navigation between marks input cells
  const inputRefs = useRef<Map<number, HTMLInputElement>>(new Map());

  // Window beforeunload guard
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Load masters & offerings
  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const { data: offerings = [], isLoading: offeringsLoading } = useQuery({
    queryKey: ['offerings', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear ? api.getOfferings(selectedYear.id, user) : Promise.resolve([]),
    enabled: Boolean(selectedYear),
  });

  const { data: exams = [], isLoading: examsLoading } = useQuery({
    queryKey: ['exams', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear ? api.getExams(selectedYear.id, user) : Promise.resolve([]),
    enabled: Boolean(selectedYear),
  });

  // Construct readable offering label
  const offeringOptions = useMemo(() => {
    if (!masters) return [];
    const courseMap = new Map(masters.courses.map((c) => [c.id, c]));
    const semMap = new Map(masters.semesters.map((s) => [s.id, s]));
    const divMap = new Map(masters.divisions.map((d) => [d.id, d]));
    const subjMap = new Map(masters.subjects.map((s) => [s.id, s]));

    return offerings.map((o) => {
      const course = courseMap.get(o.courseId);
      const sem = semMap.get(o.semesterId);
      const div = divMap.get(o.divisionId);
      const subj = subjMap.get(o.subjectId);
      const label = `${course?.courseCode ?? ''} Sem ${sem?.semesterNumber ?? ''} Div ${div?.divisionCode ?? ''} — ${subj?.subjectName ?? ''} (${subj?.subjectCode ?? ''})`;
      return {
        value: String(o.id),
        label,
        offering: o,
      };
    });
  }, [offerings, masters]);

  // Deep-link pre-selection from notifications (?offeringId=&examId=)
  const paramOfferingId = searchParams.get('offeringId');
  const paramExamId = searchParams.get('examId');
  const invalidDeepLink = useMemo(() => {
    if (offeringsLoading || examsLoading || !masters) return false;
    if (!paramOfferingId && !paramExamId) return false;

    if (paramOfferingId) {
      const targetOfferingId = Number(paramOfferingId);
      const offeringObj = Number.isInteger(targetOfferingId)
        ? offerings.find((o) => o.id === targetOfferingId)
        : undefined;
      if (!offeringObj) return true;

      if (paramExamId) {
        const targetExamId = Number(paramExamId);
        const offeringSem = masters.semesters.find(
          (s) => s.id === offeringObj.semesterId
        );
        const targetTerm = offeringSem
          ? offeringSem.semesterNumber % 2 === 1
            ? 'ODD'
            : 'EVEN'
          : null;
        const hasExam =
          Number.isInteger(targetExamId) &&
          targetTerm !== null &&
          exams.some(
            (e) =>
              e.id === targetExamId &&
              e.courseId === offeringObj.courseId &&
              e.semesterTerm === targetTerm
          );
        if (!hasExam) return true;
      }
      return false;
    }

    if (paramExamId) {
      const targetExamId = Number(paramExamId);
      return !(
        Number.isInteger(targetExamId) &&
        exams.some((e) => e.id === targetExamId)
      );
    }

    return false;
  }, [
    offeringsLoading,
    examsLoading,
    masters,
    paramOfferingId,
    paramExamId,
    offerings,
    exams,
  ]);

  useEffect(() => {
    if (!paramOfferingId || offerings.length === 0 || !masters || invalidDeepLink) {
      return;
    }
    const targetOfferingId = Number(paramOfferingId);
    const hasOffering = offerings.some((o) => o.id === targetOfferingId);
    if (!hasOffering) return;

    setSelectedOfferingId(targetOfferingId);
    if (paramExamId) {
      if (exams.length === 0) return;
      const targetExamId = Number(paramExamId);
      const offeringObj = offerings.find((o) => o.id === targetOfferingId);
      const offeringSem = offeringObj
        ? masters.semesters.find((s) => s.id === offeringObj.semesterId)
        : undefined;
      const targetTerm = offeringSem
        ? offeringSem.semesterNumber % 2 === 1
          ? 'ODD'
          : 'EVEN'
        : null;
      const hasExam =
        offeringObj &&
        targetTerm &&
        exams.some(
          (e) =>
            e.id === targetExamId &&
            e.courseId === offeringObj.courseId &&
            e.semesterTerm === targetTerm
        );
      if (hasExam) {
        setSelectedExamId(targetExamId);
      }
    }
    const next = new URLSearchParams(searchParams);
    next.delete('offeringId');
    next.delete('examId');
    setSearchParams(next, { replace: true });
  }, [
    paramOfferingId,
    paramExamId,
    offerings,
    exams,
    masters,
    invalidDeepLink,
    searchParams,
    setSearchParams,
  ]);

  // Auto-select first offering if none selected
  useEffect(() => {
    if (offeringOptions.length > 0 && !selectedOfferingId && !paramOfferingId) {
      setSelectedOfferingId(Number(offeringOptions[0].value));
    }
  }, [offeringOptions, selectedOfferingId, paramOfferingId]);

  const activeOffering = useMemo(() => {
    return (
      offerings.find((o) => o.id === selectedOfferingId) ??
      offerings[0] ??
      null
    );
  }, [offerings, selectedOfferingId]);

  // Filter exams that match selected offering course & semester term parity
  const applicableExams = useMemo(() => {
    if (!activeOffering || !masters) return [];
    const sem = masters.semesters.find((s) => s.id === activeOffering.semesterId);
    if (!sem) return [];
    const term = sem.semesterNumber % 2 === 1 ? 'ODD' : 'EVEN';
    const typeMap = new Map(masters.examTypes.map((t) => [t.id, t]));
    return exams
      .filter((e) => e.courseId === activeOffering.courseId && e.semesterTerm === term)
      .sort((a, b) => {
        const ta = typeMap.get(a.examTypeId);
        const tb = typeMap.get(b.examTypeId);
        if (ta?.category === 'MAKEUP' && tb?.category !== 'MAKEUP') return 1;
        if (ta?.category !== 'MAKEUP' && tb?.category === 'MAKEUP') return -1;
        return a.examSequence - b.examSequence;
      });
  }, [exams, activeOffering, masters]);

  const examOptions = useMemo(() => {
    return applicableExams.map((e) => ({
      value: String(e.id),
      label: `${e.examName} (${e.status})`,
    }));
  }, [applicableExams]);

  // Auto-select first exam for offering
  useEffect(() => {
    if (applicableExams.length > 0) {
      if (
        (!selectedExamId && !paramExamId) ||
        (selectedExamId && !applicableExams.some((e) => e.id === selectedExamId))
      ) {
        setSelectedExamId(applicableExams[0].id);
      }
    } else {
      setSelectedExamId(null);
    }
  }, [applicableExams, selectedExamId, paramExamId]);

  const activeExam = useMemo(() => {
    return (
      applicableExams.find((e) => e.id === selectedExamId) ??
      applicableExams[0] ??
      null
    );
  }, [applicableExams, selectedExamId]);

  // Fetch Marks Grid Data
  const {
    data: gridData,
    isLoading: gridLoading,
    refetch: refetchGrid,
  } = useQuery({
    queryKey: ['marks-grid', selectedOfferingId, selectedExamId],
    queryFn: () => {
      if (!selectedOfferingId || !selectedExamId) return null;
      return api.getMarksGrid(selectedOfferingId, selectedExamId, user);
    },
    enabled: Boolean(selectedOfferingId && selectedExamId),
  });

  // Populate local rows from query result
  useEffect(() => {
    if (gridData?.rows) {
      setRows(
        gridData.rows.map((r) => ({
          ...r,
          error: null,
        }))
      );
      setIsDirty(false);
    }
  }, [gridData]);

  // Check read-only state
  const isSubmissionLocked = useMemo(() => {
    if (isReadOnlyYear) return true;
    const status = gridData?.submission?.status;
    return status === 'submitted' || status === 'approved';
  }, [isReadOnlyYear, gridData]);

  const assessmentConfig = gridData?.config ?? null;

  // Compute live result status for a row
  const computeRowResult = (
    marks: number | null,
    attendance: AttendanceStatus,
    passingMarks: number
  ): ResultStatus => {
    if (attendance === 'absent') return 'ABSENT';
    if (attendance === 'withheld') return 'WITHHELD';
    if (attendance === 'exempt') return 'EXEMPT';
    if (attendance === 'not_applicable') return 'PENDING';
    if (marks === null) return 'PENDING';
    return marks >= passingMarks ? 'PASS' : 'FAIL';
  };

  // Handle cell edits
  const handleAttendanceChange = (
    index: number,
    newAttendance: AttendanceStatus
  ) => {
    if (isSubmissionLocked) return;
    setRows((prev) => {
      const next = [...prev];
      const current = next[index];
      const passing = assessmentConfig?.passingMarks ?? 10;
      const newMarks = newAttendance === 'present' ? current.marksObtained : null;
      next[index] = {
        ...current,
        attendanceStatus: newAttendance,
        marksObtained: newMarks,
        resultStatus: computeRowResult(newMarks, newAttendance, passing),
        error: null,
      };
      return next;
    });
    setIsDirty(true);
  };

  const handleMarksChange = (index: number, rawValue: string) => {
    if (isSubmissionLocked || !assessmentConfig) return;
    const trimmed = rawValue.trim();
    let newMarks: number | null = null;
    let error: string | null = null;

    if (trimmed !== '') {
      const num = Number(trimmed);
      if (isNaN(num)) {
        error = 'Enter a valid number';
      } else if (num < 0 || num > assessmentConfig.maxMarks) {
        error = `0 to ${assessmentConfig.maxMarks} max`;
      } else if (!assessmentConfig.allowDecimal && !Number.isInteger(num)) {
        error = 'Decimals not allowed';
      } else {
        newMarks = num;
      }
    }

    setRows((prev) => {
      const next = [...prev];
      const current = next[index];
      next[index] = {
        ...current,
        marksObtained: newMarks,
        resultStatus: computeRowResult(
          newMarks,
          current.attendanceStatus,
          assessmentConfig.passingMarks
        ),
        error,
      };
      return next;
    });
    setIsDirty(true);
  };

  // Keyboard navigation between marks inputs
  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    rowIndex: number
  ) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = rowIndex + 1;
      const el = inputRefs.current.get(nextIdx);
      if (el) {
        el.focus();
        el.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = rowIndex - 1;
      const el = inputRefs.current.get(prevIdx);
      if (el) {
        el.focus();
        el.select();
      }
    }
  };

  // Offering / Exam switch guard
  const requestOfferingChange = (newOfferingId: number) => {
    if (isDirty) {
      setPendingSelection({ offeringId: newOfferingId, examId: selectedExamId });
      setDiscardDialogOpen(true);
    } else {
      setSelectedOfferingId(newOfferingId);
    }
  };

  const requestExamChange = (newExamId: number) => {
    if (isDirty) {
      setPendingSelection({ offeringId: selectedOfferingId, examId: newExamId });
      setDiscardDialogOpen(true);
    } else {
      setSelectedExamId(newExamId);
    }
  };

  const handleDiscardChanges = () => {
    if (pendingSelection) {
      setSelectedOfferingId(pendingSelection.offeringId);
      setSelectedExamId(pendingSelection.examId);
      setPendingSelection(null);
    }
    setIsDirty(false);
    setDiscardDialogOpen(false);
  };

  // Save Draft Mutation
  const saveDraftMutation = useMutation({
    mutationFn: async () => {
      if (!selectedOfferingId || !selectedExamId || !user) {
        throw new Error('Selection or user session missing.');
      }
      const payloadRows = rows.map((r) => ({
        enrolmentId: r.enrolmentId,
        marksObtained: r.marksObtained,
        attendanceStatus: r.attendanceStatus,
      }));
      return api.saveMarksDraft(
        selectedOfferingId,
        selectedExamId,
        payloadRows,
        user
      );
    },
    onSuccess: () => {
      setIsDirty(false);
      refetchGrid();
      queryClient.invalidateQueries({ queryKey: ['submissions'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      addToast({
        title: 'Draft saved',
        description: 'Marks entries have been saved as draft.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      addToast({
        title: 'Save failed',
        description: err instanceof Error ? err.message : 'Could not save draft.',
        variant: 'error',
      });
    },
  });

  // Submit Mutation
  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!selectedOfferingId || !selectedExamId || !user) {
        throw new Error('Selection or user session missing.');
      }
      // Save any pending edits first
      const payloadRows = rows.map((r) => ({
        enrolmentId: r.enrolmentId,
        marksObtained: r.marksObtained,
        attendanceStatus: r.attendanceStatus,
      }));
      await api.saveMarksDraft(
        selectedOfferingId,
        selectedExamId,
        payloadRows,
        user
      );
      return api.submitMarksBatch(selectedOfferingId, selectedExamId, user);
    },
    onSuccess: () => {
      setIsDirty(false);
      setSubmitDialogOpen(false);
      refetchGrid();
      queryClient.invalidateQueries({ queryKey: ['submissions'] });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
      addToast({
        title: 'Marks submitted for review',
        description:
          'Batch submitted successfully. Academic approvers have been notified.',
        variant: 'success',
      });
    },
    onError: (err: unknown) => {
      addToast({
        title: 'Submission failed',
        description:
          err instanceof Error ? err.message : 'Could not submit batch.',
        variant: 'error',
      });
    },
  });

  // Verify completeness before submitting
  const handleInitiateSubmit = () => {
    const issues: Array<{ rollNumber: string; fullName: string; reason: string }> =
      [];

    for (const r of rows) {
      if (r.error) {
        issues.push({
          rollNumber: r.rollNumber,
          fullName: r.fullName,
          reason: `Invalid mark: ${r.error}`,
        });
      } else if (r.attendanceStatus === 'present' && r.marksObtained === null) {
        issues.push({
          rollNumber: r.rollNumber,
          fullName: r.fullName,
          reason: 'Mark is missing for present student',
        });
      }
    }

    if (issues.length > 0) {
      setValidationIssues(issues);
      setValidationModalOpen(true);
    } else {
      setSubmitDialogOpen(true);
    }
  };

  // Live Summary Stats Calculations
  const stats = useMemo(() => {
    const total = rows.length;
    let entered = 0;
    let pending = 0;
    let appeared = 0;
    let passed = 0;
    let failed = 0;
    let absent = 0;
    let withheld = 0;
    let exempt = 0;

    const numericMarks: number[] = [];

    for (const r of rows) {
      if (r.attendanceStatus === 'present') {
        appeared += 1;
        if (r.marksObtained !== null) {
          entered += 1;
          numericMarks.push(r.marksObtained);
          if (r.resultStatus === 'PASS') passed += 1;
          else if (r.resultStatus === 'FAIL') failed += 1;
        } else {
          pending += 1;
        }
      } else {
        entered += 1; // non-present status counts as recorded
        if (r.attendanceStatus === 'absent') absent += 1;
        else if (r.attendanceStatus === 'withheld') withheld += 1;
        else if (r.attendanceStatus === 'exempt') exempt += 1;
      }
    }

    const passPct =
      appeared > 0
        ? ((passed / (numericMarks.length > 0 ? numericMarks.length : 1)) * 100)
        : null;

    const avg =
      numericMarks.length > 0
        ? numericMarks.reduce((a, b) => a + b, 0) / numericMarks.length
        : null;

    const highest = numericMarks.length > 0 ? Math.max(...numericMarks) : null;
    const lowest = numericMarks.length > 0 ? Math.min(...numericMarks) : null;

    return {
      total,
      entered,
      pending,
      appeared,
      passed,
      failed,
      absent,
      withheld,
      exempt,
      passPct,
      avg,
      highest,
      lowest,
    };
  }, [rows]);

  // Filtered rows for search
  const filteredRows = useMemo(() => {
    if (!searchQuery.trim()) return rows;
    const q = searchQuery.toLowerCase().trim();
    return rows.filter(
      (r) =>
        r.rollNumber.toLowerCase().includes(q) ||
        r.admissionNumber.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q)
    );
  }, [rows, searchQuery]);

  // Offering label string for modal
  const selectedOfferingObj = offeringOptions.find(
    (o) => o.value === String(selectedOfferingId)
  );

  if (invalidDeepLink) {
    return <NotFoundPage />;
  }

  return (
    <div className="space-y-5 pb-12">
      {/* PAGE HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-extrabold text-ink-900 tracking-tight">
            Marks Entry
          </h1>
          <p className="text-[13px] text-ink-600 mt-0.5">
            Record assessment marks, set attendance exceptions, and submit
            batches for academic verification.
          </p>
        </div>

        {/* Global Save Draft & Submit Action Buttons */}
        <div className="flex items-center gap-2.5">
          <Link
            to="/marks-import"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] border border-[#E0E0E0] bg-white text-[12px] font-bold text-ink-900 hover:bg-[#F7F7F8] transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-primary-600" />
            <span>Import Sheet Wizard</span>
          </Link>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<FileSpreadsheet className="h-4 w-4 text-primary-600" />}
            disabled={isSubmissionLocked || rows.length === 0}
            onClick={() => setImportModalOpen(true)}
          >
            Import Excel
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Save className="h-4 w-4" />}
            disabled={isSubmissionLocked || !isDirty}
            loading={saveDraftMutation.isPending}
            onClick={() => saveDraftMutation.mutate()}
          >
            {isDirty ? 'Save Draft*' : 'Saved'}
          </Button>

          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Send className="h-4 w-4" />}
            disabled={isSubmissionLocked || rows.length === 0}
            loading={submitMutation.isPending}
            onClick={handleInitiateSubmit}
          >
            Submit for Review
          </Button>
        </div>
      </div>

      {/* READ-ONLY BANNER IF ARCHIVED YEAR */}
      {isReadOnlyYear && (
        <div className="bg-[#FAF7EE] border border-[#ECE0CA] rounded-[8px] p-3.5 flex items-center gap-3 text-ink-800 text-[13px]">
          <Lock className="h-4 w-4 text-primary-600 shrink-0" />
          <span>
            Viewing archived academic year ({selectedYear?.yearLabel}). Marks
            entry and modifications are locked in read-only mode.
          </span>
        </div>
      )}

      {/* OFFERING & EXAM SELECTION BAR */}
      <Card className="p-4 bg-white border border-[#ECECEC]">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Select
            label="Assigned Offering (Course, Semester, Division, Subject)"
            value={selectedOfferingId ? String(selectedOfferingId) : ''}
            onChange={(val) => requestOfferingChange(Number(val))}
            options={offeringOptions}
            placeholder={
              offeringsLoading
                ? 'Loading assigned offerings...'
                : 'Select offering...'
            }
          />

          <Select
            label="Examination / Assessment Instance"
            value={selectedExamId ? String(selectedExamId) : ''}
            onChange={(val) => requestExamChange(Number(val))}
            options={examOptions}
            disabled={applicableExams.length === 0 || examsLoading}
            placeholder={
              examsLoading
                ? 'Loading exam instances...'
                : applicableExams.length === 0
                ? 'No exams scheduled for this offering'
                : 'Select exam...'
            }
          />
        </div>

        {/* ASSESSMENT CONFIG & BATCH STATUS CHIPS */}
        {assessmentConfig && activeExam && (
          <div className="mt-4 pt-3.5 border-t border-[#ECECEC] flex flex-wrap items-center justify-between gap-3 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-ink-700">Assessment Rules:</span>
              <span className="bg-sand-100 text-ink-800 px-2.5 py-1 rounded font-semibold tabular-nums">
                Max: <strong>{assessmentConfig.maxMarks}</strong>
              </span>
              <span className="bg-sand-100 text-ink-800 px-2.5 py-1 rounded font-semibold tabular-nums">
                Passing: <strong>{assessmentConfig.passingMarks}</strong>
              </span>
              <span className="bg-sand-100 text-ink-800 px-2.5 py-1 rounded font-semibold tabular-nums">
                Weightage: <strong>{assessmentConfig.weightage}%</strong>
              </span>
              <span className="bg-sand-100 text-ink-800 px-2.5 py-1 rounded font-semibold">
                Decimals:{' '}
                <strong>
                  {assessmentConfig.allowDecimal ? 'Allowed' : 'Integers Only'}
                </strong>
              </span>
              <span className="bg-sand-100 text-ink-800 px-2.5 py-1 rounded font-semibold">
                Absent Policy:{' '}
                <strong>
                  {assessmentConfig.absentHandling === 'EXCLUDE_APPEARED'
                    ? 'Exclude Appeared'
                    : 'Count as Zero'}
                </strong>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-ink-500 font-medium">Batch Status:</span>
              <StatusChip
                status={gridData?.submission?.status ?? 'draft'}
                label={
                  gridData?.submission?.status
                    ? gridData.submission.status.toUpperCase()
                    : 'DRAFT'
                }
              />
            </div>
          </div>
        )}
      </Card>

      {/* STATUS NOTICES (Returned, Reopened, Submitted, Approved) */}
      {gridData?.submission?.status === 'returned' && (
        <div className="bg-[#FDECEC] border border-[#F5C2C2] rounded-[8px] p-4 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-[#AE2E2E] shrink-0 mt-0.5" />
          <div className="space-y-1 text-[13px]">
            <p className="font-bold text-[#AE2E2E]">
              Batch Returned for Revision by{' '}
              {gridData.submission.reviewedByName ?? 'Reviewer'} on{' '}
              {formatDateTime(gridData.submission.reviewedAt)}
            </p>
            <p className="text-ink-800 bg-white/70 rounded p-2.5 border border-[#F5C2C2] font-mono text-[12px]">
              &quot;{gridData.submission.reviewerComments}&quot;
            </p>
            <p className="text-[#AE2E2E] text-[12px]">
              The marks grid is unlocked. Make necessary revisions and click
              &quot;Submit for Review&quot; once complete.
            </p>
          </div>
        </div>
      )}

      {gridData?.submission?.status === 'reopened' && (
        <div className="bg-[#E9F2FB] border border-[#B8D7F5] rounded-[8px] p-4 flex items-start gap-3">
          <RotateCcw className="h-5 w-5 text-[#245E96] shrink-0 mt-0.5" />
          <div className="space-y-1 text-[13px]">
            <p className="font-bold text-[#245E96]">
              Batch Reopened by {gridData.submission.reviewedByName ?? 'Admin'} on{' '}
              {formatDateTime(gridData.submission.reviewedAt)}
            </p>
            <p className="text-ink-800 bg-white/70 rounded p-2.5 border border-[#B8D7F5] font-mono text-[12px]">
              Reason: &quot;{gridData.submission.reopenReason}&quot;
            </p>
            <p className="text-[#245E96] text-[12px]">
              Please apply required corrections and re-submit the batch for
              approval.
            </p>
          </div>
        </div>
      )}

      {gridData?.submission?.status === 'submitted' && (
        <div className="bg-[#FEF3DA] border border-[#FADBA0] rounded-[8px] p-3.5 flex items-center gap-3 text-[13px] text-[#A86D00]">
          <Clock className="h-5 w-5 shrink-0" />
          <span>
            Submitted by {gridData.submission.submittedByName ?? 'Faculty'} on{' '}
            {formatDateTime(gridData.submission.submittedAt)}. Marks are locked
            pending approval in the Review Queue.
          </span>
        </div>
      )}

      {gridData?.submission?.status === 'approved' && (
        <div className="bg-[#E8F7EE] border border-[#C5E8D1] rounded-[8px] p-3.5 flex items-center gap-3 text-[13px] text-[#1D7340]">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>
            Approved by {gridData.submission.reviewedByName ?? 'Reviewer'} on{' '}
            {formatDateTime(gridData.submission.approvedAt)}. Marks are locked
            and integrated into Result Analytics.
          </span>
        </div>
      )}

      {/* LIVE STATS SUMMARY BAR */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Enrolled
          </p>
          <p className="text-[17px] font-extrabold text-ink-900 mt-0.5 tabular-nums">
            {stats.total}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Entered / Pend
          </p>
          <p className="text-[17px] font-extrabold text-ink-900 mt-0.5 tabular-nums">
            <span className="text-primary-600">{stats.entered}</span>
            <span className="text-ink-400 font-normal"> / {stats.pending}</span>
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Appeared
          </p>
          <p className="text-[17px] font-extrabold text-ink-900 mt-0.5 tabular-nums">
            {stats.appeared}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Pass / Fail
          </p>
          <p className="text-[17px] font-extrabold mt-0.5 tabular-nums">
            <span className="text-success">{stats.passed}</span>
            <span className="text-ink-400 font-normal"> / </span>
            <span className="text-danger">{stats.failed}</span>
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Pass Rate
          </p>
          <p className="text-[17px] font-extrabold text-success mt-0.5 tabular-nums">
            {stats.passPct !== null ? `${stats.passPct.toFixed(1)}%` : '—'}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Average
          </p>
          <p className="text-[17px] font-extrabold text-ink-900 mt-0.5 tabular-nums">
            {stats.avg !== null ? stats.avg.toFixed(1) : '—'}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Highest
          </p>
          <p className="text-[17px] font-extrabold text-[#1D7340] mt-0.5 tabular-nums">
            {stats.highest !== null ? stats.highest : '—'}
          </p>
        </div>

        <div className="bg-white border border-[#ECECEC] rounded-[8px] p-2.5">
          <p className="text-[10px] font-bold text-ink-500 uppercase tracking-wider">
            Lowest
          </p>
          <p className="text-[17px] font-extrabold text-[#AE2E2E] mt-0.5 tabular-nums">
            {stats.lowest !== null ? stats.lowest : '—'}
          </p>
        </div>
      </div>

      {/* EDITABLE MARKS TABLE */}
      <Card className="bg-white border border-[#ECECEC] overflow-hidden">
        {/* Table Top Controls */}
        <div className="p-3.5 border-b border-[#ECECEC] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAF7EE]/40">
          <div className="flex items-center gap-3">
            <span className="text-[13px] font-bold text-ink-900">
              Student Marks Register ({filteredRows.length} of {rows.length})
            </span>
            {isDirty && (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] font-bold bg-[#FEF3DA] text-[#A86D00] border border-[#FADBA0]">
                Unsaved Changes
              </span>
            )}
          </div>

          <div className="w-full sm:w-64">
            <Input
              placeholder="Search roll, admission, or name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              leftIcon={<Search className="h-3.5 w-3.5 text-ink-400" />}
              className="h-9 text-[13px]"
            />
          </div>
        </div>

        {/* Table Content */}
        {gridLoading ? (
          <div className="py-16 text-center text-[13px] text-ink-500 font-medium">
            Loading cohort students and existing marks...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-16 text-center text-[13px] text-ink-500 font-medium">
            No students found matching your criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                <tr>
                  <th className="py-3 px-3.5 w-12 text-center text-ink-400 font-mono text-[11px]">
                    #
                  </th>
                  <th className="py-3 px-3.5 w-24">Roll No</th>
                  <th className="py-3 px-3.5 w-36">Admission No</th>
                  <th className="py-3 px-3.5 min-w-[180px]">Student Name</th>
                  <th className="py-3 px-3.5 w-36">Attendance</th>
                  <th className="py-3 px-3.5 w-44">
                    Marks Obtained{' '}
                    <span className="font-normal text-ink-500 text-[11px]">
                      (/ {assessmentConfig?.maxMarks ?? 25})
                    </span>
                  </th>
                  <th className="py-3 px-3.5 w-24 text-right">Percentage</th>
                  <th className="py-3 px-3.5 w-28 text-center">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECECEC]">
                {filteredRows.map((row) => {
                  const origIndex = rows.findIndex(
                    (r) => r.enrolmentId === row.enrolmentId
                  );
                  const isPresent = row.attendanceStatus === 'present';
                  const isExemptOrWithheld =
                    row.attendanceStatus === 'withheld' ||
                    row.attendanceStatus === 'exempt' ||
                    row.attendanceStatus === 'absent';

                  const percentage =
                    isPresent &&
                    row.marksObtained !== null &&
                    assessmentConfig?.maxMarks
                      ? (
                          (row.marksObtained / assessmentConfig.maxMarks) *
                          100
                        ).toFixed(1)
                      : null;

                  return (
                    <tr
                      key={row.enrolmentId}
                      className={
                        row.error
                          ? 'bg-[#FDECEC]/40 hover:bg-[#FDECEC]/60'
                          : 'hover:bg-sand-50/50'
                      }
                    >
                      <td className="py-2.5 px-3.5 text-center text-ink-400 font-mono text-[11px]">
                        {origIndex + 1}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono font-bold text-ink-900">
                        {row.rollNumber}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono text-ink-600 text-[12px]">
                        {row.admissionNumber}
                      </td>
                      <td className="py-2.5 px-3.5 font-medium text-ink-900">
                        {row.fullName}
                      </td>
                      <td className="py-2.5 px-3.5">
                        <select
                          disabled={isSubmissionLocked}
                          value={row.attendanceStatus}
                          onChange={(e) =>
                            handleAttendanceChange(
                              origIndex,
                              e.target.value as AttendanceStatus
                            )
                          }
                          className="w-full text-[12px] font-medium py-1 px-2 border border-[#D4D4D8] rounded-[6px] bg-white text-ink-900 focus:outline-none focus:ring-1 focus:ring-primary-500 disabled:bg-sand-100 disabled:text-ink-400"
                        >
                          <option value="present">Present</option>
                          <option value="absent">Absent</option>
                          <option value="withheld">Withheld</option>
                          <option value="exempt">Exempt</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3.5">
                        <div className="relative">
                          <input
                            ref={(el) => {
                              if (el) inputRefs.current.set(origIndex, el);
                              else inputRefs.current.delete(origIndex);
                            }}
                            type="text"
                            inputMode="decimal"
                            disabled={isSubmissionLocked || !isPresent}
                            placeholder={
                              isExemptOrWithheld
                                ? row.attendanceStatus.toUpperCase()
                                : 'Enter marks...'
                            }
                            value={
                              isPresent
                                ? row.marksObtained !== null
                                  ? String(row.marksObtained)
                                  : ''
                                : ''
                            }
                            onChange={(e) =>
                              handleMarksChange(origIndex, e.target.value)
                            }
                            onKeyDown={(e) => handleKeyDown(e, origIndex)}
                            className={`w-full font-mono text-[13px] font-bold py-1 px-2.5 rounded-[6px] border transition-colors tabular-nums focus:outline-none ${
                              row.error
                                ? 'border-[#AE2E2E] bg-[#FDECEC] text-[#AE2E2E] focus:ring-1 focus:ring-[#AE2E2E]'
                                : isPresent
                                ? 'border-[#D4D4D8] bg-white text-ink-900 focus:border-primary-500 focus:ring-1 focus:ring-primary-500'
                                : 'border-[#ECECEC] bg-sand-100 text-ink-400 cursor-not-allowed'
                            }`}
                          />
                          {row.error && (
                            <span className="block text-[10px] text-[#AE2E2E] font-semibold mt-0.5">
                              {row.error}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono text-[12px] tabular-nums font-semibold text-ink-700">
                        {percentage !== null ? `${percentage}%` : '—'}
                      </td>
                      <td className="py-2.5 px-3.5 text-center">
                        <StatusChip
                          status={row.resultStatus}
                          label={row.resultStatus}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Table Footer Instructions */}
        <div className="p-3 bg-[#FAF7EE] border-t border-[#ECECEC] flex flex-wrap items-center justify-between text-[11px] text-ink-600">
          <span>
            Tip: Press <kbd className="px-1 py-0.5 bg-white border border-[#D4D4D8] rounded font-mono font-bold text-ink-800">Enter</kbd> or <kbd className="px-1 py-0.5 bg-white border border-[#D4D4D8] rounded font-mono font-bold text-ink-800">↓</kbd> to jump to the next student cell.
          </span>
          <span>
            Passing criteria: &gt;= {assessmentConfig?.passingMarks ?? 10} marks
          </span>
        </div>
      </Card>

      {/* DISCARD UNSAVED CHANGES CONFIRM DIALOG */}
      <ConfirmDialog
        open={discardDialogOpen}
        onClose={() => setDiscardDialogOpen(false)}
        title="Discard Unsaved Changes?"
        description="You have entered or modified student marks that have not been saved. Switching offering or exam will discard these edits."
        confirmLabel="Discard Edits"
        variant="danger"
        onConfirm={handleDiscardChanges}
      />

      {/* SUBMISSION VALIDATION WARNING MODAL (MISSING MARKS) */}
      <Modal
        open={validationModalOpen}
        onClose={() => setValidationModalOpen(false)}
        title="Incomplete Marks Batch"
        subtitle="The batch cannot be submitted while students have missing or invalid marks."
        size="md"
      >
        <div className="space-y-4">
          <div className="bg-[#FDECEC] border border-[#F5C2C2] rounded-[8px] p-3 text-[13px] text-[#AE2E2E] flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">
                {validationIssues.length} student(s) require your attention
              </p>
              <p className="text-[12px] mt-0.5">
                Every &apos;Present&apos; student must have valid marks entered, or their
                attendance status must be updated to Absent, Withheld, or
                Exempt.
              </p>
            </div>
          </div>

          <div className="border border-[#ECECEC] rounded-[8px] max-h-60 overflow-y-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="bg-[#FAF7EE] text-ink-700 font-bold border-b border-[#ECECEC]">
                <tr>
                  <th className="py-2 px-3">Roll No</th>
                  <th className="py-2 px-3">Student Name</th>
                  <th className="py-2 px-3">Issue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECECEC]">
                {validationIssues.map((item, idx) => (
                  <tr key={idx} className="hover:bg-sand-50">
                    <td className="py-1.5 px-3 font-mono font-bold text-ink-900">
                      {item.rollNumber}
                    </td>
                    <td className="py-1.5 px-3 text-ink-800">{item.fullName}</td>
                    <td className="py-1.5 px-3 text-[#AE2E2E] font-medium">
                      {item.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end pt-2 border-t border-[#ECECEC]">
            <Button
              type="button"
              variant="primary"
              onClick={() => setValidationModalOpen(false)}
            >
              Return to Marks Grid
            </Button>
          </div>
        </div>
      </Modal>

      {/* FINAL SUBMIT CONFIRM DIALOG */}
      <ConfirmDialog
        open={submitDialogOpen}
        onClose={() => setSubmitDialogOpen(false)}
        title="Submit Marks Batch for Review?"
        description={`You are submitting marks for ${rows.length} students in ${activeExam?.examName ?? 'this exam'}. Once submitted, the marks grid will lock and approvers (College Admin & Academic Coordinators) will be notified for review.`}
        confirmLabel="Confirm & Submit"
        variant="primary"
        loading={submitMutation.isPending}
        onConfirm={() => submitMutation.mutate()}
      />

      {/* SPREADSHEET IMPORT MODAL */}
      <MarksImportModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        offering={activeOffering}
        offeringLabel={selectedOfferingObj?.label}
        exam={activeExam}
        config={assessmentConfig}
        existingRows={rows}
        onImportRows={(updated) => {
          setRows((prev) => {
            const next = [...prev];
            const passing = assessmentConfig?.passingMarks ?? 10;
            const updateMap = new Map(
              updated.map((u) => [u.enrolmentId, u])
            );

            for (let i = 0; i < next.length; i++) {
              const u = updateMap.get(next[i].enrolmentId);
              if (u) {
                next[i] = {
                  ...next[i],
                  attendanceStatus: u.attendanceStatus,
                  marksObtained: u.marksObtained,
                  resultStatus: computeRowResult(
                    u.marksObtained,
                    u.attendanceStatus,
                    passing
                  ),
                  error: null,
                };
              }
            }
            return next;
          });
          setIsDirty(true);
        }}
      />
    </div>
  );
};
