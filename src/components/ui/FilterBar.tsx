import React, { useEffect, useMemo } from 'react';
import { RotateCcw } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { semesterTerm as getSemesterTerm } from '@/src/lib/academic';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';
import { Select } from './Select';
import { Button } from './Button';
import type {
  Course,
  Division,
  ExamType,
  ProgrammeLevel,
  Semester,
  SemesterTerm,
  Subject,
} from '@/src/types';

export interface FilterBarOptions {
  programmeLevels?: ProgrammeLevel[];
  courses?: Course[];
  semesters?: Semester[];
  divisions?: Division[];
  subjects?: Subject[];
  examTypes?: ExamType[];
}

export interface FilterBarProps {
  options: FilterBarOptions;
  showProgramme?: boolean;
  showCourse?: boolean;
  showSemester?: boolean;
  showTerm?: boolean;
  showDivision?: boolean;
  showSubject?: boolean;
  showExamType?: boolean;
  syncUrl?: boolean;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  options,
  showProgramme = true,
  showCourse = true,
  showSemester = true,
  showTerm = false,
  showDivision = true,
  showSubject = true,
  showExamType = true,
  syncUrl = true,
}) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const {
    availableYears,
    academicYearId,
    programmeLevelId,
    courseId,
    semesterId,
    semesterTerm,
    divisionId,
    subjectId,
    examTypeId,
    setAcademicYear,
    setProgrammeLevel,
    setCourse,
    setSemester,
    setSemesterTerm,
    setDivision,
    setSubject,
    setExamType,
    setLockedScope,
    resetAcademicFilters,
    hydrateFromSearchParams,
    toSearchParams,
  } = useFilterStore();

  const isSuperAdmin = scopeService.isSuperAdmin(user);
  const allowedCourseIds = useMemo(
    () => scopeService.getAllowedCourseIds(user),
    [user]
  );
  const lockedCourseId = useMemo(() => {
    if (
      !isSuperAdmin &&
      allowedCourseIds !== 'ALL' &&
      allowedCourseIds.length === 1
    ) {
      return allowedCourseIds[0];
    }
    return null;
  }, [isSuperAdmin, allowedCourseIds]);

  const lockedCourse = useMemo(
    () =>
      lockedCourseId !== null
        ? (options.courses ?? []).find((c) => c.id === lockedCourseId) ?? null
        : null,
    [lockedCourseId, options.courses]
  );
  const lockedProgrammeLevelId = lockedCourse?.programmeLevelId ?? null;
  const lockedTooltip = lockedCourse
    ? `Your portal is limited to ${lockedCourse.courseCode}`
    : lockedCourseId !== null
    ? 'Your portal is limited to your assigned course'
    : undefined;

  useEffect(() => {
    if (!syncUrl) return;
    if (searchParams.toString().length > 0) {
      hydrateFromSearchParams(searchParams);
    }
    // Only hydrate on mount if URL contains params
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scopedCourses = useMemo(
    () =>
      scopeService.filterByCourse(user, options.courses ?? [], (c) => c.id),
    [user, options.courses]
  );
  const scopedSemesters = useMemo(
    () =>
      scopeService.filterByCourse(user, options.semesters ?? [], (s) => s.courseId),
    [user, options.semesters]
  );
  const scopedDivisions = useMemo(
    () =>
      scopeService.filterByCourse(user, options.divisions ?? [], (d) => d.courseId),
    [user, options.divisions]
  );
  const scopedSubjects = useMemo(
    () =>
      scopeService.filterByCourse(user, options.subjects ?? [], (s) => s.courseId),
    [user, options.subjects]
  );

  // Auto-select and lock assigned course + programme level, and sanitize out-of-scope selections
  useEffect(() => {
    if (lockedCourseId !== null) {
      const targetProgId = lockedProgrammeLevelId ?? programmeLevelId;
      if (
        courseId !== lockedCourseId ||
        (lockedProgrammeLevelId !== null && programmeLevelId !== lockedProgrammeLevelId)
      ) {
        setLockedScope(lockedCourseId, targetProgId);
      }
    } else if (
      courseId !== null &&
      allowedCourseIds !== 'ALL' &&
      !allowedCourseIds.includes(courseId)
    ) {
      setCourse(null);
    }
  }, [
    lockedCourseId,
    lockedProgrammeLevelId,
    allowedCourseIds,
    courseId,
    programmeLevelId,
    setLockedScope,
    setCourse,
  ]);

  useEffect(() => {
    if (
      semesterId !== null &&
      (options.semesters ?? []).length > 0 &&
      !scopedSemesters.some((s) => s.id === semesterId)
    ) {
      setSemester(null);
    }
  }, [semesterId, options.semesters, scopedSemesters, setSemester]);

  useEffect(() => {
    if (
      divisionId !== null &&
      (options.divisions ?? []).length > 0 &&
      !scopedDivisions.some((d) => d.id === divisionId)
    ) {
      setDivision(null);
    }
  }, [divisionId, options.divisions, scopedDivisions, setDivision]);

  useEffect(() => {
    if (
      subjectId !== null &&
      (options.subjects ?? []).length > 0 &&
      !scopedSubjects.some((s) => s.id === subjectId)
    ) {
      setSubject(null);
    }
  }, [subjectId, options.subjects, scopedSubjects, setSubject]);

  useEffect(() => {
    if (!syncUrl) return;
    const nextParams = toSearchParams();
    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [
    academicYearId,
    programmeLevelId,
    courseId,
    semesterId,
    semesterTerm,
    divisionId,
    subjectId,
    examTypeId,
    syncUrl,
  ]);

  const effectiveCourseId = lockedCourseId ?? courseId;
  const effectiveProgrammeLevelId =
    lockedCourseId !== null ? lockedProgrammeLevelId : programmeLevelId;

  const visibleProgrammeLevels = useMemo(() => {
    const levels = options.programmeLevels ?? [];
    if (lockedCourseId !== null && lockedProgrammeLevelId !== null) {
      return levels.filter((p) => p.id === lockedProgrammeLevelId);
    }
    return levels;
  }, [options.programmeLevels, lockedCourseId, lockedProgrammeLevelId]);

  const filteredCourses = scopedCourses.filter((c) =>
    effectiveProgrammeLevelId ? c.programmeLevelId === effectiveProgrammeLevelId : true
  );
  const filteredSemesters = scopedSemesters.filter((s) => {
    if (!effectiveCourseId || s.courseId !== effectiveCourseId) return false;
    if (semesterTerm && getSemesterTerm(s.semesterNumber) !== semesterTerm) return false;
    return true;
  });
  const filteredDivisions = scopedDivisions.filter((d) =>
    semesterId ? d.semesterId === semesterId : false
  );
  const filteredSubjects = scopedSubjects.filter((s) =>
    effectiveCourseId ? s.courseId === effectiveCourseId : true
  );
  const orderedExamTypes = [...(options.examTypes ?? [])].sort((a, b) => {
    if (a.category === 'MAKEUP' && b.category !== 'MAKEUP') return 1;
    if (a.category !== 'MAKEUP' && b.category === 'MAKEUP') return -1;
    return a.defaultSequence - b.defaultSequence;
  });

  return (
    <div className="bg-white rounded-[18px] shadow-card border border-[#ECECEC]/70 p-4 no-print">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 items-end">
        <Select
          label="Academic Year"
          value={academicYearId ? String(academicYearId) : ''}
          onChange={(e) => setAcademicYear(Number(e.target.value))}
          options={availableYears.map((y) => ({
            value: String(y.id),
            label: y.isCurrent ? `${y.yearLabel} (Current)` : `${y.yearLabel} (Read-only)`,
          }))}
        />

        {showProgramme && (
          <div title={lockedTooltip} className="w-full">
            <Select
              label="Programme"
              placeholder={lockedCourseId !== null ? undefined : 'All Programmes'}
              disabled={lockedCourseId !== null}
              title={lockedTooltip}
              value={effectiveProgrammeLevelId ? String(effectiveProgrammeLevelId) : ''}
              onChange={(e) =>
                setProgrammeLevel(e.target.value ? Number(e.target.value) : null)
              }
              options={visibleProgrammeLevels.map((p) => ({
                value: String(p.id),
                label: `${p.levelCode} — ${p.levelName}`,
              }))}
            />
          </div>
        )}

        {showCourse && (
          <div title={lockedTooltip} className="w-full">
            <Select
              label="Course"
              placeholder={lockedCourseId !== null ? undefined : 'All Courses'}
              disabled={lockedCourseId !== null}
              title={lockedTooltip}
              value={effectiveCourseId ? String(effectiveCourseId) : ''}
              onChange={(e) =>
                setCourse(e.target.value ? Number(e.target.value) : null)
              }
              options={filteredCourses.map((c) => ({
                value: String(c.id),
                label:
                  lockedCourseId !== null
                    ? `${c.courseCode} — ${c.courseName}`
                    : c.courseCode,
              }))}
            />
          </div>
        )}

        {showTerm && (
          <Select
            label="Term"
            placeholder="All Terms"
            value={semesterTerm ?? ''}
            onChange={(e) =>
              setSemesterTerm(
                e.target.value ? (e.target.value as SemesterTerm) : null
              )
            }
            options={[
              { value: 'ODD', label: 'Odd semesters' },
              { value: 'EVEN', label: 'Even semesters' },
            ]}
          />
        )}

        {showSemester && (
          <Select
            label="Semester"
            placeholder={effectiveCourseId ? 'All Semesters' : 'Select Course'}
            disabled={!effectiveCourseId}
            value={semesterId ? String(semesterId) : ''}
            onChange={(e) =>
              setSemester(e.target.value ? Number(e.target.value) : null)
            }
            options={filteredSemesters.map((s) => ({
              value: String(s.id),
              label: s.semesterName,
            }))}
          />
        )}

        {showDivision && (
          <Select
            label="Division"
            placeholder={semesterId ? 'All Divisions' : 'Select Sem'}
            disabled={!semesterId}
            value={divisionId ? String(divisionId) : ''}
            onChange={(e) =>
              setDivision(e.target.value ? Number(e.target.value) : null)
            }
            options={filteredDivisions.map((d) => ({
              value: String(d.id),
              label: d.divisionName,
            }))}
          />
        )}

        {showSubject && (
          <Select
            label="Subject"
            placeholder="All Subjects"
            value={subjectId ? String(subjectId) : ''}
            onChange={(e) =>
              setSubject(e.target.value ? Number(e.target.value) : null)
            }
            options={filteredSubjects.map((s) => ({
              value: String(s.id),
              label: `${s.subjectCode} — ${s.subjectName}`,
            }))}
          />
        )}

        {showExamType && (
          <Select
            label="Exam Type"
            placeholder="All Exams"
            value={examTypeId ? String(examTypeId) : ''}
            onChange={(e) =>
              setExamType(e.target.value ? Number(e.target.value) : null)
            }
            options={orderedExamTypes.map((t) => ({
              value: String(t.id),
              label: t.examTypeName,
            }))}
          />
        )}

        <div className="flex items-end">
          <Button
            variant="secondary"
            size="md"
            className="w-full"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() =>
              resetAcademicFilters(
                lockedCourseId !== null
                  ? {
                      courseId: lockedCourseId,
                      programmeLevelId: lockedProgrammeLevelId,
                    }
                  : null
              )
            }
          >
            Clear filters
          </Button>
        </div>
      </div>
    </div>
  );
};
