import React, { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PageHeader } from '@/src/components/layout/PageHeader';
import { ErrorState, Skeleton } from '@/src/components/ui';
import { OfficialSheetImportWizard } from '@/src/features/marks/components/OfficialSheetImportWizard';
import { api } from '@/src/services';
import { scopeService } from '@/src/services/scopeService';
import { useAuthStore } from '@/src/store/authStore';
import { useFilterStore } from '@/src/store/filterStore';

export const MarksImportPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const selectedYear = useFilterStore((s) => s.selectedYear);
  const queryClient = useQueryClient();

  const isSuperAdmin = Boolean(user?.roles.includes('SUPER_ADMIN'));
  const isCollegeAdmin = Boolean(user?.roles.includes('COLLEGE_ADMIN'));
  const isAdmin = isSuperAdmin || isCollegeAdmin;
  const canDirectApprove =
    isSuperAdmin || Boolean(user?.permissions.includes('MARKS_IMPORT_APPROVE'));

  const {
    data: masters,
    isLoading: mastersLoading,
    error: mastersError,
    refetch,
  } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
    enabled: Boolean(user),
  });

  const { data: academicYears = [], isLoading: yearsLoading } = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => api.getAcademicYears(),
    enabled: Boolean(user),
  });

  const { data: exams = [], isLoading: examsLoading } = useQuery({
    queryKey: ['exams', selectedYear?.id, user?.id],
    queryFn: () =>
      selectedYear ? api.getExams(selectedYear.id, user) : Promise.resolve([]),
    enabled: Boolean(selectedYear && user),
  });

  const lockedCourseId = useMemo(() => {
    if (!user || isSuperAdmin) return null;
    const summary = scopeService.getPortalScopeSummary(user, masters?.courses);
    return summary.isSingleCourse ? summary.courseId : null;
  }, [user, isSuperAdmin, masters?.courses]);

  if (!user) return null;

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Import Official Mark Sheet"
        subtitle="Upload internal-assessment Excel sheets, validate against course rules, reconcile totals, and commit."
        breadcrumbs={[
          { label: 'KLE College, Belagavi', to: '/dashboard' },
          { label: 'Marks Import' },
        ]}
      />

      {mastersError ? (
        <ErrorState
          message={
            mastersError instanceof Error
              ? mastersError.message
              : 'Failed to load institutional masters.'
          }
          onRetry={() => refetch()}
        />
      ) : mastersLoading || yearsLoading || examsLoading || !masters ? (
        <div className="space-y-4">
          <Skeleton className="h-20" />
          <Skeleton className="h-80" />
        </div>
      ) : (
        <OfficialSheetImportWizard
          user={user}
          masters={{
            academicYears,
            courses: masters.courses,
            semesters: masters.semesters,
            divisions: masters.divisions,
            subjects: masters.subjects,
            examTypes: masters.examTypes,
          }}
          exams={exams}
          isAdmin={isAdmin}
          canDirectApprove={canDirectApprove}
          lockedCourseId={lockedCourseId}
          onCommitted={() => {
            queryClient.invalidateQueries({ queryKey: ['submissions'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard-bundle'] });
            queryClient.invalidateQueries({ queryKey: ['exam-sheet'] });
            queryClient.invalidateQueries({ queryKey: ['exam-summary'] });
          }}
        />
      )}
    </div>
  );
};
