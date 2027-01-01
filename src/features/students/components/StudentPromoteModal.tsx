import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, RotateCcw, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
  Modal,
  Select,
  StatusChip,
  Stepper,
  type StepItem,
} from '@/src/components/ui';
import { api, type StudentWithEnrolment } from '@/src/services';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type { AcademicYear, Course, Division, Semester } from '@/src/types';

export interface StudentPromoteModalProps {
  open: boolean;
  onClose: () => void;
  academicYears: AcademicYear[];
  currentAcademicYear: AcademicYear;
  courses: Course[];
  semesters: Semester[];
  divisions: Division[];
  initialCourseId: number | null;
  initialSemesterId: number | null;
  initialDivisionId: number | null;
}

const STEPS: StepItem[] = [
  { id: 0, title: 'Source group', description: 'Pick cohort to transition' },
  { id: 1, title: 'Select students', description: 'Mark promote vs repeater' },
  { id: 2, title: 'Target & confirm', description: 'Choose next semester' },
];

export const StudentPromoteModal: React.FC<StudentPromoteModalProps> = ({
  open,
  onClose,
  academicYears,
  currentAcademicYear,
  courses,
  semesters,
  divisions,
  initialCourseId,
  initialSemesterId,
  initialDivisionId,
}) => {
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);

  const [step, setStep] = useState(0);
  const [sourceYearId, setSourceYearId] = useState<number>(currentAcademicYear.id);
  const [sourceCourseId, setSourceCourseId] = useState<number>(0);
  const [sourceSemesterId, setSourceSemesterId] = useState<number>(0);
  const [sourceDivisionId, setSourceDivisionId] = useState<number>(0);

  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [actionMap, setActionMap] = useState<
    Record<number, 'PROMOTE' | 'REPEAT'>
  >({});

  const [targetSemesterId, setTargetSemesterId] = useState<number>(0);
  const [targetDivisionId, setTargetDivisionId] = useState<number>(0);
  const [repeaterDivisionId, setRepeaterDivisionId] = useState<number>(0);

  const activeCourses = useMemo(
    () => courses.filter((c) => c.isActive),
    [courses]
  );

  const sourceSemesters = useMemo(
    () =>
      semesters
        .filter((s) => s.isActive && s.courseId === sourceCourseId)
        .sort((a, b) => a.semesterNumber - b.semesterNumber),
    [semesters, sourceCourseId]
  );

  const sourceDivisions = useMemo(
    () =>
      divisions
        .filter((d) => d.isActive && d.semesterId === sourceSemesterId)
        .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode)),
    [divisions, sourceSemesterId]
  );

  const selectedCourse = courses.find((c) => c.id === sourceCourseId);
  const selectedSourceSemester = semesters.find(
    (s) => s.id === sourceSemesterId
  );

  const isLastSemester = Boolean(
    selectedCourse &&
      selectedSourceSemester &&
      selectedSourceSemester.semesterNumber >= selectedCourse.durationSemesters
  );

  const nextSemesters = useMemo(() => {
    if (!selectedSourceSemester) return [];
    return semesters
      .filter(
        (s) =>
          s.isActive &&
          s.courseId === sourceCourseId &&
          s.semesterNumber > selectedSourceSemester.semesterNumber
      )
      .sort((a, b) => a.semesterNumber - b.semesterNumber);
  }, [semesters, sourceCourseId, selectedSourceSemester]);

  const targetDivisions = useMemo(
    () =>
      divisions
        .filter((d) => d.isActive && d.semesterId === targetSemesterId)
        .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode)),
    [divisions, targetSemesterId]
  );

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setSourceYearId(currentAcademicYear.id);

    const crsId =
      initialCourseId && activeCourses.some((c) => c.id === initialCourseId)
        ? initialCourseId
        : activeCourses[0]?.id ?? 0;
    setSourceCourseId(crsId);

    const sems = semesters
      .filter((s) => s.isActive && s.courseId === crsId)
      .sort((a, b) => a.semesterNumber - b.semesterNumber);
    const semId =
      initialSemesterId && sems.some((s) => s.id === initialSemesterId)
        ? initialSemesterId
        : sems[0]?.id ?? 0;
    setSourceSemesterId(semId);

    const divs = divisions
      .filter((d) => d.isActive && d.semesterId === semId)
      .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
    const divId =
      initialDivisionId && divs.some((d) => d.id === initialDivisionId)
        ? initialDivisionId
        : divs[0]?.id ?? 0;
    setSourceDivisionId(divId);
    setRepeaterDivisionId(divId);
    setSelectedIds(new Set());
    setActionMap({});
  }, [
    open,
    currentAcademicYear.id,
    initialCourseId,
    initialSemesterId,
    initialDivisionId,
    activeCourses,
    semesters,
    divisions,
  ]);

  useEffect(() => {
    const firstNext = nextSemesters[0]?.id ?? 0;
    setTargetSemesterId(firstNext);
    const tDivs = divisions
      .filter((d) => d.isActive && d.semesterId === firstNext)
      .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
    setTargetDivisionId(tDivs[0]?.id ?? 0);
  }, [nextSemesters, divisions]);

  const { data: cohortStudents = [], isLoading: loadingCohort } = useQuery({
    queryKey: [
      'promote-cohort',
      sourceYearId,
      sourceCourseId,
      sourceSemesterId,
      sourceDivisionId,
    ],
    queryFn: () =>
      api.getStudents(
        {
          academicYearId: sourceYearId,
          courseId: sourceCourseId,
          semesterId: sourceSemesterId,
          divisionId: sourceDivisionId || null,
        },
        currentUser
      ),
    enabled: open && Boolean(sourceYearId && sourceCourseId && sourceSemesterId),
  });

  const activeEnrolments: StudentWithEnrolment[] = useMemo(
    () =>
      cohortStudents.filter(
        (row) =>
          row.enrolment.enrolmentStatus === 'ACTIVE' &&
          row.student.status === 'ACTIVE'
      ),
    [cohortStudents]
  );

  useEffect(() => {
    if (step === 1 && activeEnrolments.length > 0 && selectedIds.size === 0) {
      const nextSet = new Set(activeEnrolments.map((r) => r.enrolment.id));
      const nextActions: Record<number, 'PROMOTE' | 'REPEAT'> = {};
      for (const r of activeEnrolments) {
        nextActions[r.enrolment.id] = 'PROMOTE';
      }
      setSelectedIds(nextSet);
      setActionMap(nextActions);
    }
  }, [step, activeEnrolments, selectedIds.size]);

  const selectedPromoteCount = useMemo(() => {
    let count = 0;
    selectedIds.forEach((id) => {
      if ((actionMap[id] ?? 'PROMOTE') === 'PROMOTE') count += 1;
    });
    return count;
  }, [selectedIds, actionMap]);

  const selectedRepeatCount = useMemo(() => {
    let count = 0;
    selectedIds.forEach((id) => {
      if (actionMap[id] === 'REPEAT') count += 1;
    });
    return count;
  }, [selectedIds, actionMap]);

  const promoteMutation = useMutation({
    mutationFn: () => {
      const items = Array.from(selectedIds).map((enrolmentId) => ({
        enrolmentId,
        action: actionMap[enrolmentId] ?? ('PROMOTE' as const),
      }));
      return api.promoteStudents({
        enrolmentIds: Array.from(selectedIds),
        items,
        targetAcademicYearId: currentAcademicYear.id,
        targetSemesterId,
        targetDivisionId,
        repeaterDivisionId: repeaterDivisionId || sourceDivisionId,
      });
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      addToast({
        title: 'Cohort transition completed',
        description: `${res.promotedCount} promoted, ${res.repeatedCount} retained as repeater(s). Previous enrolments and marks history preserved.`,
        variant: 'success',
      });
      onClose();
    },
    onError: (err) => {
      addToast({
        title: 'Promotion failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const allSelected =
    activeEnrolments.length > 0 &&
    activeEnrolments.every((r) => selectedIds.has(r.enrolment.id));

  const toggleAll = (checked: boolean) => {
    if (checked) {
      const next = new Set(activeEnrolments.map((r) => r.enrolment.id));
      setSelectedIds(next);
    } else {
      setSelectedIds(new Set());
    }
  };

  const setSelectedBulkOutcome = (outcome: 'PROMOTE' | 'REPEAT') => {
    setActionMap((prev) => {
      const next = { ...prev };
      selectedIds.forEach((id) => {
        next[id] = outcome;
      });
      return next;
    });
  };

  const targetSemObj = semesters.find((s) => s.id === targetSemesterId);
  const targetDivObj = divisions.find((d) => d.id === targetDivisionId);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Promote Students to Next Semester"
      subtitle="Create next-semester enrolments while preserving all prior enrolments and marks history"
      size="xl"
      footer={
        <div className="flex items-center justify-between w-full gap-3">
          <div>
            {step > 0 && (
              <Button
                variant="secondary"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                disabled={promoteMutation.isPending}
              >
                Back
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              variant="secondary"
              onClick={onClose}
              disabled={promoteMutation.isPending}
            >
              Cancel
            </Button>
            {step === 0 && (
              <Button
                disabled={
                  isLastSemester ||
                  nextSemesters.length === 0 ||
                  activeEnrolments.length === 0 ||
                  loadingCohort
                }
                onClick={() => {
                  setSelectedIds(new Set(activeEnrolments.map((r) => r.enrolment.id)));
                  const map: Record<number, 'PROMOTE' | 'REPEAT'> = {};
                  activeEnrolments.forEach((r) => {
                    map[r.enrolment.id] = 'PROMOTE';
                  });
                  setActionMap(map);
                  setStep(1);
                }}
              >
                Select Students ({activeEnrolments.length})
              </Button>
            )}
            {step === 1 && (
              <Button
                disabled={selectedIds.size === 0}
                onClick={() => setStep(2)}
              >
                Next: Choose Target ({selectedIds.size} selected)
              </Button>
            )}
            {step === 2 && (
              <Button
                loading={promoteMutation.isPending}
                disabled={
                  selectedIds.size === 0 ||
                  (selectedPromoteCount > 0 &&
                    (!targetSemesterId || !targetDivisionId))
                }
                onClick={() => promoteMutation.mutate()}
              >
                Confirm Transition
              </Button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        <Stepper steps={STEPS} currentStep={step} />

        {step === 0 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <Select
                label="Source Academic Year"
                value={String(sourceYearId)}
                onChange={(e) => {
                  setSourceYearId(Number(e.target.value));
                  setSelectedIds(new Set());
                }}
                options={academicYears.map((y) => ({
                  value: String(y.id),
                  label: `${y.yearLabel}${y.isCurrent ? ' (Current)' : ''}`,
                }))}
              />
              <Select
                label="Course"
                value={String(sourceCourseId || '')}
                onChange={(e) => {
                  const crsId = Number(e.target.value);
                  setSourceCourseId(crsId);
                  const sems = semesters
                    .filter((s) => s.isActive && s.courseId === crsId)
                    .sort((a, b) => a.semesterNumber - b.semesterNumber);
                  const semId = sems[0]?.id ?? 0;
                  setSourceSemesterId(semId);
                  const divs = divisions
                    .filter((d) => d.isActive && d.semesterId === semId)
                    .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
                  const divId = divs[0]?.id ?? 0;
                  setSourceDivisionId(divId);
                  setRepeaterDivisionId(divId);
                  setSelectedIds(new Set());
                }}
                options={activeCourses.map((c) => ({
                  value: String(c.id),
                  label: `${c.courseCode} — ${c.courseName}`,
                }))}
              />
              <Select
                label="Source Semester"
                value={String(sourceSemesterId || '')}
                onChange={(e) => {
                  const semId = Number(e.target.value);
                  setSourceSemesterId(semId);
                  const divs = divisions
                    .filter((d) => d.isActive && d.semesterId === semId)
                    .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
                  const divId = divs[0]?.id ?? 0;
                  setSourceDivisionId(divId);
                  setRepeaterDivisionId(divId);
                  setSelectedIds(new Set());
                }}
                options={sourceSemesters.map((s) => ({
                  value: String(s.id),
                  label: s.semesterName,
                }))}
              />
              <Select
                label="Source Division"
                placeholder="All divisions"
                value={String(sourceDivisionId || '')}
                onChange={(e) => {
                  const dId = Number(e.target.value);
                  setSourceDivisionId(dId);
                  if (dId) setRepeaterDivisionId(dId);
                  setSelectedIds(new Set());
                }}
                options={sourceDivisions.map((d) => ({
                  value: String(d.id),
                  label: d.divisionName,
                }))}
              />
            </div>

            {isLastSemester ? (
              <div className="p-4 rounded-[14px] bg-[#FDECEC] border border-[#F5C6C6] flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-[#AE2E2E] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[14px] font-bold text-[#AE2E2E]">
                    Cannot Promote Final Semester
                  </p>
                  <p className="text-[13px] text-[#AE2E2E]/90 mt-0.5">
                    {selectedCourse?.courseCode}{' '}
                    {selectedSourceSemester?.semesterName} is the last semester
                    (duration: {selectedCourse?.durationSemesters} semesters).
                    Students in the final semester cannot be promoted to a
                    subsequent semester.
                  </p>
                </div>
              </div>
            ) : nextSemesters.length === 0 ? (
              <div className="p-4 rounded-[14px] bg-[#FEF3DA] border border-[#F5D89B] flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 text-[#A86D00] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[14px] font-bold text-[#A86D00]">
                    No Higher Semester Available
                  </p>
                  <p className="text-[13px] text-[#A86D00]/90 mt-0.5">
                    Create the next semester in Institution Masters before
                    promoting students from {selectedSourceSemester?.semesterName}.
                  </p>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-[14px] bg-[#FAFAFA] border border-[#ECECEC] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-[12px] bg-primary-100 text-primary-700 flex items-center justify-center">
                    <Users className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[14px] font-bold text-ink-900">
                      {loadingCohort
                        ? 'Checking eligible students...'
                        : `${activeEnrolments.length} Active Enrolment(s) Found`}
                    </p>
                    <p className="text-[12px] text-ink-500">
                      {selectedCourse?.courseCode} ·{' '}
                      {selectedSourceSemester?.semesterName}
                      {sourceDivisionId
                        ? ` · ${divisions.find((d) => d.id === sourceDivisionId)?.divisionName ?? ''}`
                        : ' · All divisions'}
                    </p>
                  </div>
                </div>
                <Badge variant="primary">
                  Next: {nextSemesters[0]?.semesterName}
                </Badge>
              </div>
            )}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-[12px] bg-[#FAFAFA] border border-[#ECECEC]">
              <Checkbox
                checked={allSelected}
                onChange={toggleAll}
                label={`Select all (${activeEnrolments.length})`}
              />
              <div className="flex flex-wrap items-center gap-2">
                <StatusChip tone="success" label={`Promote: ${selectedPromoteCount}`} />
                <StatusChip tone="warning" label={`Repeater: ${selectedRepeatCount}`} />
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={selectedIds.size === 0}
                  onClick={() => setSelectedBulkOutcome('PROMOTE')}
                >
                  Mark Selected Promote
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                  disabled={selectedIds.size === 0}
                  onClick={() => setSelectedBulkOutcome('REPEAT')}
                >
                  Mark Selected Repeater
                </Button>
              </div>
            </div>

            <div className="border border-[#ECECEC] rounded-[14px] overflow-hidden max-h-72 overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-[#FAFAFA] border-b border-[#ECECEC] sticky top-0 z-10">
                  <tr>
                    <th className="px-3.5 py-2.5 w-10"></th>
                    <th className="px-3.5 py-2.5 text-[11px] font-bold uppercase text-ink-500">
                      Roll No
                    </th>
                    <th className="px-3.5 py-2.5 text-[11px] font-bold uppercase text-ink-500">
                      Admission No
                    </th>
                    <th className="px-3.5 py-2.5 text-[11px] font-bold uppercase text-ink-500">
                      Student Name
                    </th>
                    <th className="px-3.5 py-2.5 text-[11px] font-bold uppercase text-ink-500">
                      Transition Outcome
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F0F2] text-[13px]">
                  {activeEnrolments.map((row) => {
                    const checked = selectedIds.has(row.enrolment.id);
                    const outcome = actionMap[row.enrolment.id] ?? 'PROMOTE';
                    return (
                      <tr key={row.enrolment.id}>
                        <td className="px-3.5 py-2.5">
                          <Checkbox
                            checked={checked}
                            onChange={(val) => {
                              setSelectedIds((prev) => {
                                const next = new Set(prev);
                                if (val) next.add(row.enrolment.id);
                                else next.delete(row.enrolment.id);
                                return next;
                              });
                            }}
                          />
                        </td>
                        <td className="px-3.5 py-2.5 font-bold tabular-nums text-ink-900">
                          {row.enrolment.rollNumber}
                        </td>
                        <td className="px-3.5 py-2.5 text-ink-700">
                          {row.student.admissionNumber}
                        </td>
                        <td className="px-3.5 py-2.5 font-bold text-ink-900">
                          {row.student.fullName}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <select
                            disabled={!checked}
                            value={outcome}
                            onChange={(e) =>
                              setActionMap((prev) => ({
                                ...prev,
                                [row.enrolment.id]: e.target.value as
                                  | 'PROMOTE'
                                  | 'REPEAT',
                              }))
                            }
                            aria-label={`Outcome for ${row.student.fullName}`}
                            className="h-8 px-2.5 rounded-[8px] border border-[#ECECEC] bg-white text-[12px] font-bold text-ink-900 disabled:opacity-40"
                          >
                            <option value="PROMOTE">
                              Promote to next semester
                            </option>
                            <option value="REPEAT">
                              Repeater (stay in same semester)
                            </option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {selectedPromoteCount > 0 && (
                <>
                  <Select
                    label={`Target Semester (${currentAcademicYear.yearLabel})`}
                    required
                    value={String(targetSemesterId || '')}
                    onChange={(e) => {
                      const nextSem = Number(e.target.value);
                      setTargetSemesterId(nextSem);
                      const tDivs = divisions
                        .filter((d) => d.isActive && d.semesterId === nextSem)
                        .sort((a, b) =>
                          a.divisionCode.localeCompare(b.divisionCode)
                        );
                      setTargetDivisionId(tDivs[0]?.id ?? 0);
                    }}
                    options={nextSemesters.map((s) => ({
                      value: String(s.id),
                      label: s.semesterName,
                    }))}
                  />
                  <Select
                    label="Target Division"
                    required
                    value={String(targetDivisionId || '')}
                    onChange={(e) => setTargetDivisionId(Number(e.target.value))}
                    options={targetDivisions.map((d) => ({
                      value: String(d.id),
                      label: d.divisionName,
                    }))}
                  />
                </>
              )}
              {selectedRepeatCount > 0 && (
                <Select
                  label={`Repeater Division (Stay in ${selectedSourceSemester?.semesterName})`}
                  required
                  value={String(repeaterDivisionId || '')}
                  onChange={(e) => setRepeaterDivisionId(Number(e.target.value))}
                  options={sourceDivisions.map((d) => ({
                    value: String(d.id),
                    label: d.divisionName,
                  }))}
                />
              )}
            </div>

            <div className="p-4 rounded-[14px] bg-[#FAFAFA] border border-[#ECECEC] space-y-2.5 text-[13px]">
              <div className="flex flex-wrap items-center gap-2 font-bold text-ink-900">
                <span>{selectedCourse?.courseCode}</span>
                <span>{selectedSourceSemester?.semesterName}</span>
                <ArrowRight className="h-4 w-4 text-primary-600" />
                {selectedPromoteCount > 0 && (
                  <StatusChip
                    label={`${selectedPromoteCount} Promoted -> ${targetSemObj?.semesterName ?? ''} ${targetDivObj?.divisionName ?? ''}`}
                    status="active"
                  />
                )}
                {selectedRepeatCount > 0 && (
                  <StatusChip
                    label={`${selectedRepeatCount} Repeater -> Stay in ${selectedSourceSemester?.semesterName ?? ''}`}
                    status="warning"
                  />
                )}
              </div>
              <p className="text-[12px] text-ink-500">
                Existing enrolments remain intact for historical transcripts and audit records, and all previously recorded marks stay preserved. New active enrolments will be created in {currentAcademicYear.yearLabel}.
              </p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
