import React, { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  Briefcase,
  Lock,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  UserAvatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DatePicker,
  EmptyState,
  ErrorState,
  Modal,
  Select,
  StatusChip,
  Switch,
  type DataTableColumn,
} from '@/src/components/ui';
import { useReadOnly } from '@/src/hooks/useReadOnly';
import { cn, formatDate } from '@/src/lib/format';
import { api, authService } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type { FacultyAllocation } from '@/src/types';

type ResponsibilityFilter = 'ALL' | 'FACULTY' | 'SUBJECT_INCHARGE' | 'BOTH';

const allocationSchema = z
  .object({
    offeringId: z.number().int().min(1, 'Select an academic offering.'),
    isFaculty: z.boolean(),
    isSubjectIncharge: z.boolean(),
    validFrom: z.string().min(1, 'Valid From date is required.'),
    validTo: z.string(),
    isPrimary: z.boolean(),
  })
  .refine((data) => data.isFaculty || data.isSubjectIncharge, {
    message: 'Select at least one responsibility',
    path: ['isFaculty'],
  })
  .refine(
    (data) => !data.validTo || data.validTo >= data.validFrom,
    {
      message: 'Valid To date must be on or after Valid From date.',
      path: ['validTo'],
    }
  );

type AllocationFormValues = z.infer<typeof allocationSchema>;

export const AllocationsPage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentUser = useAuthStore((s) => s.user);
  const setSessionUser = useAuthStore((s) => s.setSessionUser);
  const addToast = useUiStore((s) => s.addToast);
  const { isReadOnly, selectedYear, returnToCurrentYear } = useReadOnly();

  const [facultySearch, setFacultySearch] = useState('');
  const [selectedFacultyId, setSelectedFacultyId] = useState<number | null>(null);
  const [responsibilityFilter, setResponsibilityFilter] =
    useState<ResponsibilityFilter>('ALL');

  const [modalState, setModalState] = useState<{
    open: boolean;
    editing: FacultyAllocation | null;
  }>({ open: false, editing: null });
  const [filterCourseId, setFilterCourseId] = useState<number>(0);
  const [filterSemesterId, setFilterSemesterId] = useState<number>(0);
  const [filterDivisionId, setFilterDivisionId] = useState<number>(0);

  const [endTarget, setEndTarget] = useState<FacultyAllocation | null>(null);

  const activeYearId = selectedYear.id;

  const {
    data: users = [],
    isLoading: usersLoading,
    isError: usersError,
    error: usersErrObj,
    refetch: refetchUsers,
  } = useQuery({
    queryKey: ['users', currentUser?.id],
    queryFn: () => api.getUsers(currentUser),
  });

  const { data: masters } = useQuery({
    queryKey: ['masters', currentUser?.id],
    queryFn: () => api.getMasters(currentUser),
  });

  const { data: offerings = [], isLoading: offeringsLoading } = useQuery({
    queryKey: ['offerings', activeYearId, currentUser?.id],
    queryFn: () => api.getOfferings(activeYearId, currentUser),
  });

  const { data: allocations = [], isLoading: allocationsLoading } = useQuery({
    queryKey: ['allocations', activeYearId, currentUser?.id],
    queryFn: () => api.getAllocations(activeYearId, currentUser),
  });

  const facultyList = useMemo(
    () =>
      users.filter(
        (u) =>
          u.roles.includes('FACULTY') ||
          u.roles.includes('SUBJECT_INCHARGE') ||
          u.roles.includes('ACADEMIC_COORDINATOR')
      ),
    [users]
  );

  const filteredFaculty = useMemo(() => {
    const q = facultySearch.trim().toLowerCase();
    return facultyList.filter((u) => {
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.employeeCode.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q)
      );
    });
  }, [facultyList, facultySearch]);

  useEffect(() => {
    if (
      filteredFaculty.length > 0 &&
      !filteredFaculty.some((f) => f.id === selectedFacultyId)
    ) {
      setSelectedFacultyId(filteredFaculty[0].id);
    }
  }, [filteredFaculty, selectedFacultyId]);

  const selectedFaculty = useMemo(
    () => facultyList.find((f) => f.id === selectedFacultyId) ?? null,
    [facultyList, selectedFacultyId]
  );

  const workloadMap = useMemo(() => {
    const map = new Map<number, number>();
    for (const a of allocations) {
      if (a.isActive) {
        map.set(a.facultyUserId, (map.get(a.facultyUserId) ?? 0) + 1);
      }
    }
    return map;
  }, [allocations]);

  const selectedFacultyAllocations = useMemo(() => {
    if (!selectedFaculty) return [];
    return allocations.filter((a) => {
      if (a.facultyUserId !== selectedFaculty.id) return false;
      if (responsibilityFilter === 'FACULTY') return a.isFaculty && !a.isSubjectIncharge;
      if (responsibilityFilter === 'SUBJECT_INCHARGE') return a.isSubjectIncharge && !a.isFaculty;
      if (responsibilityFilter === 'BOTH') return a.isFaculty && a.isSubjectIncharge;
      return true;
    });
  }, [allocations, selectedFaculty, responsibilityFilter]);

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
  const offeringMap = useMemo(
    () => new Map(offerings.map((o) => [o.id, o])),
    [offerings]
  );

  const form = useForm<AllocationFormValues>({
    resolver: zodResolver(allocationSchema),
    defaultValues: {
      offeringId: 0,
      isFaculty: true,
      isSubjectIncharge: false,
      validFrom: selectedYear.startDate,
      validTo: selectedYear.endDate,
      isPrimary: true,
    },
  });

  const watchedOfferingId = Number(form.watch('offeringId'));
  const watchedIsPrimary = form.watch('isPrimary');
  const watchedIsFaculty = form.watch('isFaculty');
  const watchedIsSubjectIncharge = form.watch('isSubjectIncharge');

  useEffect(() => {
    if (!watchedIsFaculty && watchedIsPrimary) {
      form.setValue('isPrimary', false, { shouldValidate: true });
    }
  }, [watchedIsFaculty, watchedIsPrimary, form]);

  const activeOfferings = useMemo(
    () => offerings.filter((o) => o.status === 'ACTIVE'),
    [offerings]
  );

  const activeSubjectsCount = useMemo(
    () => (masters?.subjects ?? []).filter((s) => s.isActive).length,
    [masters?.subjects]
  );
  const noSubjectsExist = Boolean(masters) && activeSubjectsCount === 0;

  const modalSemesters = useMemo(
    () =>
      (masters?.semesters ?? []).filter(
        (s) => s.isActive && (!filterCourseId || s.courseId === filterCourseId)
      ),
    [masters?.semesters, filterCourseId]
  );

  const modalDivisions = useMemo(
    () =>
      (masters?.divisions ?? []).filter(
        (d) =>
          d.isActive &&
          (!filterCourseId || d.courseId === filterCourseId) &&
          (!filterSemesterId || d.semesterId === filterSemesterId)
      ),
    [masters?.divisions, filterCourseId, filterSemesterId]
  );

  const filteredModalOfferings = useMemo(
    () =>
      activeOfferings.filter((o) => {
        if (filterCourseId && o.courseId !== filterCourseId) return false;
        if (filterSemesterId && o.semesterId !== filterSemesterId) return false;
        if (filterDivisionId && o.divisionId !== filterDivisionId) return false;
        return true;
      }),
    [activeOfferings, filterCourseId, filterSemesterId, filterDivisionId]
  );

  // Detect if the chosen offering already has an active assignment for this faculty member
  const existingPairAssignment = useMemo(() => {
    if (!selectedFaculty || !watchedOfferingId || modalState.editing) return null;
    return (
      allocations.find(
        (a) =>
          a.isActive &&
          a.facultyUserId === selectedFaculty.id &&
          a.offeringId === watchedOfferingId
      ) ?? null
    );
  }, [selectedFaculty, watchedOfferingId, allocations, modalState.editing]);

  // Warning ONLY when both Faculty and Primary are on AND another primary faculty exists for this offering
  const existingPrimaryConflict = useMemo(() => {
    if (!watchedOfferingId || !watchedIsFaculty || !watchedIsPrimary) return null;
    const selectedOff = offeringMap.get(watchedOfferingId);
    if (!selectedOff) return null;
    return (
      allocations.find((a) => {
        if (!a.isActive || !a.isFaculty || !a.isPrimary) return false;
        if (modalState.editing && a.id === modalState.editing.id) return false;
        if (a.offeringId === watchedOfferingId) return true;
        const otherOff = offeringMap.get(a.offeringId);
        return (
          otherOff &&
          otherOff.academicYearId === selectedOff.academicYearId &&
          otherOff.courseId === selectedOff.courseId &&
          otherOff.semesterId === selectedOff.semesterId &&
          otherOff.divisionId === selectedOff.divisionId &&
          otherOff.subjectId === selectedOff.subjectId
        );
      }) ?? null
    );
  }, [watchedOfferingId, watchedIsFaculty, watchedIsPrimary, offeringMap, allocations, modalState.editing]);

  const openAssignModal = (editing: FacultyAllocation | null) => {
    if (editing) {
      const off = offeringMap.get(editing.offeringId);
      setFilterCourseId(off?.courseId ?? 0);
      setFilterSemesterId(off?.semesterId ?? 0);
      setFilterDivisionId(off?.divisionId ?? 0);
      form.reset({
        offeringId: editing.offeringId,
        isFaculty: editing.isFaculty,
        isSubjectIncharge: editing.isSubjectIncharge,
        validFrom: editing.validFrom,
        validTo: editing.validTo ?? '',
        isPrimary: editing.isFaculty ? editing.isPrimary : false,
      });
    } else {
      setFilterCourseId(0);
      setFilterSemesterId(0);
      setFilterDivisionId(0);
      form.reset({
        offeringId: activeOfferings[0]?.id ?? 0,
        isFaculty: true,
        isSubjectIncharge: false,
        validFrom: selectedYear.startDate,
        validTo: selectedYear.endDate,
        isPrimary: true,
      });
    }
    setModalState({ open: true, editing });
  };

  const syncAfterAllocationMutation = (affectedUserId: number) => {
    queryClient.invalidateQueries({ queryKey: ['allocations'] });
    queryClient.invalidateQueries({ queryKey: ['users'] });
    queryClient.invalidateQueries({ queryKey: ['offerings'] });
    queryClient.invalidateQueries({ queryKey: ['submissions'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    queryClient.invalidateQueries({ queryKey: ['results-analytics'] });
    queryClient.invalidateQueries({ queryKey: ['reports'] });
    queryClient.invalidateQueries({ queryKey: ['audit'] });
    if (currentUser && currentUser.id === affectedUserId) {
      const refreshed = authService.getSessionSync();
      if (refreshed && 'user' in refreshed) {
        setSessionUser(refreshed.user, refreshed.token);
      }
    }
  };

  const saveMutation = useMutation({
    mutationFn: (values: AllocationFormValues) => {
      if (!selectedFaculty) {
        throw new Error('Select a faculty member first.');
      }
      const targetEditId = modalState.editing?.id ?? existingPairAssignment?.id;
      return api.saveAllocation(
        {
          id: targetEditId,
          facultyUserId: selectedFaculty.id,
          offeringId: values.offeringId,
          isFaculty: values.isFaculty,
          isSubjectIncharge: values.isSubjectIncharge,
          validFrom: values.validFrom,
          validTo: values.validTo.trim() || null,
          isPrimary: values.isFaculty ? values.isPrimary : false,
          isActive: modalState.editing ? modalState.editing.isActive : true,
        },
        currentUser
      );
    },
    onSuccess: (saved) => {
      syncAfterAllocationMutation(saved.facultyUserId);
      const wasUpdate = Boolean(modalState.editing || existingPairAssignment);
      setModalState({ open: false, editing: null });
      addToast({
        title: wasUpdate
          ? 'Allocation updated & scope synced'
          : 'Faculty assigned & scope synced',
        description: `${saved.facultyName} now has updated offering scope.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Could not save allocation',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const endMutation = useMutation({
    mutationFn: (id: number) => api.endAllocation(id, currentUser),
    onSuccess: (ended) => {
      syncAfterAllocationMutation(ended.facultyUserId);
      setEndTarget(null);
      addToast({
        title: 'Assignment ended & scope updated',
        description: `${ended.facultyName} no longer holds active scope for this offering.`,
        variant: 'success',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Failed to end assignment',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const columns: DataTableColumn<FacultyAllocation>[] = [
    {
      key: 'offering',
      header: 'Offering',
      sortable: true,
      sortValue: (a) => offeringMap.get(a.offeringId)?.sectionLabel ?? '',
      render: (a) => {
        const off = offeringMap.get(a.offeringId);
        const subj = off ? subjectMap.get(off.subjectId) : undefined;
        const crs = off ? courseMap.get(off.courseId) : undefined;
        const sem = off ? semesterMap.get(off.semesterId) : undefined;
        const div = off ? divisionMap.get(off.divisionId) : undefined;
        return (
          <div className="min-w-[200px]">
            <p className="font-bold text-ink-900">
              {subj ? `${subj.subjectCode} — ${subj.subjectName}` : off?.sectionLabel ?? '—'}
            </p>
            <p className="text-[12px] text-ink-500">
              {crs?.courseCode ?? '—'} · {sem?.semesterName ?? '—'} ·{' '}
              {div?.divisionName ?? '—'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'role',
      header: 'Responsibility',
      sortable: true,
      sortValue: (a) =>
        `${a.isFaculty ? 'Faculty' : ''}${a.isSubjectIncharge ? 'SubjectIncharge' : ''}`,
      render: (a) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {a.isFaculty && <Badge variant="outline">Faculty</Badge>}
          {a.isSubjectIncharge && <Badge variant="primary">Subject In-charge</Badge>}
          {a.isFaculty && a.isPrimary && <Badge variant="default">Primary</Badge>}
        </div>
      ),
    },
    {
      key: 'validity',
      header: 'Validity',
      sortable: true,
      sortValue: (a) => a.validFrom,
      render: (a) => (
        <span className="text-[13px] text-ink-700 tabular-nums whitespace-nowrap">
          {formatDate(a.validFrom)} → {a.validTo ? formatDate(a.validTo) : 'Open'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (a) => (a.isActive ? 'Active' : 'Ended'),
      render: (a) => (
        <StatusChip
          label={a.isActive ? 'Active' : 'Ended'}
          status={a.isActive ? 'active' : 'inactive'}
        />
      ),
    },
  ];

  if (usersError) {
    return (
      <ErrorState
        title="Unable to load Faculty Allocations"
        message={
          usersErrObj instanceof Error ? usersErrObj.message : 'Please try again.'
        }
        onRetry={() => refetchUsers()}
      />
    );
  }

  const canAssignToSelected = Boolean(
    selectedFaculty && selectedFaculty.accountStatus === 'active' && !isReadOnly
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Faculty Allocations"
        subtitle={`Assign teaching faculty and subject in-charges to ${selectedYear.yearLabel} offerings. Assignments update user scope immediately.`}
        breadcrumbs={[{ label: 'Academic Setup' }, { label: 'Faculty Allocations' }]}
      />

      {isReadOnly && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[14px] bg-[#FEF3DA] border border-[#F5D692] text-[#8B5900] text-[13px]">
          <div className="flex items-center gap-2 font-bold">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Viewing archived Academic Year {selectedYear.yearLabel}. Allocations cannot be modified.
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={returnToCurrentYear}>
            Switch to current year
          </Button>
        </div>
      )}

      {noSubjectsExist && (
        <Card>
          <EmptyState
            icon={<Briefcase className="h-6 w-6 text-primary-600" />}
            title="No subjects configured yet"
            description="Add subjects before creating academic offerings or assigning faculty allocations."
            actionLabel="Add subjects in Institution Masters"
            onAction={() => navigate('/masters?tab=subjects')}
          />
        </Card>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Panel: Faculty List */}
        <Card padding="none" className="lg:col-span-4 overflow-hidden">
          <div className="p-4 border-b border-[#ECECEC] space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-bold text-ink-900">
                Faculty Directory
              </h2>
              <Badge variant="outline">{filteredFaculty.length}</Badge>
            </div>
            <div className="relative">
              <Search className="h-4 w-4 text-ink-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={facultySearch}
                onChange={(e) => setFacultySearch(e.target.value)}
                placeholder="Search faculty or department..."
                className="w-full h-9 pl-9 pr-3 rounded-[10px] border border-[#ECECEC] bg-white text-[13px] text-ink-900 placeholder:text-ink-400 focus:outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500"
              />
            </div>
          </div>

          <div className="max-h-[560px] overflow-y-auto divide-y divide-[#F0F0F2]">
            {usersLoading ? (
              <div className="p-6 text-[13px] text-ink-500 text-center">
                Loading faculty directory...
              </div>
            ) : filteredFaculty.length === 0 ? (
              <div className="p-6 text-[13px] text-ink-500 text-center">
                No matching faculty members.
              </div>
            ) : (
              filteredFaculty.map((fac) => {
                const isSelected = fac.id === selectedFaculty?.id;
                const activeCount = workloadMap.get(fac.id) ?? 0;
                return (
                  <button
                    key={fac.id}
                    type="button"
                    onClick={() => setSelectedFacultyId(fac.id)}
                    className={cn(
                      'w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-[#FFF7EA] border-l-4 border-l-primary-500'
                        : 'hover:bg-[#FAFAFA]'
                    )}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar userId={fac.id} name={fac.fullName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-[14px] font-bold text-ink-900 truncate">
                          {fac.fullName}
                        </p>
                        <p className="text-[12px] text-ink-500 truncate">
                          {fac.employeeCode} · {fac.department}
                        </p>
                        {fac.accountStatus !== 'active' && (
                          <span className="inline-block mt-1 text-[11px] font-bold text-danger uppercase">
                            {fac.accountStatus}
                          </span>
                        )}
                      </div>
                    </div>
                    <Badge variant={activeCount > 0 ? 'primary' : 'default'}>
                      {activeCount} {activeCount === 1 ? 'load' : 'loads'}
                    </Badge>
                  </button>
                );
              })
            )}
          </div>
        </Card>

        {/* Right Panel: Selected Faculty Assignments */}
        <div className="lg:col-span-8 space-y-4">
          {selectedFaculty ? (
            <>
              <Card>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <UserAvatar
                      userId={selectedFaculty.id}
                      name={selectedFaculty.fullName}
                      size="lg"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-[18px] font-extrabold text-ink-900 truncate">
                          {selectedFaculty.fullName}
                        </h2>
                        <StatusChip
                          label={selectedFaculty.accountStatus}
                          status={selectedFaculty.accountStatus}
                        />
                      </div>
                      <p className="text-[13px] text-ink-500 mt-0.5 truncate">
                        {selectedFaculty.employeeCode} · {selectedFaculty.designation} ·{' '}
                        {selectedFaculty.department}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="w-48">
                      <Select
                        aria-label="Filter by responsibility"
                        value={responsibilityFilter}
                        onChange={(e) =>
                          setResponsibilityFilter(e.target.value as ResponsibilityFilter)
                        }
                        options={[
                          { value: 'ALL', label: 'All responsibilities' },
                          { value: 'FACULTY', label: 'Faculty only' },
                          { value: 'SUBJECT_INCHARGE', label: 'Subject In-charge only' },
                          { value: 'BOTH', label: 'Both responsibilities' },
                        ]}
                      />
                    </div>
                    <Button
                      leftIcon={<Plus className="h-4 w-4" />}
                      disabled={!canAssignToSelected}
                      onClick={() => openAssignModal(null)}
                    >
                      Assign offering
                    </Button>
                  </div>
                </div>

                {selectedFaculty.accountStatus !== 'active' && (
                  <div className="mt-4 flex items-center gap-2 p-3 rounded-[12px] bg-[#FEF3DA] text-[13px] text-[#8B5900] font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Only active faculty members can receive new subject offering allocations.
                    </span>
                  </div>
                )}
              </Card>

              <DataTable
                data={selectedFacultyAllocations}
                columns={columns}
                rowKey={(a) => a.id}
                loading={allocationsLoading || offeringsLoading}
                showColumnToggle={false}
                emptyTitle="No assignments for this academic year"
                emptyDescription="Assign a subject offering to automatically grant this faculty member marks-entry or review scope."
                emptyActionLabel={canAssignToSelected ? 'Assign offering' : undefined}
                onEmptyAction={
                  canAssignToSelected ? () => openAssignModal(null) : undefined
                }
                rowActions={(a) => (
                  <div className="inline-flex items-center justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<Pencil className="h-3.5 w-3.5" />}
                      disabled={isReadOnly || selectedFaculty.accountStatus !== 'active'}
                      onClick={() => openAssignModal(a)}
                    >
                      Edit
                    </Button>
                    {a.isActive && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Ban className="h-3.5 w-3.5 text-danger" />}
                        disabled={isReadOnly}
                        onClick={() => setEndTarget(a)}
                      >
                        End assignment
                      </Button>
                    )}
                  </div>
                )}
              />
            </>
          ) : (
            <Card>
              <EmptyState
                icon={<Briefcase className="h-6 w-6 text-primary-600" />}
                title="Select a faculty member"
                description="Choose a faculty member from the directory on the left to view or manage subject allocations."
              />
            </Card>
          )}
        </div>
      </div>

      {/* Assign / Edit Allocation Modal */}
      <Modal
        open={modalState.open}
        onClose={() => setModalState({ open: false, editing: null })}
        title={
          modalState.editing
            ? 'Edit Faculty Allocation'
            : `Assign Offering to ${selectedFaculty?.fullName ?? 'Faculty'}`
        }
        subtitle={`Academic Year ${selectedYear.yearLabel}`}
        size="md"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setModalState({ open: false, editing: null })}
            >
              Cancel
            </Button>
            <Button
              loading={saveMutation.isPending}
              onClick={form.handleSubmit((vals) => saveMutation.mutate(vals))}
            >
              {modalState.editing || existingPairAssignment
                ? 'Save changes'
                : 'Confirm assignment'}
            </Button>
          </>
        }
      >
        <form className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Select
              label="Filter Course"
              placeholder="All courses"
              value={filterCourseId ? String(filterCourseId) : ''}
              onChange={(e) => {
                setFilterCourseId(Number(e.target.value) || 0);
                setFilterSemesterId(0);
                setFilterDivisionId(0);
              }}
              options={scopeService
                .filterByCourse(
                  currentUser,
                  (masters?.courses ?? []).filter((c) => c.isActive),
                  (c) => c.id
                )
                .map((c) => ({
                  value: String(c.id),
                  label: c.courseCode,
                }))}
            />
            <Select
              label="Filter Semester"
              placeholder="All semesters"
              value={filterSemesterId ? String(filterSemesterId) : ''}
              onChange={(e) => {
                setFilterSemesterId(Number(e.target.value) || 0);
                setFilterDivisionId(0);
              }}
              options={modalSemesters.map((s) => ({
                value: String(s.id),
                label: s.semesterName,
              }))}
            />
            <Select
              label="Filter Division"
              placeholder="All divisions"
              value={filterDivisionId ? String(filterDivisionId) : ''}
              onChange={(e) => setFilterDivisionId(Number(e.target.value) || 0)}
              options={modalDivisions.map((d) => ({
                value: String(d.id),
                label: d.divisionName,
              }))}
            />
          </div>

          {noSubjectsExist ? (
            <div className="p-4 rounded-[12px] border border-amber-300 bg-amber-50 space-y-2.5 text-[13px] text-amber-950">
              <p className="font-semibold">
                No subjects found. Add subjects before assigning offerings to faculty.
              </p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setModalState({ open: false, editing: null });
                  navigate('/masters?tab=subjects');
                }}
              >
                Add subjects in Institution Masters
              </Button>
            </div>
          ) : (
            <Select
              label="Subject Offering"
              required
              placeholder="Select offering"
              disabled={Boolean(modalState.editing)}
              options={filteredModalOfferings.map((o) => {
                const subj = subjectMap.get(o.subjectId);
                const crs = courseMap.get(o.courseId);
                const sem = semesterMap.get(o.semesterId);
                const div = divisionMap.get(o.divisionId);
                return {
                  value: String(o.id),
                  label: `${crs?.courseCode ?? ''} ${sem?.semesterName ?? ''} ${div?.divisionName ?? ''} — ${subj ? `${subj.subjectCode} (${subj.subjectName})` : o.sectionLabel}`,
                };
              })}
              error={form.formState.errors.offeringId?.message}
              {...form.register('offeringId', {
                setValueAs: (v) => (v === '' ? 0 : Number(v)),
              })}
            />
          )}

          {existingPairAssignment && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 p-3 rounded-[12px] bg-[#E9F2FB] border border-[#B8D7F5] text-[13px] text-[#245E96]"
            >
              <span>
                An active assignment already exists for this faculty-offering pair. Saving will update the existing record.
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => openAssignModal(existingPairAssignment)}
              >
                Load existing
              </Button>
            </div>
          )}

          {existingPrimaryConflict && (
            <div
              role="status"
              className="flex items-start gap-2.5 p-3 rounded-[12px] bg-[#FEF3DA] border border-[#F5D692] text-[13px] text-[#8B5900]"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                <strong>Existing primary assignment:</strong>{' '}
                {existingPrimaryConflict.facultyName} is already marked as Primary
                Faculty for this subject/offering. You can still save this allocation if co-teaching is intended.
              </span>
            </div>
          )}

          <div className="space-y-2">
            <span className="block text-[13px] font-bold text-ink-900">
              Responsibilities <span className="text-danger">*</span>
            </span>
            <div className="space-y-2.5 p-3.5 rounded-[12px] border border-[#ECECEC] bg-[#FAFAFA]">
              <Checkbox
                label="Faculty (marks entry and assessment)"
                checked={watchedIsFaculty}
                onChange={(checked) =>
                  form.setValue('isFaculty', checked, { shouldValidate: true })
                }
              />
              <Checkbox
                label="Subject In-charge (review and approval)"
                checked={watchedIsSubjectIncharge}
                onChange={(checked) =>
                  form.setValue('isSubjectIncharge', checked, {
                    shouldValidate: true,
                  })
                }
              />
            </div>
            {form.formState.errors.isFaculty?.message && (
              <p className="text-[12px] text-danger font-normal" role="alert">
                {form.formState.errors.isFaculty.message}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <DatePicker
              label="Valid From"
              required
              error={form.formState.errors.validFrom?.message}
              {...form.register('validFrom')}
            />
            <DatePicker
              label="Valid To"
              error={form.formState.errors.validTo?.message}
              {...form.register('validTo')}
            />
          </div>

          <div className="pt-1">
            <Switch
              label="Primary faculty for this offering"
              disabled={!watchedIsFaculty}
              checked={watchedIsFaculty ? watchedIsPrimary : false}
              onChange={(val) => form.setValue('isPrimary', val)}
            />
          </div>
        </form>
      </Modal>

      {/* End Assignment Confirm */}
      <ConfirmDialog
        open={Boolean(endTarget)}
        onClose={() => setEndTarget(null)}
        onConfirm={() => {
          if (endTarget) {
            endMutation.mutate(endTarget.id);
          }
        }}
        title="End faculty assignment?"
        description={`Ending this assignment for ${endTarget?.facultyName ?? 'faculty'} will mark it inactive and immediately remove all offering responsibilities and scope from their account.`}
        confirmLabel="End assignment"
        variant="danger"
        loading={endMutation.isPending}
      />
    </div>
  );
};
