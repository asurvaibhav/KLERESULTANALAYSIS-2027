import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { NAV_CONFIG } from '@/src/app/navConfig';
import { AppShell } from '@/src/components/layout/AppShell';
import { AcademicYearPage } from '@/src/features/academic-year/pages/AcademicYearPage';
import { AllocationsPage } from '@/src/features/allocations/pages/AllocationsPage';
import { ActivateAccountPage } from '@/src/features/auth/pages/ActivateAccountPage';
import { ForgotPasswordPage } from '@/src/features/auth/pages/ForgotPasswordPage';
import { LoginPage } from '@/src/features/auth/pages/LoginPage';
import { LoginVerifyPage } from '@/src/features/auth/pages/LoginVerifyPage';
import { ResetPasswordPage } from '@/src/features/auth/pages/ResetPasswordPage';
import { SetPasswordPage } from '@/src/features/auth/pages/SetPasswordPage';
import { SetupPage } from '@/src/features/auth/pages/SetupPage';
import { DashboardPage } from '@/src/features/dashboard/pages/DashboardPage';
import { ForbiddenPage } from '@/src/features/errors/ForbiddenPage';
import { NotFoundPage } from '@/src/features/errors/NotFoundPage';
import { ExamsPage } from '@/src/features/exams/pages/ExamsPage';
import { AuditLogPage } from '@/src/features/audit/pages/AuditLogPage';
import { ExportPrintPage } from '@/src/features/export/pages/ExportPrintPage';
import { MarksEntryPage } from '@/src/features/marks/pages/MarksEntryPage';
import { MarksImportPage } from '@/src/features/marks/pages/MarksImportPage';
import { MastersPage } from '@/src/features/masters/pages/MastersPage';
import { NotificationsPage } from '@/src/features/notifications/pages/NotificationsPage';
import { ProfilePage } from '@/src/features/profile/pages/ProfilePage';
import { ReportsPage } from '@/src/features/reports/pages/ReportsPage';
import { ResultAnalyticsPage } from '@/src/features/results/pages/ResultAnalyticsPage';
import { ReviewQueuePage } from '@/src/features/review-queue/pages/ReviewQueuePage';
import { CommunicationSettingsPage } from '@/src/features/settings/pages/CommunicationSettingsPage';
import { StudentsPage } from '@/src/features/students/pages/StudentsPage';
import { UsersPage } from '@/src/features/users/pages/UsersPage';
import { DiagnosticsPage } from '@/src/features/diagnostics/pages/DiagnosticsPage';
import { ProtectedRoute } from './guards/ProtectedRoute';
import { PublicOnlyRoute } from './guards/PublicOnlyRoute';
import { RequirePermission } from './guards/RequirePermission';

const disabledNavPaths = NAV_CONFIG.filter((item) => !item.enabled).map(
  (item) => item.path
);

export const AppRouter: React.FC = () => {
  return (
    <Routes>
      <Route path="/diagnostics" element={<DiagnosticsPage />} />

      <Route element={<PublicOnlyRoute />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/login/verify" element={<LoginVerifyPage />} />
        <Route path="/setup" element={<SetupPage />} />
        <Route path="/activate" element={<ActivateAccountPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
      </Route>

      <Route path="/set-password" element={<SetPasswordPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route
            path="/dashboard"
            element={
              <RequirePermission>
                <DashboardPage />
              </RequirePermission>
            }
          />
          <Route
            path="/masters"
            element={
              <RequirePermission>
                <MastersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/users"
            element={
              <RequirePermission>
                <UsersPage />
              </RequirePermission>
            }
          />
          <Route
            path="/academic-year"
            element={
              <RequirePermission>
                <AcademicYearPage />
              </RequirePermission>
            }
          />
          <Route
            path="/allocations"
            element={
              <RequirePermission>
                <AllocationsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/students"
            element={
              <RequirePermission>
                <StudentsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/exams"
            element={
              <RequirePermission>
                <ExamsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/marks-entry"
            element={
              <RequirePermission>
                <MarksEntryPage />
              </RequirePermission>
            }
          />
          <Route
            path="/marks-import"
            element={
              <RequirePermission>
                <MarksImportPage />
              </RequirePermission>
            }
          />
          <Route
            path="/review-queue"
            element={
              <RequirePermission>
                <ReviewQueuePage />
              </RequirePermission>
            }
          />
          <Route
            path="/results"
            element={
              <RequirePermission>
                <ResultAnalyticsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/reports"
            element={
              <RequirePermission>
                <ReportsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/export"
            element={
              <RequirePermission>
                <ExportPrintPage />
              </RequirePermission>
            }
          />
          <Route
            path="/audit"
            element={
              <RequirePermission>
                <AuditLogPage />
              </RequirePermission>
            }
          />
          <Route
            path="/settings/communications"
            element={
              <RequirePermission>
                <CommunicationSettingsPage />
              </RequirePermission>
            }
          />
          <Route
            path="/profile"
            element={
              <RequirePermission>
                <ProfilePage />
              </RequirePermission>
            }
          />
          <Route
            path="/notifications"
            element={
              <RequirePermission>
                <NotificationsPage />
              </RequirePermission>
            }
          />

          {disabledNavPaths.map((path) => (
            <Route key={path} path={path} element={<ForbiddenPage />} />
          ))}

          <Route path="/403" element={<ForbiddenPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
};
