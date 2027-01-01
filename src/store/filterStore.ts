import { create } from 'zustand';
import type { AcademicYear, FilterState, SemesterTerm } from '@/src/types';

export const ACADEMIC_YEAR_OPTIONS: AcademicYear[] = [
  {
    id: 3,
    collegeId: 1,
    yearLabel: '2026–27',
    startDate: '2026-06-01',
    endDate: '2027-05-31',
    status: 'CURRENT',
    isCurrent: true,
  },
  {
    id: 2,
    collegeId: 1,
    yearLabel: '2025–26',
    startDate: '2025-06-01',
    endDate: '2026-05-31',
    status: 'ARCHIVED',
    isCurrent: false,
  },
  {
    id: 1,
    collegeId: 1,
    yearLabel: '2024–25',
    startDate: '2024-06-01',
    endDate: '2025-05-31',
    status: 'ARCHIVED',
    isCurrent: false,
  },
];

interface FilterStoreState extends FilterState {
  availableYears: AcademicYear[];
  selectedYear: AcademicYear;
  isReadOnlyYear: boolean;
  setAvailableYears: (years: AcademicYear[]) => void;
  setAcademicYear: (yearId: number) => void;
  setProgrammeLevel: (programmeLevelId: number | null) => void;
  setCourse: (courseId: number | null) => void;
  setSemester: (semesterId: number | null) => void;
  setSemesterTerm: (semesterTerm: SemesterTerm | null) => void;
  setDivision: (divisionId: number | null) => void;
  setSubject: (subjectId: number | null) => void;
  setExamType: (examTypeId: number | null) => void;
  setSearchQuery: (query: string) => void;
  setLockedScope: (courseId: number, programmeLevelId: number | null) => void;
  resetAcademicFilters: (
    preserved?:
      | number
      | { courseId?: number | null; programmeLevelId?: number | null }
      | null
  ) => void;
  hydrateFromSearchParams: (params: URLSearchParams) => void;
  toSearchParams: () => URLSearchParams;
}

const DEFAULT_CURRENT_YEAR = ACADEMIC_YEAR_OPTIONS[0];

export const useFilterStore = create<FilterStoreState>((set, get) => ({
  academicYearId: DEFAULT_CURRENT_YEAR.id,
  programmeLevelId: null,
  courseId: null,
  semesterId: null,
  semesterTerm: null,
  divisionId: null,
  subjectId: null,
  examTypeId: null,
  searchQuery: '',
  availableYears: ACADEMIC_YEAR_OPTIONS,
  selectedYear: DEFAULT_CURRENT_YEAR,
  isReadOnlyYear: false,

  setAvailableYears: (years) => {
    const currentId = get().academicYearId;
    const found =
      years.find((y) => y.id === currentId) ??
      years.find((y) => y.isCurrent) ??
      years[0] ??
      DEFAULT_CURRENT_YEAR;
    set({
      availableYears: years,
      academicYearId: found.id,
      selectedYear: found,
      isReadOnlyYear: !found.isCurrent,
    });
  },

  setAcademicYear: (yearId) => {
    const found =
      get().availableYears.find((y) => y.id === yearId) ?? DEFAULT_CURRENT_YEAR;
    set({
      academicYearId: found.id,
      selectedYear: found,
      isReadOnlyYear: !found.isCurrent,
      // Reset dependent child filters when academic year changes
      semesterId: null,
      divisionId: null,
      subjectId: null,
    });
  },

  // Cascading resets (Rule 8: changing parent resets its children)
  setProgrammeLevel: (programmeLevelId) =>
    set({
      programmeLevelId,
      courseId: null,
      semesterId: null,
      divisionId: null,
      subjectId: null,
    }),

  setCourse: (courseId) =>
    set({
      courseId,
      semesterId: null,
      divisionId: null,
      subjectId: null,
    }),

  setSemester: (semesterId) =>
    set({
      semesterId,
      divisionId: null,
      subjectId: null,
    }),

  setSemesterTerm: (semesterTerm) =>
    set({
      semesterTerm,
      semesterId: null,
      divisionId: null,
    }),

  setDivision: (divisionId) =>
    set({
      divisionId,
      subjectId: null,
    }),

  setSubject: (subjectId) => set({ subjectId }),

  setExamType: (examTypeId) => set({ examTypeId }),

  setSearchQuery: (searchQuery) => set({ searchQuery }),

  setLockedScope: (courseId, programmeLevelId) =>
    set((state) => ({
      courseId,
      programmeLevelId,
      ...(state.courseId !== courseId
        ? { semesterId: null, divisionId: null, subjectId: null }
        : {}),
    })),

  resetAcademicFilters: (preserved = null) => {
    const preservedCourseId =
      typeof preserved === 'object' && preserved !== null
        ? preserved.courseId ?? null
        : preserved;
    const preservedProgrammeId =
      typeof preserved === 'object' && preserved !== null
        ? preserved.programmeLevelId ?? null
        : null;
    set({
      programmeLevelId: preservedProgrammeId,
      courseId: preservedCourseId,
      semesterId: null,
      semesterTerm: null,
      divisionId: null,
      subjectId: null,
      examTypeId: null,
      searchQuery: '',
    });
  },

  hydrateFromSearchParams: (params) => {
    const numOrNull = (key: string): number | null => {
      const val = params.get(key);
      if (!val) return null;
      const parsed = Number(val);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    };

    const yearId = numOrNull('year');
    const years = get().availableYears;
    const matchedYear = yearId
      ? years.find((y) => y.id === yearId) ?? get().selectedYear
      : get().selectedYear;

    const termParam = params.get('term');
    const semesterTerm: SemesterTerm | null =
      termParam === 'ODD' || termParam === 'EVEN' ? termParam : null;

    set({
      academicYearId: matchedYear.id,
      selectedYear: matchedYear,
      isReadOnlyYear: !matchedYear.isCurrent,
      programmeLevelId: numOrNull('level'),
      courseId: numOrNull('course'),
      semesterId: numOrNull('sem'),
      semesterTerm,
      divisionId: numOrNull('div'),
      subjectId: numOrNull('subj'),
      examTypeId: numOrNull('exam'),
      searchQuery: params.get('q') ?? '',
    });
  },

  toSearchParams: () => {
    const s = get();
    const params = new URLSearchParams();
    if (s.academicYearId) params.set('year', String(s.academicYearId));
    if (s.programmeLevelId) params.set('level', String(s.programmeLevelId));
    if (s.courseId) params.set('course', String(s.courseId));
    if (s.semesterId) params.set('sem', String(s.semesterId));
    if (s.semesterTerm) params.set('term', s.semesterTerm);
    if (s.divisionId) params.set('div', String(s.divisionId));
    if (s.subjectId) params.set('subj', String(s.subjectId));
    if (s.examTypeId) params.set('exam', String(s.examTypeId));
    if (s.searchQuery.trim()) params.set('q', s.searchQuery.trim());
    return params;
  },
}));
