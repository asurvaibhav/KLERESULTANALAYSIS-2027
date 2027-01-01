import React, { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  Building2,
  ClipboardCheck,
  Edit3,
  GraduationCap,
  Layers,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Split,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  ErrorState,
  Input,
  Modal,
  Select,
  StatusChip,
  Switch,
  Tabs,
  type DataTableColumn,
  type TabItem,
} from '@/src/components/ui';
import { useReadOnly } from '@/src/hooks/useReadOnly';
import { api, type MasterEntityType, type MasterUsageInfo } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type {
  College,
  Course,
  Division,
  ExamType,
  ProgrammeLevel,
  Semester,
  Subject,
} from '@/src/types';

type MasterTabId =
  | 'college'
  | 'programmeLevels'
  | 'courses'
  | 'semesters'
  | 'divisions'
  | 'subjects'
  | 'examTypes';

const collegeSchema = z.object({
  name: z.string().trim().min(3, 'Institution name is required (min 3 characters).'),
  collegeCode: z.string().trim().min(2, 'College code is required.').max(20),
  address: z.string().trim().min(4, 'Address is required.'),
  city: z.string().trim().min(2, 'City is required.'),
  state: z.string().trim().min(2, 'State is required.'),
  postalCode: z
    .string()
    .trim()
    .regex(/^\d{5,6}$/, 'Enter a valid 5 or 6 digit postal code.'),
  email: z.string().trim().email('Enter a valid institutional email address.'),
  phone: z.string().trim().min(7, 'Enter a valid phone number.').max(24),
  affiliationName: z.string().trim().min(3, 'Affiliation university is required.'),
});

const programmeLevelSchema = z.object({
  levelCode: z.enum(['UG', 'PG']),
  levelName: z.string().trim().min(2, 'Programme level name is required.'),
});

const courseSchema = z.object({
  programmeLevelId: z.number().int().min(1, 'Select a programme level.'),
  courseCode: z
    .string()
    .trim()
    .min(2, 'Course code is required.')
    .max(16, 'Course code cannot exceed 16 characters.'),
  courseName: z.string().trim().min(3, 'Course name is required.'),
  durationSemesters: z
    .number()
    .int()
    .min(1, 'Minimum 1 semester.')
    .max(12, 'Maximum 12 semesters.'),
});

const semesterSchema = z.object({
  programmeLevelId: z.number().int().min(1, 'Select a programme level.'),
  courseId: z.number().int().min(1, 'Select a course.'),
  semesterNumber: z
    .number()
    .int()
    .min(1, 'Semester number must be at least 1.')
    .max(12, 'Semester number cannot exceed 12.'),
  semesterName: z.string().trim().min(2, 'Semester name is required.'),
});

const divisionSchema = z.object({
  programmeLevelId: z.number().int().min(1, 'Select a programme level.'),
  courseId: z.number().int().min(1, 'Select a course.'),
  semesterId: z.number().int().min(1, 'Select a semester.'),
  divisionCode: z
    .string()
    .trim()
    .min(1, 'Division code is required.')
    .max(8, 'Keep division code concise (e.g. A, B).'),
  divisionName: z.string().trim().min(2, 'Division name is required.'),
});

const subjectSchema = z.object({
  programmeLevelId: z.number().int().min(1, 'Select a programme level.'),
  courseId: z.number().int().min(1, 'Select a course.'),
  subjectCode: z
    .string()
    .trim()
    .min(2, 'Subject code is required.')
    .max(18),
  subjectName: z.string().trim().min(3, 'Subject name is required.'),
  subjectCategory: z.enum(['core', 'elective', 'special']),
  credits: z
    .number()
    .min(1, 'Credits must be at least 1.')
    .max(10, 'Credits cannot exceed 10.'),
  isSpecialSubject: z.boolean(),
});

const examTypeSchema = z.object({
  examTypeCode: z.string().trim().min(2, 'Exam type code is required.').max(16),
  examTypeName: z.string().trim().min(2, 'Exam type name is required.'),
  category: z.enum(['INTERNAL', 'END_SEMESTER', 'MAKEUP']),
  defaultSequence: z
    .number()
    .int()
    .min(1, 'Sequence must be at least 1.')
    .max(20),
});

type CollegeFormValues = z.infer<typeof collegeSchema>;
type ProgrammeLevelFormValues = z.infer<typeof programmeLevelSchema>;
type CourseFormValues = z.infer<typeof courseSchema>;
type SemesterFormValues = z.infer<typeof semesterSchema>;
type DivisionFormValues = z.infer<typeof divisionSchema>;
type SubjectFormValues = z.infer<typeof subjectSchema>;
type ExamTypeFormValues = z.infer<typeof examTypeSchema>;

interface ToggleTarget {
  entityType: MasterEntityType;
  id: number;
  label: string;
  currentlyActive: boolean;
}

const VALID_MASTER_TABS = new Set<MasterTabId>([
  'college',
  'programmeLevels',
  'courses',
  'semesters',
  'divisions',
  'subjects',
  'examTypes',
]);

export const MastersPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const isSuperAdmin = scopeService.isSuperAdmin(user);
  const addToast = useUiStore((s) => s.addToast);
  const { isReadOnly, selectedYear, returnToCurrentYear } = useReadOnly();

  const tabParam = searchParams.get('tab') as MasterTabId | null;
  const initialTab: MasterTabId =
    tabParam && VALID_MASTER_TABS.has(tabParam) ? tabParam : 'college';

  const [activeTab, setActiveTab] = useState<MasterTabId>(initialTab);
  useEffect(() => {
    if (tabParam && VALID_MASTER_TABS.has(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [tabParam]);
  const [searchTerm, setSearchTerm] = useState('');
  const [editingCollege, setEditingCollege] = useState(false);

  // Modals
  const [levelModal, setLevelModal] = useState<{ open: boolean; item: ProgrammeLevel | null }>({
    open: false,
    item: null,
  });
  const [courseModal, setCourseModal] = useState<{ open: boolean; item: Course | null }>({
    open: false,
    item: null,
  });
  const [semesterModal, setSemesterModal] = useState<{ open: boolean; item: Semester | null }>({
    open: false,
    item: null,
  });
  const [divisionModal, setDivisionModal] = useState<{ open: boolean; item: Division | null }>({
    open: false,
    item: null,
  });
  const [subjectModal, setSubjectModal] = useState<{ open: boolean; item: Subject | null }>({
    open: false,
    item: null,
  });
  const [examTypeModal, setExamTypeModal] = useState<{ open: boolean; item: ExamType | null }>({
    open: false,
    item: null,
  });

  // Deactivate / Activate confirmation
  const [toggleTarget, setToggleTarget] = useState<ToggleTarget | null>(null);
  const [usageInfo, setUsageInfo] = useState<MasterUsageInfo | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);

  const {
    data: masters,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const invalidateMasters = () => {
    queryClient.invalidateQueries({ queryKey: ['masters'] });
    queryClient.invalidateQueries({ queryKey: ['audit'] });
  };

  // Lookups
  const levelMap = useMemo(
    () => new Map((masters?.programmeLevels ?? []).map((p) => [p.id, p])),
    [masters?.programmeLevels]
  );
  const courseMap = useMemo(
    () => new Map((masters?.courses ?? []).map((c) => [c.id, c])),
    [masters?.courses]
  );
  const semesterMap = useMemo(
    () => new Map((masters?.semesters ?? []).map((s) => [s.id, s])),
    [masters?.semesters]
  );

  const primaryCollege: College | null = masters?.colleges[0] ?? null;

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(user, masters?.courses),
    [user, masters?.courses]
  );
  const isSingleCoursePortal = scopeSummary.isSingleCourse && Boolean(scopeSummary.courseCode);
  const portalLockTooltip =
    isSingleCoursePortal && scopeSummary.courseCode
      ? `Your portal is limited to ${scopeSummary.courseCode}`
      : undefined;

  useEffect(() => {
    document.title = scopeSummary.courseCode
      ? `${scopeSummary.courseCode} Institution Masters · KLE College`
      : 'Institution Masters · KLE College';
  }, [scopeSummary.courseCode]);

  // College Profile form
  const collegeForm = useForm<CollegeFormValues>({
    resolver: zodResolver(collegeSchema),
    defaultValues: {
      name: '',
      collegeCode: '',
      address: '',
      city: '',
      state: '',
      postalCode: '',
      email: '',
      phone: '',
      affiliationName: '',
    },
  });

  useEffect(() => {
    if (primaryCollege) {
      collegeForm.reset({
        name: primaryCollege.name,
        collegeCode: primaryCollege.collegeCode,
        address: primaryCollege.address,
        city: primaryCollege.city,
        state: primaryCollege.state,
        postalCode: primaryCollege.postalCode,
        email: primaryCollege.email,
        phone: primaryCollege.phone,
        affiliationName: primaryCollege.affiliationName,
      });
    }
  }, [primaryCollege, collegeForm]);

  const saveCollegeMutation = useMutation({
    mutationFn: (values: CollegeFormValues) =>
      api.saveCollege(
        {
          id: primaryCollege?.id ?? 1,
          ...values,
        },
        user
      ),
    onSuccess: () => {
      invalidateMasters();
      setEditingCollege(false);
      addToast({ title: 'College profile updated', variant: 'success' });
    },
    onError: (err) => {
      addToast({
        title: 'Unable to update college profile',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  // Programme Level Form
  const levelForm = useForm<ProgrammeLevelFormValues>({
    resolver: zodResolver(programmeLevelSchema),
    defaultValues: { levelCode: 'UG', levelName: '' },
  });

  useEffect(() => {
    if (levelModal.open) {
      levelForm.reset({
        levelCode: levelModal.item?.levelCode ?? 'UG',
        levelName: levelModal.item?.levelName ?? '',
      });
    }
  }, [levelModal, levelForm]);

  const saveLevelMutation = useMutation({
    mutationFn: (values: ProgrammeLevelFormValues) =>
      api.saveProgrammeLevel(
        {
          id: levelModal.item?.id,
          ...values,
        },
        user
      ),
    onSuccess: (_, vars) => {
      invalidateMasters();
      setLevelModal({ open: false, item: null });
      addToast({
        title: levelModal.item
          ? `Updated ${vars.levelName}`
          : `Added ${vars.levelName}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save programme level',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  // Course Form
  const courseForm = useForm<CourseFormValues>({
    resolver: zodResolver(courseSchema),
    defaultValues: {
      programmeLevelId: 1,
      courseCode: '',
      courseName: '',
      durationSemesters: 6,
    },
  });

  useEffect(() => {
    if (courseModal.open) {
      const defaultLevel =
        courseModal.item?.programmeLevelId ??
        masters?.programmeLevels.find((p) => p.isActive)?.id ??
        1;
      courseForm.reset({
        programmeLevelId: defaultLevel,
        courseCode: courseModal.item?.courseCode ?? '',
        courseName: courseModal.item?.courseName ?? '',
        durationSemesters: courseModal.item?.durationSemesters ?? 6,
      });
    }
  }, [courseModal, courseForm, masters?.programmeLevels]);

  const saveCourseMutation = useMutation({
    mutationFn: (values: CourseFormValues) =>
      api.saveCourse(
        {
          id: courseModal.item?.id,
          collegeId: primaryCollege?.id ?? 1,
          ...values,
        },
        user
      ),
    onSuccess: (saved) => {
      invalidateMasters();
      setCourseModal({ open: false, item: null });
      addToast({
        title: courseModal.item
          ? `Updated course ${saved.courseCode}`
          : `Created course ${saved.courseCode}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save course',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  // Semester Form (cascading: programmeLevelId -> courseId)
  const semesterForm = useForm<SemesterFormValues>({
    resolver: zodResolver(semesterSchema),
    defaultValues: {
      programmeLevelId: 1,
      courseId: 1,
      semesterNumber: 1,
      semesterName: 'Semester 1',
    },
  });

  const watchedSemLevelId = Number(semesterForm.watch('programmeLevelId'));
  const semCoursesForLevel = useMemo(
    () =>
      (masters?.courses ?? []).filter(
        (c) =>
          c.programmeLevelId === watchedSemLevelId &&
          (c.isActive || c.id === semesterModal.item?.courseId)
      ),
    [masters?.courses, watchedSemLevelId, semesterModal.item]
  );

  useEffect(() => {
    if (semesterModal.open) {
      const existingCourse = semesterModal.item
        ? courseMap.get(semesterModal.item.courseId)
        : undefined;
      const firstActiveCourse = (masters?.courses ?? []).find((c) => c.isActive);
      const lvlId =
        existingCourse?.programmeLevelId ??
        firstActiveCourse?.programmeLevelId ??
        masters?.programmeLevels.find((p) => p.isActive)?.id ??
        1;
      const firstCourseId =
        semesterModal.item?.courseId ??
        (masters?.courses ?? []).find((c) => c.programmeLevelId === lvlId && c.isActive)?.id ??
        0;
      semesterForm.reset({
        programmeLevelId: lvlId,
        courseId: firstCourseId,
        semesterNumber: semesterModal.item?.semesterNumber ?? 1,
        semesterName: semesterModal.item?.semesterName ?? 'Semester 1',
      });
    }
  }, [semesterModal, semesterForm, courseMap, masters?.programmeLevels, masters?.courses]);

  const saveSemesterMutation = useMutation({
    mutationFn: (values: SemesterFormValues) =>
      api.saveSemester(
        {
          id: semesterModal.item?.id,
          courseId: values.courseId,
          semesterNumber: values.semesterNumber,
          semesterName: values.semesterName,
        },
        user
      ),
    onSuccess: (saved) => {
      invalidateMasters();
      setSemesterModal({ open: false, item: null });
      addToast({
        title: semesterModal.item
          ? `Updated ${saved.semesterName}`
          : `Added ${saved.semesterName}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save semester',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  // Division Form (cascading: programmeLevelId -> courseId -> semesterId)
  const divisionForm = useForm<DivisionFormValues>({
    resolver: zodResolver(divisionSchema),
    defaultValues: {
      programmeLevelId: 1,
      courseId: 1,
      semesterId: 1,
      divisionCode: 'A',
      divisionName: 'Division A',
    },
  });

  const watchedDivLevelId = Number(divisionForm.watch('programmeLevelId'));
  const watchedDivCourseId = Number(divisionForm.watch('courseId'));

  const divCoursesForLevel = useMemo(
    () =>
      (masters?.courses ?? []).filter(
        (c) =>
          c.programmeLevelId === watchedDivLevelId &&
          (c.isActive || c.id === divisionModal.item?.courseId)
      ),
    [masters?.courses, watchedDivLevelId, divisionModal.item]
  );

  const divSemestersForCourse = useMemo(
    () =>
      (masters?.semesters ?? []).filter(
        (s) =>
          s.courseId === watchedDivCourseId &&
          (s.isActive || s.id === divisionModal.item?.semesterId)
      ),
    [masters?.semesters, watchedDivCourseId, divisionModal.item]
  );

  useEffect(() => {
    if (divisionModal.open) {
      const existingCourse = divisionModal.item
        ? courseMap.get(divisionModal.item.courseId)
        : undefined;
      const firstActiveCourse = (masters?.courses ?? []).find((c) => c.isActive);
      const lvlId =
        existingCourse?.programmeLevelId ??
        firstActiveCourse?.programmeLevelId ??
        masters?.programmeLevels.find((p) => p.isActive)?.id ??
        1;
      const crsId =
        divisionModal.item?.courseId ??
        (masters?.courses ?? []).find((c) => c.programmeLevelId === lvlId && c.isActive)?.id ??
        0;
      const semId =
        divisionModal.item?.semesterId ??
        (masters?.semesters ?? []).find((s) => s.courseId === crsId && s.isActive)?.id ??
        0;
      divisionForm.reset({
        programmeLevelId: lvlId,
        courseId: crsId,
        semesterId: semId,
        divisionCode: divisionModal.item?.divisionCode ?? 'A',
        divisionName: divisionModal.item?.divisionName ?? 'Division A',
      });
    }
  }, [divisionModal, divisionForm, courseMap, masters?.programmeLevels, masters?.courses, masters?.semesters]);

  const saveDivisionMutation = useMutation({
    mutationFn: (values: DivisionFormValues) =>
      api.saveDivision(
        {
          id: divisionModal.item?.id,
          courseId: values.courseId,
          semesterId: values.semesterId,
          divisionCode: values.divisionCode,
          divisionName: values.divisionName,
        },
        user
      ),
    onSuccess: (saved) => {
      invalidateMasters();
      setDivisionModal({ open: false, item: null });
      addToast({
        title: divisionModal.item
          ? `Updated ${saved.divisionName}`
          : `Added ${saved.divisionName}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save division',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  // Subject Form (cascading: programmeLevelId -> courseId)
  const subjectForm = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectSchema),
    defaultValues: {
      programmeLevelId: 1,
      courseId: 1,
      subjectCode: '',
      subjectName: '',
      subjectCategory: 'core',
      credits: 4,
      isSpecialSubject: false,
    },
  });

  const watchedSubjLevelId = Number(subjectForm.watch('programmeLevelId'));
  const watchedSubjCategory = subjectForm.watch('subjectCategory');
  const watchedIsSpecial = subjectForm.watch('isSpecialSubject');

  const subjCoursesForLevel = useMemo(
    () =>
      (masters?.courses ?? []).filter(
        (c) =>
          c.programmeLevelId === watchedSubjLevelId &&
          (c.isActive || c.id === subjectModal.item?.courseId)
      ),
    [masters?.courses, watchedSubjLevelId, subjectModal.item]
  );

  useEffect(() => {
    if (subjectModal.open) {
      const existingCourse = subjectModal.item
        ? courseMap.get(subjectModal.item.courseId)
        : undefined;
      const firstActiveCourse = (masters?.courses ?? []).find((c) => c.isActive);
      const lvlId =
        existingCourse?.programmeLevelId ??
        firstActiveCourse?.programmeLevelId ??
        masters?.programmeLevels.find((p) => p.isActive)?.id ??
        1;
      const crsId =
        subjectModal.item?.courseId ??
        (masters?.courses ?? []).find((c) => c.programmeLevelId === lvlId && c.isActive)?.id ??
        0;
      subjectForm.reset({
        programmeLevelId: lvlId,
        courseId: crsId,
        subjectCode: subjectModal.item?.subjectCode ?? '',
        subjectName: subjectModal.item?.subjectName ?? '',
        subjectCategory: subjectModal.item?.subjectCategory ?? 'core',
        credits: subjectModal.item?.credits ?? 4,
        isSpecialSubject: subjectModal.item?.isSpecialSubject ?? false,
      });
    }
  }, [subjectModal, subjectForm, courseMap, masters?.programmeLevels, masters?.courses]);

  const saveSubjectMutation = useMutation({
    mutationFn: (values: SubjectFormValues) =>
      api.saveSubject(
        {
          id: subjectModal.item?.id,
          courseId: values.courseId,
          subjectCode: values.subjectCode,
          subjectName: values.subjectName,
          subjectCategory: values.subjectCategory,
          credits: values.credits,
          isSpecialSubject:
            values.subjectCategory === 'special' ? true : values.isSpecialSubject,
        },
        user
      ),
    onSuccess: (saved) => {
      invalidateMasters();
      setSubjectModal({ open: false, item: null });
      addToast({
        title: subjectModal.item
          ? `Updated ${saved.subjectCode}`
          : `Created subject ${saved.subjectCode}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save subject',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  // Exam Type Form
  const examTypeForm = useForm<ExamTypeFormValues>({
    resolver: zodResolver(examTypeSchema),
    defaultValues: {
      examTypeCode: '',
      examTypeName: '',
      category: 'INTERNAL',
      defaultSequence: 1,
    },
  });

  useEffect(() => {
    if (examTypeModal.open) {
      examTypeForm.reset({
        examTypeCode: examTypeModal.item?.examTypeCode ?? '',
        examTypeName: examTypeModal.item?.examTypeName ?? '',
        category: examTypeModal.item?.category ?? 'INTERNAL',
        defaultSequence: examTypeModal.item?.defaultSequence ?? 1,
      });
    }
  }, [examTypeModal, examTypeForm]);

  const saveExamTypeMutation = useMutation({
    mutationFn: (values: ExamTypeFormValues) =>
      api.saveExamType(
        {
          id: examTypeModal.item?.id,
          collegeId: primaryCollege?.id ?? 1,
          ...values,
        },
        user
      ),
    onSuccess: (saved) => {
      invalidateMasters();
      setExamTypeModal({ open: false, item: null });
      addToast({
        title: examTypeModal.item
          ? `Updated ${saved.examTypeName}`
          : `Created ${saved.examTypeName}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save exam type',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const openToggleConfirm = async (target: ToggleTarget) => {
    setToggleTarget(target);
    setUsageInfo(null);
    setUsageLoading(true);
    try {
      const info = await api.getMasterUsage(target.entityType, target.id);
      setUsageInfo(info);
    } catch {
      setUsageInfo(null);
    } finally {
      setUsageLoading(false);
    }
  };

  const toggleStatusMutation = useMutation({
    mutationFn: async (target: ToggleTarget) => {
      await api.toggleMasterStatus(target.entityType, target.id, user);
    },
    onSuccess: (_, target) => {
      invalidateMasters();
      setToggleTarget(null);
      addToast({
        title: target.currentlyActive
          ? `${target.label} deactivated`
          : `${target.label} activated`,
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

  const tabs: TabItem[] = useMemo(
    () => [
      { id: 'college', label: 'College Profile', icon: <Building2 className="h-4 w-4" /> },
      {
        id: 'programmeLevels',
        label: 'Programme Levels',
        count: masters?.programmeLevels.length,
        icon: <Layers className="h-4 w-4" />,
      },
      {
        id: 'courses',
        label: 'Courses',
        count: masters?.courses.length,
        icon: <GraduationCap className="h-4 w-4" />,
      },
      {
        id: 'semesters',
        label: 'Semesters',
        count: masters?.semesters.length,
        icon: <Layers className="h-4 w-4" />,
      },
      {
        id: 'divisions',
        label: 'Divisions',
        count: masters?.divisions.length,
        icon: <Split className="h-4 w-4" />,
      },
      {
        id: 'subjects',
        label: 'Subjects',
        count: masters?.subjects.length,
        icon: <BookOpen className="h-4 w-4" />,
      },
      {
        id: 'examTypes',
        label: 'Exam Types',
        count: masters?.examTypes.length,
        icon: <ClipboardCheck className="h-4 w-4" />,
      },
    ],
    [masters]
  );

  const q = searchTerm.trim().toLowerCase();

  const filteredLevels = useMemo(
    () =>
      (masters?.programmeLevels ?? []).filter(
        (p) =>
          !q ||
          p.levelCode.toLowerCase().includes(q) ||
          p.levelName.toLowerCase().includes(q)
      ),
    [masters?.programmeLevels, q]
  );

  const filteredCourses = useMemo(
    () =>
      (masters?.courses ?? []).filter((c) => {
        if (!q) return true;
        const lvl = levelMap.get(c.programmeLevelId)?.levelCode ?? '';
        return (
          c.courseCode.toLowerCase().includes(q) ||
          c.courseName.toLowerCase().includes(q) ||
          lvl.toLowerCase().includes(q)
        );
      }),
    [masters?.courses, levelMap, q]
  );

  const filteredSemesters = useMemo(
    () =>
      (masters?.semesters ?? []).filter((s) => {
        if (!q) return true;
        const c = courseMap.get(s.courseId);
        return (
          s.semesterName.toLowerCase().includes(q) ||
          String(s.semesterNumber).includes(q) ||
          (c?.courseCode.toLowerCase().includes(q) ?? false)
        );
      }),
    [masters?.semesters, courseMap, q]
  );

  const filteredDivisions = useMemo(
    () =>
      (masters?.divisions ?? []).filter((d) => {
        if (!q) return true;
        const c = courseMap.get(d.courseId);
        const s = semesterMap.get(d.semesterId);
        return (
          d.divisionCode.toLowerCase().includes(q) ||
          d.divisionName.toLowerCase().includes(q) ||
          (c?.courseCode.toLowerCase().includes(q) ?? false) ||
          (s?.semesterName.toLowerCase().includes(q) ?? false)
        );
      }),
    [masters?.divisions, courseMap, semesterMap, q]
  );

  const filteredSubjects = useMemo(
    () =>
      (masters?.subjects ?? []).filter((s) => {
        if (!q) return true;
        const c = courseMap.get(s.courseId);
        return (
          s.subjectCode.toLowerCase().includes(q) ||
          s.subjectName.toLowerCase().includes(q) ||
          s.subjectCategory.toLowerCase().includes(q) ||
          (c?.courseCode.toLowerCase().includes(q) ?? false)
        );
      }),
    [masters?.subjects, courseMap, q]
  );

  const filteredExamTypes = useMemo(
    () =>
      (masters?.examTypes ?? []).filter(
        (e) =>
          !q ||
          e.examTypeCode.toLowerCase().includes(q) ||
          e.examTypeName.toLowerCase().includes(q) ||
          e.category.toLowerCase().includes(q)
      ),
    [masters?.examTypes, q]
  );

  const isSharedTab =
    activeTab === 'college' ||
    activeTab === 'programmeLevels' ||
    activeTab === 'courses' ||
    activeTab === 'examTypes';
  const isSharedReadOnly = isSharedTab && !isSuperAdmin;

  const renderSearchToolbar = (
    addLabel: string,
    onAdd: () => void,
    sharedMaster = false
  ) => (
    <div className="flex flex-wrap items-center justify-between gap-2 w-full">
      <div className="relative w-full sm:w-72">
        <Search className="h-4 w-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Search records..."
          className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
        />
      </div>
      {(!sharedMaster || isSuperAdmin) && (
        <Button
          size="sm"
          leftIcon={<Plus className="h-4 w-4" />}
          disabled={isReadOnly}
          onClick={onAdd}
        >
          {addLabel}
        </Button>
      )}
    </div>
  );

  const renderStatusActions = (
    entityType: MasterEntityType,
    id: number,
    label: string,
    isActive: boolean,
    onEdit: () => void,
    sharedMaster = false
  ) => {
    if (sharedMaster && !isSuperAdmin) {
      return (
        <span className="text-[12px] text-ink-400">Read-only</span>
      );
    }
    return (
      <div className="inline-flex items-center justify-end gap-1.5">
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<Edit3 className="h-3.5 w-3.5" />}
          disabled={isReadOnly}
          onClick={onEdit}
        >
          Edit
        </Button>
        <Button
          size="sm"
          variant={isActive ? 'ghost' : 'secondary'}
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
          disabled={isReadOnly}
          onClick={() =>
            openToggleConfirm({
              entityType,
              id,
              label,
              currentlyActive: isActive,
            })
          }
        >
          {isActive ? 'Deactivate' : 'Activate'}
        </Button>
      </div>
    );
  };

  // Columns
  const levelColumns: DataTableColumn<ProgrammeLevel>[] = [
    {
      key: 'code',
      header: 'Level Code',
      sortable: true,
      sortValue: (r) => r.levelCode,
      render: (r) => <span className="font-bold text-ink-900">{r.levelCode}</span>,
    },
    {
      key: 'name',
      header: 'Programme Level Name',
      sortable: true,
      sortValue: (r) => r.levelName,
      render: (r) => r.levelName,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => (r.isActive ? 'Active' : 'Inactive'),
      render: (r) => (
        <StatusChip
          label={r.isActive ? 'Active' : 'Inactive'}
          status={r.isActive ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  const courseColumns: DataTableColumn<Course>[] = [
    {
      key: 'code',
      header: 'Course Code',
      sortable: true,
      sortValue: (r) => r.courseCode,
      render: (r) => <span className="font-bold text-ink-900">{r.courseCode}</span>,
    },
    {
      key: 'name',
      header: 'Course Name',
      sortable: true,
      sortValue: (r) => r.courseName,
      render: (r) => r.courseName,
    },
    {
      key: 'level',
      header: 'Level',
      sortable: true,
      sortValue: (r) => levelMap.get(r.programmeLevelId)?.levelCode ?? '',
      render: (r) => {
        const lvl = levelMap.get(r.programmeLevelId);
        return lvl ? (
          <Badge variant="outline">
            {lvl.levelCode} — {lvl.levelName}
          </Badge>
        ) : (
          '—'
        );
      },
    },
    {
      key: 'duration',
      header: 'Duration',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.durationSemesters,
      render: (r) => `${r.durationSemesters} semesters`,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => (r.isActive ? 'Active' : 'Inactive'),
      render: (r) => (
        <StatusChip
          label={r.isActive ? 'Active' : 'Inactive'}
          status={r.isActive ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  const semesterColumns: DataTableColumn<Semester>[] = [
    {
      key: 'course',
      header: 'Course',
      sortable: true,
      sortValue: (r) => courseMap.get(r.courseId)?.courseCode ?? '',
      render: (r) => {
        const c = courseMap.get(r.courseId);
        return (
          <span className="font-bold text-ink-900">
            {c ? `${c.courseCode} — ${c.courseName}` : '—'}
          </span>
        );
      },
    },
    {
      key: 'number',
      header: 'Semester No.',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.semesterNumber,
      render: (r) => r.semesterNumber,
    },
    {
      key: 'name',
      header: 'Semester Name',
      sortable: true,
      sortValue: (r) => r.semesterName,
      render: (r) => r.semesterName,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => (r.isActive ? 'Active' : 'Inactive'),
      render: (r) => (
        <StatusChip
          label={r.isActive ? 'Active' : 'Inactive'}
          status={r.isActive ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  const divisionColumns: DataTableColumn<Division>[] = [
    {
      key: 'course',
      header: 'Course',
      sortable: true,
      sortValue: (r) => courseMap.get(r.courseId)?.courseCode ?? '',
      render: (r) => (
        <span className="font-bold text-ink-900">
          {courseMap.get(r.courseId)?.courseCode ?? '—'}
        </span>
      ),
    },
    {
      key: 'semester',
      header: 'Semester',
      sortable: true,
      sortValue: (r) => semesterMap.get(r.semesterId)?.semesterNumber ?? 0,
      render: (r) => semesterMap.get(r.semesterId)?.semesterName ?? '—',
    },
    {
      key: 'code',
      header: 'Code',
      sortable: true,
      sortValue: (r) => r.divisionCode,
      render: (r) => <Badge variant="primary">{r.divisionCode}</Badge>,
    },
    {
      key: 'name',
      header: 'Division Name',
      sortable: true,
      sortValue: (r) => r.divisionName,
      render: (r) => r.divisionName,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => (r.isActive ? 'Active' : 'Inactive'),
      render: (r) => (
        <StatusChip
          label={r.isActive ? 'Active' : 'Inactive'}
          status={r.isActive ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  const subjectColumns: DataTableColumn<Subject>[] = [
    {
      key: 'code',
      header: 'Subject Code',
      sortable: true,
      sortValue: (r) => r.subjectCode,
      render: (r) => <span className="font-bold text-ink-900">{r.subjectCode}</span>,
    },
    {
      key: 'name',
      header: 'Subject Name',
      sortable: true,
      sortValue: (r) => r.subjectName,
      render: (r) => (
        <div className="inline-flex items-center gap-2 flex-wrap">
          <span>{r.subjectName}</span>
          {r.subjectName.trim().toUpperCase() === r.subjectCode.trim().toUpperCase() && (
            <Badge variant="default">Full name needed</Badge>
          )}
        </div>
      ),
    },
    {
      key: 'course',
      header: 'Course',
      sortable: true,
      sortValue: (r) => courseMap.get(r.courseId)?.courseCode ?? '',
      render: (r) => courseMap.get(r.courseId)?.courseCode ?? '—',
    },
    {
      key: 'category',
      header: 'Category',
      sortable: true,
      sortValue: (r) => r.subjectCategory,
      render: (r) => (
        <div className="inline-flex items-center gap-1.5">
          <Badge variant={r.subjectCategory === 'core' ? 'outline' : 'primary'}>
            {r.subjectCategory.toUpperCase()}
          </Badge>
          {r.isSpecialSubject && <Badge variant="default">Special</Badge>}
        </div>
      ),
    },
    {
      key: 'credits',
      header: 'Credits',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.credits,
      render: (r) => r.credits,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => (r.isActive ? 'Active' : 'Inactive'),
      render: (r) => (
        <StatusChip
          label={r.isActive ? 'Active' : 'Inactive'}
          status={r.isActive ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  const examTypeColumns: DataTableColumn<ExamType>[] = [
    {
      key: 'code',
      header: 'Code',
      sortable: true,
      sortValue: (r) => r.examTypeCode,
      render: (r) => <span className="font-bold text-ink-900">{r.examTypeCode}</span>,
    },
    {
      key: 'name',
      header: 'Exam Type Name',
      sortable: true,
      sortValue: (r) => r.examTypeName,
      render: (r) => r.examTypeName,
    },
    {
      key: 'category',
      header: 'Category',
      sortable: true,
      sortValue: (r) => r.category,
      render: (r) => (
        <Badge
          variant={r.category === 'END_SEMESTER' ? 'primary' : 'outline'}
          className={
            r.category === 'MAKEUP'
              ? 'border-amber-300 bg-amber-50 text-amber-800'
              : undefined
          }
        >
          {r.category === 'END_SEMESTER'
            ? 'End Semester'
            : r.category === 'MAKEUP'
            ? 'Makeup Exam'
            : 'Internal Assessment'}
        </Badge>
      ),
    },
    {
      key: 'sequence',
      header: 'Default Sequence',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.defaultSequence,
      render: (r) => r.defaultSequence,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => (r.isActive ? 'Active' : 'Inactive'),
      render: (r) => (
        <StatusChip
          label={r.isActive ? 'Active' : 'Inactive'}
          status={r.isActive ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  if (isError) {
    return (
      <ErrorState
        title="Unable to load Institution Masters"
        message={error instanceof Error ? error.message : 'Please try again.'}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Institution Masters"
        subtitle="Manage college profile, programme levels, courses, semesters, divisions, subjects, and examination categories."
        breadcrumbs={[{ label: 'Administration' }, { label: 'Institution Masters' }]}
      />

      {isReadOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[14px] bg-[#FEF3DA] border border-[#F5D692] text-[#8B5900] text-[13px]">
          <div className="flex items-center gap-2 font-bold">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Viewing archived Academic Year {selectedYear.yearLabel}. Master data modifications are disabled in read-only mode.
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={returnToCurrentYear}>
            Switch to current year
          </Button>
        </div>
      )}

      <Tabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={(tab) => {
          setActiveTab(tab as MasterTabId);
          setSearchTerm('');
        }}
      />

      {isSharedReadOnly && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-[14px] bg-[#FAFAFA] border border-[#ECECEC] text-ink-700 text-[13px]">
          <Lock className="h-4 w-4 text-ink-500 shrink-0" />
          <span>
            Managed by the Super Admin. Shared institutional master — read-only in this portal.
          </span>
        </div>
      )}

      {activeTab === 'college' && (
        <Card>
          <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#ECECEC]">
            <div>
              <h2 className="text-[18px] font-bold text-ink-900">
                College Profile
              </h2>
              <p className="text-[13px] text-ink-500 mt-0.5">
                Official institutional metadata used across result sheets, exports, and headers.
              </p>
            </div>
            {!editingCollege && isSuperAdmin && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Edit3 className="h-4 w-4" />}
                disabled={isReadOnly || isLoading}
                onClick={() => setEditingCollege(true)}
              >
                Edit profile
              </Button>
            )}
          </div>

          {editingCollege ? (
            <form
              onSubmit={collegeForm.handleSubmit((vals) =>
                saveCollegeMutation.mutate(vals)
              )}
              className="pt-5 space-y-5"
              noValidate
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Input
                  label="Institution Name"
                  required
                  error={collegeForm.formState.errors.name?.message}
                  {...collegeForm.register('name')}
                />
                <Input
                  label="College Code"
                  required
                  error={collegeForm.formState.errors.collegeCode?.message}
                  {...collegeForm.register('collegeCode')}
                />
                <Input
                  label="Affiliated University"
                  required
                  error={collegeForm.formState.errors.affiliationName?.message}
                  {...collegeForm.register('affiliationName')}
                />
                <Input
                  label="Official Email"
                  type="email"
                  required
                  error={collegeForm.formState.errors.email?.message}
                  {...collegeForm.register('email')}
                />
                <Input
                  label="Phone Number"
                  required
                  error={collegeForm.formState.errors.phone?.message}
                  {...collegeForm.register('phone')}
                />
                <Input
                  label="Campus Address"
                  required
                  error={collegeForm.formState.errors.address?.message}
                  {...collegeForm.register('address')}
                />
                <Input
                  label="City"
                  required
                  error={collegeForm.formState.errors.city?.message}
                  {...collegeForm.register('city')}
                />
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    label="State"
                    required
                    error={collegeForm.formState.errors.state?.message}
                    {...collegeForm.register('state')}
                  />
                  <Input
                    label="Postal Code"
                    required
                    error={collegeForm.formState.errors.postalCode?.message}
                    {...collegeForm.register('postalCode')}
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={saveCollegeMutation.isPending}
                  onClick={() => {
                    collegeForm.reset();
                    setEditingCollege(false);
                  }}
                >
                  Cancel
                </Button>
                <Button type="submit" loading={saveCollegeMutation.isPending}>
                  Save changes
                </Button>
              </div>
            </form>
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5 pt-5">
              <div>
                <dt className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                  Institution Name
                </dt>
                <dd className="text-[14px] font-bold text-ink-900 mt-1">
                  {primaryCollege?.name ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                  College Code
                </dt>
                <dd className="text-[14px] text-ink-900 mt-1">
                  {primaryCollege?.collegeCode ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                  Affiliated University
                </dt>
                <dd className="text-[14px] text-ink-900 mt-1">
                  {primaryCollege?.affiliationName ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                  Address
                </dt>
                <dd className="text-[14px] text-ink-900 mt-1">
                  {primaryCollege
                    ? `${primaryCollege.address}, ${primaryCollege.city}, ${primaryCollege.state} — ${primaryCollege.postalCode}`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                  Official Email
                </dt>
                <dd className="text-[14px] text-ink-900 mt-1">
                  {primaryCollege?.email ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500">
                  Phone Number
                </dt>
                <dd className="text-[14px] text-ink-900 mt-1">
                  {primaryCollege?.phone ?? '—'}
                </dd>
              </div>
            </dl>
          )}
        </Card>
      )}

      {activeTab === 'programmeLevels' && (
        <DataTable
          data={filteredLevels}
          columns={levelColumns}
          rowKey={(r) => r.id}
          loading={isLoading}
          toolbar={renderSearchToolbar(
            'Add Programme Level',
            () => setLevelModal({ open: true, item: null }),
            true
          )}
          emptyTitle="No programme levels found"
          rowActions={(r) =>
            renderStatusActions(
              'programmeLevel',
              r.id,
              r.levelName,
              r.isActive,
              () => setLevelModal({ open: true, item: r }),
              true
            )
          }
        />
      )}

      {activeTab === 'courses' && (
        <DataTable
          data={filteredCourses}
          columns={courseColumns}
          rowKey={(r) => r.id}
          loading={isLoading}
          toolbar={renderSearchToolbar(
            'Add Course',
            () => setCourseModal({ open: true, item: null }),
            true
          )}
          emptyTitle="No courses found"
          rowActions={(r) =>
            renderStatusActions(
              'course',
              r.id,
              `${r.courseCode} (${r.courseName})`,
              r.isActive,
              () => setCourseModal({ open: true, item: r }),
              true
            )
          }
        />
      )}

      {activeTab === 'semesters' && (
        <DataTable
          data={filteredSemesters}
          columns={semesterColumns}
          rowKey={(r) => r.id}
          loading={isLoading}
          toolbar={renderSearchToolbar('Add Semester', () =>
            setSemesterModal({ open: true, item: null })
          )}
          emptyTitle="No semesters found"
          rowActions={(r) => {
            const c = courseMap.get(r.courseId);
            return renderStatusActions(
              'semester',
              r.id,
              `${c ? `${c.courseCode} ` : ''}${r.semesterName}`,
              r.isActive,
              () => setSemesterModal({ open: true, item: r })
            );
          }}
        />
      )}

      {activeTab === 'divisions' && (
        <DataTable
          data={filteredDivisions}
          columns={divisionColumns}
          rowKey={(r) => r.id}
          loading={isLoading}
          toolbar={renderSearchToolbar('Add Division', () =>
            setDivisionModal({ open: true, item: null })
          )}
          emptyTitle="No divisions found"
          rowActions={(r) => {
            const c = courseMap.get(r.courseId);
            return renderStatusActions(
              'division',
              r.id,
              `${c ? `${c.courseCode} ` : ''}${r.divisionName}`,
              r.isActive,
              () => setDivisionModal({ open: true, item: r })
            );
          }}
        />
      )}

      {activeTab === 'subjects' && (
        <DataTable
          data={filteredSubjects}
          columns={subjectColumns}
          rowKey={(r) => r.id}
          loading={isLoading}
          toolbar={renderSearchToolbar('Add Subject', () =>
            setSubjectModal({ open: true, item: null })
          )}
          emptyTitle="No subjects found"
          rowActions={(r) =>
            renderStatusActions(
              'subject',
              r.id,
              `${r.subjectCode} — ${r.subjectName}`,
              r.isActive,
              () => setSubjectModal({ open: true, item: r })
            )
          }
        />
      )}

      {activeTab === 'examTypes' && (
        <DataTable
          data={filteredExamTypes}
          columns={examTypeColumns}
          rowKey={(r) => r.id}
          loading={isLoading}
          toolbar={renderSearchToolbar(
            'Add Exam Type',
            () => setExamTypeModal({ open: true, item: null }),
            true
          )}
          emptyTitle="No exam types found"
          rowActions={(r) =>
            renderStatusActions(
              'examType',
              r.id,
              r.examTypeName,
              r.isActive,
              () => setExamTypeModal({ open: true, item: r }),
              true
            )
          }
        />
      )}

      {/* Programme Level Modal */}
      <Modal
        open={levelModal.open}
        onClose={() => setLevelModal({ open: false, item: null })}
        title={levelModal.item ? 'Edit Programme Level' : 'Add Programme Level'}
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setLevelModal({ open: false, item: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveLevelMutation.isPending}
              onClick={levelForm.handleSubmit((vals) =>
                saveLevelMutation.mutate(vals)
              )}
            >
              {levelModal.item ? 'Save changes' : 'Create level'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <Select
            label="Level Code"
            required
            options={[
              { value: 'UG', label: 'UG (Undergraduate)' },
              { value: 'PG', label: 'PG (Postgraduate)' },
            ]}
            error={levelForm.formState.errors.levelCode?.message}
            {...levelForm.register('levelCode')}
          />
          <Input
            label="Programme Level Name"
            required
            placeholder="e.g. Undergraduate"
            error={levelForm.formState.errors.levelName?.message}
            {...levelForm.register('levelName')}
          />
        </form>
      </Modal>

      {/* Course Modal */}
      <Modal
        open={courseModal.open}
        onClose={() => setCourseModal({ open: false, item: null })}
        title={courseModal.item ? 'Edit Course' : 'Add Course'}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setCourseModal({ open: false, item: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveCourseMutation.isPending}
              onClick={courseForm.handleSubmit((vals) =>
                saveCourseMutation.mutate(vals)
              )}
            >
              {courseModal.item ? 'Save changes' : 'Create course'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <Select
            label="Programme Level"
            required
            options={(masters?.programmeLevels ?? [])
              .filter((p) => p.isActive || p.id === courseModal.item?.programmeLevelId)
              .map((p) => ({
                value: String(p.id),
                label: `${p.levelCode} — ${p.levelName}`,
              }))}
            error={courseForm.formState.errors.programmeLevelId?.message}
            {...courseForm.register('programmeLevelId', {
              setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
            })}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Course Code"
              required
              placeholder="e.g. BCA"
              helperText="Unique per college"
              error={courseForm.formState.errors.courseCode?.message}
              {...courseForm.register('courseCode')}
            />
            <Input
              label="Duration (Semesters)"
              type="number"
              min={1}
              max={12}
              required
              error={courseForm.formState.errors.durationSemesters?.message}
              {...courseForm.register('durationSemesters', {
                setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
              })}
            />
          </div>
          <Input
            label="Course Name"
            required
            placeholder="e.g. Bachelor of Computer Applications"
            error={courseForm.formState.errors.courseName?.message}
            {...courseForm.register('courseName')}
          />
        </form>
      </Modal>

      {/* Semester Modal */}
      <Modal
        open={semesterModal.open}
        onClose={() => setSemesterModal({ open: false, item: null })}
        title={semesterModal.item ? 'Edit Semester' : 'Add Semester'}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setSemesterModal({ open: false, item: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveSemesterMutation.isPending}
              onClick={semesterForm.handleSubmit((vals) =>
                saveSemesterMutation.mutate(vals)
              )}
            >
              {semesterModal.item ? 'Save changes' : 'Create semester'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <div title={portalLockTooltip}>
            <Select
              label="Programme Level"
              required
              disabled={isSingleCoursePortal}
              options={(masters?.programmeLevels ?? [])
                .filter((p) => p.isActive)
                .map((p) => ({
                  value: String(p.id),
                  label: `${p.levelCode} — ${p.levelName}`,
                }))}
              error={semesterForm.formState.errors.programmeLevelId?.message}
              value={String(watchedSemLevelId || '')}
              onChange={(e) => {
                const nextLvl = Number(e.target.value);
                semesterForm.setValue('programmeLevelId', nextLvl);
                const firstCourse = (masters?.courses ?? []).find(
                  (c) => c.programmeLevelId === nextLvl && c.isActive
                );
                semesterForm.setValue('courseId', firstCourse?.id ?? 0);
              }}
            />
          </div>
          <div title={portalLockTooltip}>
            <Select
              label="Course"
              required
              disabled={isSingleCoursePortal}
              placeholder="Select course"
              options={semCoursesForLevel.map((c) => ({
                value: String(c.id),
                label: `${c.courseCode} — ${c.courseName}`,
              }))}
              error={semesterForm.formState.errors.courseId?.message}
              {...semesterForm.register('courseId', {
                setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
              })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Semester Number"
              type="number"
              min={1}
              max={12}
              required
              helperText="Unique per course"
              error={semesterForm.formState.errors.semesterNumber?.message}
              {...semesterForm.register('semesterNumber', {
                setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
                onChange: (e) => {
                  const num = Number(e.target.value);
                  if (!semesterModal.item && Number.isFinite(num) && num > 0) {
                    semesterForm.setValue('semesterName', `Semester ${num}`);
                  }
                },
              })}
            />
            <Input
              label="Semester Name"
              required
              placeholder="e.g. Semester 1"
              error={semesterForm.formState.errors.semesterName?.message}
              {...semesterForm.register('semesterName')}
            />
          </div>
        </form>
      </Modal>

      {/* Division Modal */}
      <Modal
        open={divisionModal.open}
        onClose={() => setDivisionModal({ open: false, item: null })}
        title={divisionModal.item ? 'Edit Division' : 'Add Division'}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setDivisionModal({ open: false, item: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveDivisionMutation.isPending}
              onClick={divisionForm.handleSubmit((vals) =>
                saveDivisionMutation.mutate(vals)
              )}
            >
              {divisionModal.item ? 'Save changes' : 'Create division'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <div title={portalLockTooltip}>
            <Select
              label="Programme Level"
              required
              disabled={isSingleCoursePortal}
              options={(masters?.programmeLevels ?? [])
                .filter((p) => p.isActive)
                .map((p) => ({
                  value: String(p.id),
                  label: `${p.levelCode} — ${p.levelName}`,
                }))}
              error={divisionForm.formState.errors.programmeLevelId?.message}
              value={String(watchedDivLevelId || '')}
              onChange={(e) => {
                const nextLvl = Number(e.target.value);
                divisionForm.setValue('programmeLevelId', nextLvl);
                const firstCourse = (masters?.courses ?? []).find(
                  (c) => c.programmeLevelId === nextLvl && c.isActive
                );
                const crsId = firstCourse?.id ?? 0;
                divisionForm.setValue('courseId', crsId);
                const firstSem = (masters?.semesters ?? []).find(
                  (s) => s.courseId === crsId && s.isActive
                );
                divisionForm.setValue('semesterId', firstSem?.id ?? 0);
              }}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div title={portalLockTooltip}>
              <Select
                label="Course"
                required
                disabled={isSingleCoursePortal}
                placeholder="Select course"
                options={divCoursesForLevel.map((c) => ({
                  value: String(c.id),
                  label: `${c.courseCode} — ${c.courseName}`,
                }))}
                error={divisionForm.formState.errors.courseId?.message}
                value={String(watchedDivCourseId || '')}
                onChange={(e) => {
                  const crsId = Number(e.target.value);
                  divisionForm.setValue('courseId', crsId);
                  const firstSem = (masters?.semesters ?? []).find(
                    (s) => s.courseId === crsId && s.isActive
                  );
                  divisionForm.setValue('semesterId', firstSem?.id ?? 0);
                }}
              />
            </div>
            <Select
              label="Semester"
              required
              placeholder="Select semester"
              options={divSemestersForCourse.map((s) => ({
                value: String(s.id),
                label: s.semesterName,
              }))}
              error={divisionForm.formState.errors.semesterId?.message}
              {...divisionForm.register('semesterId', {
                setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
              })}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Division Code"
              required
              placeholder="e.g. A"
              error={divisionForm.formState.errors.divisionCode?.message}
              {...divisionForm.register('divisionCode', {
                onChange: (e) => {
                  const val = String(e.target.value).trim().toUpperCase();
                  if (!divisionModal.item && val) {
                    divisionForm.setValue('divisionName', `Division ${val}`);
                  }
                },
              })}
            />
            <Input
              label="Division Name"
              required
              placeholder="e.g. Division A"
              error={divisionForm.formState.errors.divisionName?.message}
              {...divisionForm.register('divisionName')}
            />
          </div>
        </form>
      </Modal>

      {/* Subject Modal */}
      <Modal
        open={subjectModal.open}
        onClose={() => setSubjectModal({ open: false, item: null })}
        title={subjectModal.item ? 'Edit Subject' : 'Add Subject'}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setSubjectModal({ open: false, item: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveSubjectMutation.isPending}
              onClick={subjectForm.handleSubmit((vals) =>
                saveSubjectMutation.mutate(vals)
              )}
            >
              {subjectModal.item ? 'Save changes' : 'Create subject'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div title={portalLockTooltip}>
              <Select
                label="Programme Level"
                required
                disabled={isSingleCoursePortal}
                options={(masters?.programmeLevels ?? [])
                  .filter((p) => p.isActive)
                  .map((p) => ({
                    value: String(p.id),
                    label: `${p.levelCode} — ${p.levelName}`,
                  }))}
                error={subjectForm.formState.errors.programmeLevelId?.message}
                value={String(watchedSubjLevelId || '')}
                onChange={(e) => {
                  const nextLvl = Number(e.target.value);
                  subjectForm.setValue('programmeLevelId', nextLvl);
                  const firstCourse = (masters?.courses ?? []).find(
                    (c) => c.programmeLevelId === nextLvl && c.isActive
                  );
                  subjectForm.setValue('courseId', firstCourse?.id ?? 0);
                }}
              />
            </div>
            <div title={portalLockTooltip}>
              <Select
                label="Course"
                required
                disabled={isSingleCoursePortal}
                placeholder="Select course"
                options={subjCoursesForLevel.map((c) => ({
                  value: String(c.id),
                  label: `${c.courseCode} — ${c.courseName}`,
                }))}
                error={subjectForm.formState.errors.courseId?.message}
                {...subjectForm.register('courseId', {
                  setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
                })}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Subject Code"
              required
              placeholder="e.g. BCA304"
              error={subjectForm.formState.errors.subjectCode?.message}
              {...subjectForm.register('subjectCode')}
            />
            <Input
              label="Credits"
              type="number"
              min={1}
              max={10}
              required
              error={subjectForm.formState.errors.credits?.message}
              {...subjectForm.register('credits', {
                setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
              })}
            />
          </div>
          <Input
            label="Subject Name"
            required
            placeholder="e.g. Operating Systems"
            error={subjectForm.formState.errors.subjectName?.message}
            {...subjectForm.register('subjectName')}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <Select
              label="Category"
              required
              options={[
                { value: 'core', label: 'Core' },
                { value: 'elective', label: 'Elective' },
                { value: 'special', label: 'Special' },
              ]}
              error={subjectForm.formState.errors.subjectCategory?.message}
              value={watchedSubjCategory}
              onChange={(e) => {
                const next = e.target.value as 'core' | 'elective' | 'special';
                subjectForm.setValue('subjectCategory', next);
                if (next === 'special') {
                  subjectForm.setValue('isSpecialSubject', true);
                }
              }}
            />
            <div className="pt-5">
              <Switch
                label="Mark as special / audit subject"
                checked={watchedSubjCategory === 'special' ? true : watchedIsSpecial}
                disabled={watchedSubjCategory === 'special'}
                onChange={(val) => subjectForm.setValue('isSpecialSubject', val)}
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Exam Type Modal */}
      <Modal
        open={examTypeModal.open}
        onClose={() => setExamTypeModal({ open: false, item: null })}
        title={examTypeModal.item ? 'Edit Exam Type' : 'Add Exam Type'}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setExamTypeModal({ open: false, item: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveExamTypeMutation.isPending}
              onClick={examTypeForm.handleSubmit((vals) =>
                saveExamTypeMutation.mutate(vals)
              )}
            >
              {examTypeModal.item ? 'Save changes' : 'Create exam type'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Exam Type Code"
              required
              placeholder="e.g. IA1"
              error={examTypeForm.formState.errors.examTypeCode?.message}
              {...examTypeForm.register('examTypeCode')}
            />
            <Input
              label="Default Sequence"
              type="number"
              min={1}
              max={20}
              required
              error={examTypeForm.formState.errors.defaultSequence?.message}
              {...examTypeForm.register('defaultSequence', {
                setValueAs: (v: string) => (v === '' ? 0 : Number(v)),
              })}
            />
          </div>
          <Input
            label="Exam Type Name"
            required
            placeholder="e.g. Monthly IA 1"
            error={examTypeForm.formState.errors.examTypeName?.message}
            {...examTypeForm.register('examTypeName')}
          />
          <Select
            label="Assessment Category"
            required
            options={[
              { value: 'INTERNAL', label: 'Internal Assessment' },
              { value: 'END_SEMESTER', label: 'End Semester' },
              { value: 'MAKEUP', label: 'Makeup Exam' },
            ]}
            error={examTypeForm.formState.errors.category?.message}
            {...examTypeForm.register('category')}
          />
        </form>
      </Modal>

      {/* Activate / Deactivate ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => {
          if (toggleTarget) {
            toggleStatusMutation.mutate(toggleTarget);
          }
        }}
        title={
          toggleTarget?.currentlyActive
            ? `Deactivate ${toggleTarget.label}?`
            : `Activate ${toggleTarget?.label}?`
        }
        description={
          toggleTarget?.currentlyActive
            ? 'Deactivating hides this record from new selections while preserving all existing academic offerings, marks, and historical reports.'
            : 'Activating restores this record for use in academic offerings and configuration forms.'
        }
        confirmLabel={
          toggleTarget?.currentlyActive ? 'Deactivate record' : 'Activate record'
        }
        variant={toggleTarget?.currentlyActive ? 'danger' : 'primary'}
        loading={toggleStatusMutation.isPending}
      >
        {toggleTarget?.currentlyActive && (
          <div className="p-3 rounded-[12px] bg-[#F8F8FA] border border-[#ECECEC] text-[12px] text-ink-700">
            {usageLoading ? (
              <span>Checking linked records...</span>
            ) : usageInfo?.inUse ? (
              <span>
                <strong>In use ({usageInfo.usageCount} linked records):</strong>{' '}
                {usageInfo.reason}
              </span>
            ) : (
              <span>
                Safe deactivation policy: institutional master records are deactivated rather than permanently deleted.
              </span>
            )}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
};
