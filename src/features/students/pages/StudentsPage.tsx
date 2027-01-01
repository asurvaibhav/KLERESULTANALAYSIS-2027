import React, { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Edit3,
  Eye,
  FileSpreadsheet,
  History,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Upload,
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
  StatusChip,
  type DataTableColumn,
} from '@/src/components/ui';
import { usePermission } from '@/src/hooks/usePermission';
import { useReadOnly } from '@/src/hooks/useReadOnly';
import { formatDate } from '@/src/lib/format';
import { isCollegeWideScope } from '@/src/lib/permissions';
import { api, type StudentWithEnrolment } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import { useFilterStore } from '@/src/store/filterStore';
import { useUiStore } from '@/src/store/uiStore';
import type { Student } from '@/src/types';
import { StudentDetailDrawer } from '../components/StudentDetailDrawer';
import { StudentImportModal } from '../components/StudentImportModal';
import { StudentPromoteModal } from '../components/StudentPromoteModal';

const studentSchema = z.object({
  admissionNumber: z
    .string()
    .trim()
    .min(2, 'Admission number is required.')
    .max(32, 'Admission number cannot exceed 32 characters.'),
  universityRegisterNumber: z.string().trim().max(32),
  fullName: z.string().trim().min(2, 'Full name is required.').max(120),
  dateOfBirth: z.string().trim(),
  gender: z.enum(['', 'Male', 'Female', 'Other']),
  email: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      'Enter a valid email address.'
    ),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || (v.length >= 7 && v.length <= 20),
      'Phone number must be 7 to 20 characters.'
    ),
  courseId: z.number().int().min(1, 'Select a course.'),
  semesterId: z.number().int().min(1, 'Select a semester.'),
  divisionId: z.number().int().min(1, 'Select a division.'),
  rollNumber: z.string().trim().min(1, 'Roll number is required.').max(24),
  admissionType: z.enum(['REGULAR', 'LATERAL']),
});

type StudentFormValues = z.infer<typeof studentSchema>;

export const StudentsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const addToast = useUiStore((s) => s.addToast);
  const { user, hasPermission } = usePermission();
  const { isReadOnly, selectedYear, currentYear, returnToCurrentYear } =
    useReadOnly();
  const availableYears = useFilterStore((s) => s.availableYears);
  const setAcademicYear = useFilterStore((s) => s.setAcademicYear);

  // Scoped cascading filters
  const [courseId, setCourseId] = useState<number | null>(null);
  const [semesterId, setSemesterId] = useState<number | null>(null);
  const [divisionId, setDivisionId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Modals / Drawers
  const [studentModal, setStudentModal] = useState<{
    open: boolean;
    editing: StudentWithEnrolment | null;
  }>({ open: false, editing: null });
  const [toggleTarget, setToggleTarget] = useState<StudentWithEnrolment | null>(
    null
  );
  const [importOpen, setImportOpen] = useState(false);
  const [promoteOpen, setPromoteOpen] = useState(false);
  const [batchesOpen, setBatchesOpen] = useState(false);
  const [drawerStudentId, setDrawerStudentId] = useState<number | null>(null);

  const canCreate = !isReadOnly && hasPermission('STUDENT_CREATE');
  const canEdit = !isReadOnly && hasPermission('STUDENT_EDIT');
  const canImport = !isReadOnly && hasPermission('STUDENT_IMPORT');
  const canPromote = !isReadOnly && hasPermission('STUDENT_PROMOTE');

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const { data: scopedOfferings = [] } = useQuery({
    queryKey: ['offerings', selectedYear.id, user?.id],
    queryFn: () => api.getOfferings(selectedYear.id, user),
  });

  const { data: academicYears = availableYears } = useQuery({
    queryKey: ['academicYears'],
    queryFn: () => api.getAcademicYears(),
  });

  const {
    data: students = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      'students',
      selectedYear.id,
      courseId,
      semesterId,
      divisionId,
      user?.id,
    ],
    queryFn: () =>
      api.getStudents(
        {
          academicYearId: selectedYear.id,
          courseId,
          semesterId,
          divisionId,
        },
        user
      ),
  });

  const { data: importBatches = [] } = useQuery({
    queryKey: ['importBatches', user?.id],
    queryFn: () => api.getImportBatches(user),
    enabled: batchesOpen || hasPermission('STUDENT_IMPORT'),
  });

  // Compute permitted courses/semesters/divisions based on user's role & active scopes
  const collegeWide = isCollegeWideScope(user);

  const permittedScopeSets = useMemo(() => {
    const courseIds = new Set<number>();
    const semesterIds = new Set<number>();
    const divisionIds = new Set<number>();
    let hasFullYearScope = collegeWide;

    if (!collegeWide && user) {
      for (const s of user.scopes.filter((sc) => sc.isActive)) {
        if (s.scopeType === 'year' && s.scopeRecordId === selectedYear.id) {
          hasFullYearScope = true;
        } else if (s.scopeType === 'course') {
          courseIds.add(s.scopeRecordId);
        } else if (s.scopeType === 'semester') {
          semesterIds.add(s.scopeRecordId);
          const semObj = masters?.semesters.find(
            (sm) => sm.id === s.scopeRecordId
          );
          if (semObj) courseIds.add(semObj.courseId);
        } else if (s.scopeType === 'division') {
          divisionIds.add(s.scopeRecordId);
          const divObj = masters?.divisions.find(
            (dv) => dv.id === s.scopeRecordId
          );
          if (divObj) {
            courseIds.add(divObj.courseId);
            semesterIds.add(divObj.semesterId);
          }
        }
      }
      for (const off of scopedOfferings) {
        courseIds.add(off.courseId);
        semesterIds.add(off.semesterId);
        divisionIds.add(off.divisionId);
      }
    }

    return { hasFullYearScope, courseIds, semesterIds, divisionIds };
  }, [collegeWide, user, selectedYear.id, scopedOfferings, masters]);

  const permittedCourses = useMemo(() => {
    const active = (masters?.courses ?? []).filter((c) => c.isActive);
    return scopeService.filterByCourse(user, active, (c) => c.id);
  }, [masters?.courses, user]);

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
    if (isSingleCourseAdmin && permittedCourses.length === 1) {
      if (courseId !== permittedCourses[0].id) {
        setCourseId(permittedCourses[0].id);
        setSemesterId(null);
        setDivisionId(null);
      }
    } else if (
      courseId !== null &&
      permittedCourses.length > 0 &&
      !permittedCourses.some((c) => c.id === courseId)
    ) {
      setCourseId(null);
      setSemesterId(null);
      setDivisionId(null);
    }
  }, [isSingleCourseAdmin, permittedCourses, courseId]);

  const permittedSemesters = useMemo(() => {
    const all = masters?.semesters ?? [];
    return all
      .filter((s) => {
        if (!s.isActive) return false;
        if (courseId && s.courseId !== courseId) return false;
        if (permittedScopeSets.hasFullYearScope) return true;
        const hasCourseScope = user?.scopes.some(
          (sc) =>
            sc.isActive &&
            sc.scopeType === 'course' &&
            sc.scopeRecordId === s.courseId
        );
        return hasCourseScope || permittedScopeSets.semesterIds.has(s.id);
      })
      .sort((a, b) => a.semesterNumber - b.semesterNumber);
  }, [masters?.semesters, courseId, permittedScopeSets, user?.scopes]);

  const permittedDivisions = useMemo(() => {
    const all = masters?.divisions ?? [];
    return all
      .filter((d) => {
        if (!d.isActive) return false;
        if (courseId && d.courseId !== courseId) return false;
        if (semesterId && d.semesterId !== semesterId) return false;
        if (permittedScopeSets.hasFullYearScope) return true;
        const hasCourseOrSemScope = user?.scopes.some(
          (sc) =>
            sc.isActive &&
            ((sc.scopeType === 'course' && sc.scopeRecordId === d.courseId) ||
              (sc.scopeType === 'semester' &&
                sc.scopeRecordId === d.semesterId))
        );
        return (
          hasCourseOrSemScope || permittedScopeSets.divisionIds.has(d.id)
        );
      })
      .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
  }, [masters?.divisions, courseId, semesterId, permittedScopeSets, user?.scopes]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students.filter((row) => {
      if (statusFilter && row.student.status !== statusFilter) return false;
      if (q) {
        const hay = `${row.enrolment.rollNumber} ${row.student.admissionNumber} ${row.student.universityRegisterNumber} ${row.student.fullName} ${row.student.email ?? ''} ${row.courseCode} ${row.semesterName} ${row.divisionName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [students, statusFilter, searchQuery]);

  // Add / Edit Student Form
  const form = useForm<StudentFormValues>({
    resolver: zodResolver(studentSchema),
    defaultValues: {
      admissionNumber: '',
      universityRegisterNumber: '',
      fullName: '',
      dateOfBirth: '',
      gender: '',
      email: '',
      phone: '',
      courseId: 0,
      semesterId: 0,
      divisionId: 0,
      rollNumber: '',
      admissionType: 'REGULAR',
    },
  });

  const formCourseId = form.watch('courseId');
  const formSemesterId = form.watch('semesterId');

  const modalSemesters = useMemo(
    () =>
      (masters?.semesters ?? [])
        .filter((s) => s.isActive && s.courseId === formCourseId)
        .sort((a, b) => a.semesterNumber - b.semesterNumber),
    [masters?.semesters, formCourseId]
  );

  const modalDivisions = useMemo(
    () =>
      (masters?.divisions ?? [])
        .filter((d) => d.isActive && d.semesterId === formSemesterId)
        .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode)),
    [masters?.divisions, formSemesterId]
  );

  useEffect(() => {
    if (!studentModal.open) return;
    const editing = studentModal.editing;
    if (editing) {
      form.reset({
        admissionNumber: editing.student.admissionNumber,
        universityRegisterNumber: editing.student.universityRegisterNumber,
        fullName: editing.student.fullName,
        dateOfBirth: editing.student.dateOfBirth ?? '',
        gender: editing.student.gender ?? '',
        email: editing.student.email ?? '',
        phone: editing.student.phone ?? '',
        courseId: editing.enrolment.courseId,
        semesterId: editing.enrolment.semesterId,
        divisionId: editing.enrolment.divisionId,
        rollNumber: editing.enrolment.rollNumber,
        admissionType: editing.enrolment.admissionType,
      });
    } else {
      const defCourse = courseId ?? permittedCourses[0]?.id ?? 0;
      const semsForDef = (masters?.semesters ?? [])
        .filter((s) => s.isActive && s.courseId === defCourse)
        .sort((a, b) => a.semesterNumber - b.semesterNumber);
      const defSem = semesterId ?? semsForDef[0]?.id ?? 0;
      const divsForDef = (masters?.divisions ?? [])
        .filter((d) => d.isActive && d.semesterId === defSem)
        .sort((a, b) => a.divisionCode.localeCompare(b.divisionCode));
      const defDiv = divisionId ?? divsForDef[0]?.id ?? 0;

      form.reset({
        admissionNumber: '',
        universityRegisterNumber: '',
        fullName: '',
        dateOfBirth: '',
        gender: '',
        email: '',
        phone: '',
        courseId: defCourse,
        semesterId: defSem,
        divisionId: defDiv,
        rollNumber: '',
        admissionType: 'REGULAR',
      });
    }
  }, [
    studentModal,
    form,
    courseId,
    semesterId,
    divisionId,
    permittedCourses,
    masters?.semesters,
    masters?.divisions,
  ]);

  const saveStudentMutation = useMutation({
    mutationFn: (values: StudentFormValues) =>
      api.saveStudent(
        {
          studentId: studentModal.editing?.student.id,
          admissionNumber: values.admissionNumber,
          universityRegisterNumber: values.universityRegisterNumber,
          fullName: values.fullName,
          dateOfBirth: values.dateOfBirth || null,
          gender: (values.gender || null) as Student['gender'],
          email: values.email,
          phone: values.phone,
          academicYearId: selectedYear.id,
          courseId: values.courseId,
          semesterId: values.semesterId,
          divisionId: values.divisionId,
          rollNumber: values.rollNumber,
          admissionType: values.admissionType,
        },
        user
      ),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      queryClient.invalidateQueries({ queryKey: ['student-drawer-report'] });
      setStudentModal({ open: false, editing: null });
      addToast({
        title: studentModal.editing
          ? `Updated ${saved.student.fullName}`
          : `Added ${saved.student.fullName}`,
        description: `Admission No: ${saved.student.admissionNumber} · ${saved.courseCode} ${saved.semesterName}`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save student',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: (studentId: number) => api.toggleStudentStatus(studentId, user),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['audit'] });
      queryClient.invalidateQueries({ queryKey: ['student-drawer-report'] });
      setToggleTarget(null);
      addToast({
        title:
          updated.status === 'ACTIVE'
            ? `${updated.fullName} activated`
            : `${updated.fullName} deactivated`,
        variant: 'success',
      });
    },
    onError: (err) => {
      setToggleTarget(null);
      addToast({
        title: 'Status update failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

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

  const columns: DataTableColumn<StudentWithEnrolment>[] = [
    {
      key: 'rollNumber',
      header: 'Roll No',
      sortable: true,
      sortValue: (r) => r.enrolment.rollNumber,
      render: (r) => (
        <span className="font-bold tabular-nums text-ink-900">
          {r.enrolment.rollNumber}
        </span>
      ),
    },
    {
      key: 'admissionNumber',
      header: 'Admission No',
      sortable: true,
      sortValue: (r) => r.student.admissionNumber,
      render: (r) => (
        <span className="font-bold text-ink-900 tabular-nums">
          {r.student.admissionNumber}
        </span>
      ),
    },
    {
      key: 'universityRegisterNumber',
      header: 'Register No',
      sortable: true,
      sortValue: (r) => r.student.universityRegisterNumber,
      render: (r) => (
        <span className="text-ink-700 tabular-nums">
          {r.student.universityRegisterNumber || '—'}
        </span>
      ),
    },
    {
      key: 'fullName',
      header: 'Student Name',
      sortable: true,
      sortValue: (r) => r.student.fullName,
      render: (r) => (
        <div className="min-w-[180px]">
          <p className="font-bold text-ink-900">{r.student.fullName}</p>
          {(r.student.email || r.student.phone) && (
            <p className="text-[12px] text-ink-500 truncate max-w-[230px]">
              {r.student.email ?? r.student.phone}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'enrolment',
      header: 'Enrolment',
      sortable: true,
      sortValue: (r) =>
        `${r.courseCode} ${r.semesterName} ${r.divisionName}`,
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[13px] font-bold text-ink-900">
            {r.courseCode} · {r.semesterName} · {r.divisionName}
          </span>
          {r.enrolment.enrolmentStatus === 'PROMOTED' && (
            <StatusChip tone="info" label="Promoted" />
          )}
          {r.enrolment.enrolmentStatus === 'REPEATED' && (
            <StatusChip tone="warning" label="Repeated" />
          )}
          {r.enrolment.isRepeater && r.enrolment.enrolmentStatus === 'ACTIVE' && (
            <StatusChip tone="warning" label="Repeater" />
          )}
          {r.enrolment.admissionType === 'LATERAL' && (
            <Badge variant="default">Lateral</Badge>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (r) => r.student.status,
      render: (r) => (
        <StatusChip
          label={
            r.student.status === 'ACTIVE'
              ? 'Active'
              : r.student.status === 'GRADUATED'
              ? 'Graduated'
              : 'Inactive'
          }
          status={r.student.status.toLowerCase()}
        />
      ),
    },
  ];

  const hasFilters = Boolean(
    courseId || semesterId || divisionId || statusFilter || searchQuery.trim()
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Student Register"
        subtitle={`Student enrolments, bulk Excel imports, and semester progression for ${selectedYear.yearLabel}.`}
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Student Register' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {hasPermission('STUDENT_IMPORT') && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<History className="h-4 w-4" />}
                onClick={() => setBatchesOpen(true)}
              >
                Import History ({importBatches.length})
              </Button>
            )}
            {canPromote && (
              <Button
                variant="secondary"
                leftIcon={<ArrowUpRight className="h-4 w-4" />}
                onClick={() => setPromoteOpen(true)}
              >
                Promote Cohort
              </Button>
            )}
            {canImport && (
              <Button
                variant="secondary"
                leftIcon={<Upload className="h-4 w-4" />}
                onClick={() => setImportOpen(true)}
              >
                Import Excel
              </Button>
            )}
            {canCreate && (
              <Button
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setStudentModal({ open: true, editing: null })}
              >
                Add Student
              </Button>
            )}
          </div>
        }
      />

      {isReadOnly && (
        <Card className="p-4 border-[#F5D89B] bg-[#FFFBEB] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-[#A86D00]">
            <Lock className="h-4 w-4 shrink-0" />
            <span className="text-[13px] font-bold">
              Viewing archived academic year {selectedYear.yearLabel}. Student register records are read-only.
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={returnToCurrentYear}>
            Switch to {currentYear.yearLabel}
          </Button>
        </Card>
      )}

      {/* Cascading Filters */}
      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <Select
            label="Academic Year"
            value={String(selectedYear.id)}
            onChange={(e) => {
              setAcademicYear(Number(e.target.value));
              setSemesterId(null);
              setDivisionId(null);
            }}
            options={academicYears.map((y) => ({
              value: String(y.id),
              label: `${y.yearLabel}${y.isCurrent ? ' (Current)' : ' (Archived)'}`,
            }))}
          />
          <Select
            label="Course"
            disabled={isSingleCourseAdmin}
            placeholder={
              isSingleCourseAdmin
                ? undefined
                : collegeWide
                ? 'All courses'
                : 'All assigned courses'
            }
            value={courseId ? String(courseId) : ''}
            onChange={(e) => {
              const val = e.target.value ? Number(e.target.value) : null;
              setCourseId(val);
              setSemesterId(null);
              setDivisionId(null);
            }}
            options={permittedCourses.map((c) => ({
              value: String(c.id),
              label: `${c.courseCode} — ${c.courseName}`,
            }))}
          />
          <Select
            label="Semester"
            placeholder={courseId ? 'All semesters' : 'Select course or all'}
            value={semesterId ? String(semesterId) : ''}
            onChange={(e) => {
              const val = e.target.value ? Number(e.target.value) : null;
              setSemesterId(val);
              setDivisionId(null);
            }}
            options={permittedSemesters.map((s) => {
              const crs = courseMap.get(s.courseId);
              return {
                value: String(s.id),
                label: courseId
                  ? s.semesterName
                  : `${crs?.courseCode ?? ''} ${s.semesterName}`,
              };
            })}
          />
          <Select
            label="Division"
            placeholder="All divisions"
            value={divisionId ? String(divisionId) : ''}
            onChange={(e) =>
              setDivisionId(e.target.value ? Number(e.target.value) : null)
            }
            options={permittedDivisions.map((d) => {
              const crs = courseMap.get(d.courseId);
              const sem = semesterMap.get(d.semesterId);
              return {
                value: String(d.id),
                label:
                  courseId && semesterId
                    ? d.divisionName
                    : `${crs?.courseCode ?? ''} ${sem?.semesterName ?? ''} · ${d.divisionName}`,
              };
            })}
          />
          <Select
            label="Student Status"
            placeholder="All statuses"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
              { value: 'GRADUATED', label: 'Graduated' },
            ]}
          />
        </div>
      </Card>

      {isError ? (
        <ErrorState
          title="Unable to load student register"
          message={error instanceof Error ? error.message : 'Please try again.'}
          onRetry={() => refetch()}
        />
      ) : (
        <DataTable
          data={filteredStudents}
          columns={columns}
          rowKey={(r) => r.enrolment.id}
          loading={isLoading}
          onRowClick={(r) => setDrawerStudentId(r.student.id)}
          emptyTitle="No students match your filters"
          emptyDescription={
            collegeWide
              ? 'Adjust your filters, add a student manually, or import a spreadsheet.'
              : 'No students found inside your assigned teaching groups for the selected filters.'
          }
          toolbar={
            <div className="flex flex-wrap items-center gap-2.5 w-full">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="h-4 w-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search roll no, admission no, register no, name..."
                  className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
                />
              </div>
              {hasFilters && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCourseId(
                      isSingleCourseAdmin && permittedCourses[0]
                        ? permittedCourses[0].id
                        : null
                    );
                    setSemesterId(null);
                    setDivisionId(null);
                    setStatusFilter('');
                    setSearchQuery('');
                  }}
                >
                  Clear filters
                </Button>
              )}
              {!collegeWide && (
                <Badge variant="default">Scoped to assigned teaching groups</Badge>
              )}
            </div>
          }
          rowActions={(r) => (
            <div className="inline-flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<Eye className="h-3.5 w-3.5" />}
                onClick={() => setDrawerStudentId(r.student.id)}
              >
                Profile
              </Button>
              {canEdit && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Edit3 className="h-3.5 w-3.5" />}
                    onClick={() =>
                      setStudentModal({ open: true, editing: r })
                    }
                  >
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant={
                      r.student.status === 'ACTIVE' ? 'danger' : 'secondary'
                    }
                    leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                    onClick={() => setToggleTarget(r)}
                  >
                    {r.student.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                  </Button>
                </>
              )}
            </div>
          )}
        />
      )}

      {/* Add / Edit Student Modal */}
      <Modal
        open={studentModal.open}
        onClose={() => setStudentModal({ open: false, editing: null })}
        title={
          studentModal.editing
            ? `Edit Student — ${studentModal.editing.student.fullName}`
            : 'Add New Student'
        }
        subtitle={`Enrol in ${selectedYear.yearLabel}. Admission number must be unique across the college.`}
        size="lg"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setStudentModal({ open: false, editing: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveStudentMutation.isPending}
              onClick={form.handleSubmit((vals) =>
                saveStudentMutation.mutate(vals)
              )}
            >
              {studentModal.editing ? 'Save Changes' : 'Create Student'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Admission Number"
              required
              placeholder="e.g. KLE2026BCA201"
              helperText="Required & unique per college"
              error={form.formState.errors.admissionNumber?.message}
              {...form.register('admissionNumber')}
            />
            <Input
              label="University Register No"
              placeholder="e.g. U15KL26BCA201"
              error={form.formState.errors.universityRegisterNumber?.message}
              {...form.register('universityRegisterNumber')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <Input
                label="Full Name"
                required
                placeholder="e.g. Aditi Kulkarni"
                error={form.formState.errors.fullName?.message}
                {...form.register('fullName')}
              />
            </div>
            <Select
              label="Gender"
              placeholder="Optional"
              options={[
                { value: 'Male', label: 'Male' },
                { value: 'Female', label: 'Female' },
                { value: 'Other', label: 'Other' },
              ]}
              error={form.formState.errors.gender?.message}
              {...form.register('gender')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <DatePicker
              label="Date of Birth"
              error={form.formState.errors.dateOfBirth?.message}
              {...form.register('dateOfBirth')}
            />
            <Input
              label="Email"
              type="email"
              placeholder="student@klebelagavi.edu.in"
              error={form.formState.errors.email?.message}
              {...form.register('email')}
            />
            <Input
              label="Phone"
              placeholder="9845012345"
              error={form.formState.errors.phone?.message}
              {...form.register('phone')}
            />
          </div>

          <div className="pt-2 border-t border-[#ECECEC]">
            <p className="text-[12px] font-bold uppercase tracking-[0.04em] text-ink-500 mb-3">
              Academic Enrolment ({selectedYear.yearLabel})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Select
                label="Course"
                required
                placeholder="Select course"
                value={String(formCourseId || '')}
                error={form.formState.errors.courseId?.message}
                onChange={(e) => {
                  const nextCourse = Number(e.target.value);
                  form.setValue('courseId', nextCourse, {
                    shouldValidate: true,
                  });
                  const firstSem = (masters?.semesters ?? [])
                    .filter((s) => s.isActive && s.courseId === nextCourse)
                    .sort((a, b) => a.semesterNumber - b.semesterNumber)[0];
                  const nextSem = firstSem?.id ?? 0;
                  form.setValue('semesterId', nextSem, { shouldValidate: true });
                  const firstDiv = (masters?.divisions ?? [])
                    .filter((d) => d.isActive && d.semesterId === nextSem)
                    .sort((a, b) =>
                      a.divisionCode.localeCompare(b.divisionCode)
                    )[0];
                  form.setValue('divisionId', firstDiv?.id ?? 0, {
                    shouldValidate: true,
                  });
                }}
                options={permittedCourses.map((c) => ({
                  value: String(c.id),
                  label: `${c.courseCode} — ${c.courseName}`,
                }))}
              />
              <Select
                label="Semester"
                required
                placeholder="Select semester"
                value={String(formSemesterId || '')}
                error={form.formState.errors.semesterId?.message}
                onChange={(e) => {
                  const nextSem = Number(e.target.value);
                  form.setValue('semesterId', nextSem, {
                    shouldValidate: true,
                  });
                  const firstDiv = (masters?.divisions ?? [])
                    .filter((d) => d.isActive && d.semesterId === nextSem)
                    .sort((a, b) =>
                      a.divisionCode.localeCompare(b.divisionCode)
                    )[0];
                  form.setValue('divisionId', firstDiv?.id ?? 0, {
                    shouldValidate: true,
                  });
                }}
                options={modalSemesters.map((s) => ({
                  value: String(s.id),
                  label: s.semesterName,
                }))}
              />
              <Select
                label="Division"
                required
                placeholder="Select division"
                value={String(form.watch('divisionId') || '')}
                error={form.formState.errors.divisionId?.message}
                onChange={(e) => {
                  form.setValue(
                    'divisionId',
                    e.target.value ? Number(e.target.value) : 0,
                    { shouldValidate: true }
                  );
                }}
                options={modalDivisions.map((d) => ({
                  value: String(d.id),
                  label: d.divisionName,
                }))}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
              <Input
                label="Roll Number"
                required
                placeholder="e.g. BCAA19"
                error={form.formState.errors.rollNumber?.message}
                {...form.register('rollNumber')}
              />
              <Select
                label="Admission Type"
                options={[
                  { value: 'REGULAR', label: 'Regular Admission' },
                  { value: 'LATERAL', label: 'Lateral Entry' },
                ]}
                error={form.formState.errors.admissionType?.message}
                {...form.register('admissionType')}
              />
            </div>
          </div>
        </form>
      </Modal>

      {/* Deactivate / Activate ConfirmDialog */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={() => {
          if (toggleTarget) {
            toggleStatusMutation.mutate(toggleTarget.student.id);
          }
        }}
        title={
          toggleTarget?.student.status === 'ACTIVE'
            ? `Deactivate ${toggleTarget.student.fullName}?`
            : `Activate ${toggleTarget?.student.fullName}?`
        }
        description={
          toggleTarget?.student.status === 'ACTIVE'
            ? 'Deactivating marks this student inactive while preserving all past enrolments and marks history.'
            : 'Activating restores this student to active college operations.'
        }
        confirmLabel={
          toggleTarget?.student.status === 'ACTIVE'
            ? 'Deactivate student'
            : 'Activate student'
        }
        variant={
          toggleTarget?.student.status === 'ACTIVE' ? 'danger' : 'primary'
        }
        loading={toggleStatusMutation.isPending}
      />

      {/* Import Excel Wizard */}
      <StudentImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        academicYearId={selectedYear.id}
        academicYearLabel={selectedYear.yearLabel}
        courses={permittedCourses}
        semesters={masters?.semesters ?? []}
        divisions={masters?.divisions ?? []}
        initialCourseId={courseId}
        initialSemesterId={semesterId}
        initialDivisionId={divisionId}
      />

      {/* Promote Cohort Wizard */}
      <StudentPromoteModal
        open={promoteOpen}
        onClose={() => setPromoteOpen(false)}
        academicYears={academicYears}
        currentAcademicYear={currentYear}
        courses={permittedCourses}
        semesters={masters?.semesters ?? []}
        divisions={masters?.divisions ?? []}
        initialCourseId={courseId}
        initialSemesterId={semesterId}
        initialDivisionId={divisionId}
      />

      {/* Import Batches History Modal */}
      <Modal
        open={batchesOpen}
        onClose={() => setBatchesOpen(false)}
        title="Excel Import Batch History"
        subtitle="Recorded bulk student imports and validation outcomes"
        size="lg"
        footer={
          <Button variant="secondary" onClick={() => setBatchesOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="border border-[#ECECEC] rounded-[14px] overflow-hidden">
          {importBatches.length === 0 ? (
            <div className="p-6 text-center text-[13px] text-ink-500">
              No bulk import batches recorded yet.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="bg-[#FAFAFA] border-b border-[#ECECEC]">
                <tr>
                  <th className="px-3.5 py-2.5 text-[11px] font-bold uppercase text-ink-500">
                    File & Target
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-bold uppercase text-ink-500">
                    Imported By
                  </th>
                  <th className="px-3.5 py-2.5 text-[11px] font-bold uppercase text-ink-500 text-right">
                    Rows (Valid / Rejected)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F2] text-[13px]">
                {importBatches.map((b) => {
                  const c = courseMap.get(b.courseId);
                  const s = semesterMap.get(b.semesterId);
                  const d = divisionMap.get(b.divisionId);
                  return (
                    <tr key={b.id}>
                      <td className="px-3.5 py-2.5">
                        <div className="flex items-center gap-2 font-bold text-ink-900">
                          <FileSpreadsheet className="h-4 w-4 text-primary-600 shrink-0" />
                          <span>{b.fileName}</span>
                        </div>
                        <p className="text-[12px] text-ink-500 mt-0.5">
                          {c?.courseCode ?? ''} · {s?.semesterName ?? ''} ·{' '}
                          {d?.divisionName ?? ''}
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <p className="font-bold text-ink-900">
                          {b.importedByName}
                        </p>
                        <p className="text-[12px] text-ink-500">
                          {formatDate(b.importedAt)}
                        </p>
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        <span className="font-bold text-[#1D7340]">
                          {b.validRows}
                        </span>{' '}
                        /{' '}
                        <span className="font-bold text-[#AE2E2E]">
                          {b.rejectedRows}
                        </span>{' '}
                        <span className="text-ink-500">({b.totalRows} total)</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </Modal>

      {/* Student Detail Drawer */}
      <StudentDetailDrawer
        studentId={drawerStudentId}
        onClose={() => setDrawerStudentId(null)}
        academicYears={academicYears}
      />
    </div>
  );
};
