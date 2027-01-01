import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  Download,
  Eye,
  RotateCcw,
  Search,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  UserAvatar,
  Badge,
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  Drawer,
  Input,
  Select,
  StatusChip,
  Tabs,
} from '@/src/components/ui';
import { createReportWorksheet } from '@/src/lib/excel';
import { formatDateTime } from '@/src/lib/format';
import { hasPermission } from '@/src/lib/permissions';
import { scopeService } from '@/src/services/scopeService';
import { api, loginEventService } from '@/src/services';
import { isFailureEvent } from '@/src/services/loginEventService';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type {
  AuditLogEntry,
  LoginEvent,
  LoginEventMethod,
} from '@/src/types';

export const AuditLogPage: React.FC = () => {
  const user = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);
  const [searchParams, setSearchParams] = useSearchParams();

  const canViewSignIns = hasPermission(user, 'LOGIN_AUDIT_VIEW');
  const canExportSignIns = hasPermission(user, 'LOGIN_AUDIT_EXPORT');

  const initialTab =
    searchParams.get('tab') === 'signins' ? 'signins' : 'activity';
  const [activeTab, setActiveTab] = useState<'activity' | 'signins'>(initialTab);

  useEffect(() => {
    const paramTab = searchParams.get('tab') === 'signins' ? 'signins' : 'activity';
    setActiveTab(paramTab);
  }, [searchParams]);

  const handleTabChange = (nextTab: string) => {
    const tab = nextTab === 'signins' ? 'signins' : 'activity';
    setActiveTab(tab);
    const nextParams = new URLSearchParams(searchParams);
    if (tab === 'signins') {
      nextParams.set('tab', 'signins');
    } else {
      nextParams.delete('tab');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const isSuperAdmin = scopeService.isSuperAdmin(user);
  const [selectedCourseId, setSelectedCourseId] = useState<string>('ALL');

  const { data: masters } = useQuery({
    queryKey: ['masters', user?.id],
    queryFn: () => api.getMasters(user),
  });

  const scopeSummary = useMemo(
    () => scopeService.getPortalScopeSummary(user, masters?.courses),
    [user, masters?.courses]
  );

  const courseOptions = useMemo(() => {
    const list = [{ value: 'ALL', label: 'All Courses' }];
    if (masters?.courses) {
      masters.courses.forEach((c) => {
        list.push({ value: String(c.id), label: `${c.courseCode} - ${c.courseName}` });
      });
    }
    return list;
  }, [masters]);

  // --- Tab 1: All activity ---
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAction, setSelectedAction] = useState<string>('ALL');
  const [selectedEntity, setSelectedEntity] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['audit-logs', selectedAction, selectedEntity, fromDate, toDate, selectedCourseId, user?.id],
    queryFn: () =>
      api.getAuditLogs({
        actionCode: selectedAction !== 'ALL' ? selectedAction : undefined,
        entityName: selectedEntity !== 'ALL' ? selectedEntity : undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        courseId: isSuperAdmin && selectedCourseId !== 'ALL' ? Number(selectedCourseId) : undefined,
      }, user),
  });

  // --- Tab 2: Sign-in activity ---
  const [signinSearch, setSigninSearch] = useState('');
  const [signinUserId, setSigninUserId] = useState<string>('');
  const [signinOutcome, setSigninOutcome] = useState<'ALL' | 'SUCCESS' | 'FAILURE'>('ALL');
  const [signinMethod, setSigninMethod] = useState<string>('');
  const [signinFromDate, setSigninFromDate] = useState('');
  const [signinToDate, setSigninToDate] = useState('');
  const [selectedLoginEvent, setSelectedLoginEvent] = useState<LoginEvent | null>(
    null
  );

  const { data: usersList = [] } = useQuery({
    queryKey: ['users', user?.id],
    queryFn: () => api.getUsers(user),
    enabled: canViewSignIns,
  });

  const { data: loginEvents = [], isLoading: signinsLoading } = useQuery({
    queryKey: [
      'login-events',
      user?.id,
      signinUserId,
      signinOutcome,
      signinMethod,
      signinFromDate,
      signinToDate,
    ],
    queryFn: () =>
      loginEventService.list(
        {
          userId: signinUserId ? Number(signinUserId) : null,
          outcome: signinOutcome,
          method: (signinMethod || '') as LoginEventMethod | '',
          fromDate: signinFromDate || undefined,
          toDate: signinToDate || undefined,
        },
        user
      ),
    enabled: canViewSignIns,
  });

  const filteredLoginEvents = useMemo(() => {
    const q = signinSearch.trim().toLowerCase();
    if (!q) return loginEvents;
    return loginEvents.filter((ev) => {
      const hay = `${ev.userName ?? ''} ${ev.identifierAttempted} ${ev.ipAddress ?? ''} ${ev.deviceLabel ?? ''} ${ev.eventType} ${ev.failureReason ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [loginEvents, signinSearch]);

  const handleClearSigninFilters = () => {
    setSigninSearch('');
    setSigninUserId('');
    setSigninOutcome('ALL');
    setSigninMethod('');
    setSigninFromDate('');
    setSigninToDate('');
  };

  const actionOptions = useMemo(() => {
    return [
      { value: 'ALL', label: 'All Actions' },
      { value: 'LOGIN', label: 'LOGIN' },
      { value: 'LOGOUT', label: 'LOGOUT' },
      { value: 'USER_CREATE', label: 'USER_CREATE' },
      { value: 'CREDENTIALS_REVEALED', label: 'CREDENTIALS_REVEALED' },
      { value: 'CREDENTIALS_RESENT', label: 'CREDENTIALS_RESENT' },
      { value: 'MASTER_CREATE', label: 'MASTER_CREATE' },
      { value: 'MASTER_UPDATE', label: 'MASTER_UPDATE' },
      { value: 'MARKS_DRAFT_SAVE', label: 'MARKS_DRAFT_SAVE' },
      { value: 'MARKS_SUBMIT', label: 'MARKS_SUBMIT' },
      { value: 'MARKS_APPROVE', label: 'MARKS_APPROVE' },
      { value: 'MARKS_RETURN', label: 'MARKS_RETURN' },
      { value: 'MARKS_REOPEN', label: 'MARKS_REOPEN' },
      { value: 'STUDENT_IMPORT', label: 'STUDENT_IMPORT' },
      { value: 'STUDENT_PROMOTE', label: 'STUDENT_PROMOTE' },
      { value: 'REPORT_EXPORT', label: 'REPORT_EXPORT' },
      { value: 'PROFILE_PICTURE_UPDATED', label: 'PROFILE_PICTURE_UPDATED' },
      { value: 'PROFILE_PICTURE_REMOVED', label: 'PROFILE_PICTURE_REMOVED' },
      { value: 'PROFILE_BANNER_UPDATED', label: 'PROFILE_BANNER_UPDATED' },
      { value: 'PROFILE_BANNER_REMOVED', label: 'PROFILE_BANNER_REMOVED' },
    ];
  }, []);

  const entityOptions = useMemo(() => {
    return [
      { value: 'ALL', label: 'All Entities' },
      { value: 'users', label: 'Users' },
      { value: 'courses', label: 'Courses' },
      { value: 'semesters', label: 'Semesters' },
      { value: 'divisions', label: 'Divisions' },
      { value: 'subjects', label: 'Subjects' },
      { value: 'students', label: 'Students' },
      { value: 'enrolments', label: 'Enrolments' },
      { value: 'offerings', label: 'Offerings' },
      { value: 'faculty_assignments', label: 'Allocations' },
      { value: 'exams', label: 'Exams' },
      { value: 'marks_entries', label: 'Marks Entries' },
      { value: 'marks_submissions', label: 'Submissions' },
      { value: 'login_events', label: 'Sign-in Events' },
      { value: 'communication_settings', label: 'Communication Settings' },
      { value: 'exports', label: 'Exports' },
    ];
  }, []);

  const filteredLogs = useMemo(() => {
    if (!searchQuery.trim()) return logs;
    const q = searchQuery.toLowerCase().trim();
    return logs.filter(
      (l) =>
        l.actorName.toLowerCase().includes(q) ||
        l.actionCode.toLowerCase().includes(q) ||
        l.entityName.toLowerCase().includes(q) ||
        l.entityRecordId.toLowerCase().includes(q) ||
        l.remarks.toLowerCase().includes(q)
    );
  }, [logs, searchQuery]);

  const handleOpenDetail = (log: AuditLogEntry) => {
    setSelectedLog(log);
    setDrawerOpen(true);
  };

  const handleExportAuditExcel = () => {
    if (filteredLogs.length === 0) return;

    const data = filteredLogs.map((l) => ({
      Timestamp: formatDateTime(l.actionTimestamp),
      'Actor Name': l.actorName,
      Role: l.actorRole,
      Action: l.actionCode,
      Entity: l.entityName,
      'Record ID': l.entityRecordId,
      Source: l.source,
      Remarks: l.remarks,
    }));

    const selectedFilterCourse =
      isSuperAdmin && selectedCourseId !== 'ALL'
        ? masters?.courses.find((c) => c.id === Number(selectedCourseId))
        : null;
    const activeCourseCode =
      selectedFilterCourse?.courseCode ?? scopeSummary.courseCode;
    const activeCourseId =
      selectedFilterCourse?.id ?? scopeSummary.courseId;
    const coursePrefix = activeCourseCode ? `${activeCourseCode} - ` : '';

    const ws = createReportWorksheet(`${coursePrefix}Institutional Activity Log`, data, [
      `Course: ${activeCourseCode ?? 'All Courses'}`,
      `Action: ${selectedAction}`,
      `Entity: ${selectedEntity}`,
      `Date range: ${fromDate || 'Any'} to ${toDate || 'Any'}`,
      `Search: ${searchQuery.trim() || 'None'}`,
    ]);
    ws['!cols'] = [
      { wch: 20 },
      { wch: 22 },
      { wch: 18 },
      { wch: 20 },
      { wch: 16 },
      { wch: 18 },
      { wch: 20 },
      { wch: 45 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Audit Log');

    const fileName = `${activeCourseCode ?? 'KLE'}_Audit_Log_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      void api.recordExportAudit(
        `${coursePrefix}Institutional Activity Log`,
        'EXCEL',
        user,
        activeCourseId
      );
    }

    addToast({
      title: 'Audit log exported',
      description: `${fileName} downloaded successfully.`,
      variant: 'success',
    });
  };

  const handleExportSignInsExcel = async () => {
    if (filteredLoginEvents.length === 0 || !user || !canExportSignIns) return;

    const data = filteredLoginEvents.map((ev) => ({
      Timestamp: formatDateTime(ev.createdAt),
      User: ev.userName ?? 'Unknown account',
      Role: ev.userRole ?? '—',
      'Identifier Attempted': ev.identifierAttempted,
      Event: ev.eventType,
      Method: ev.method,
      'Failure Reason': ev.failureReason ?? '—',
      'IP Address': ev.ipAddress ?? '—',
      Device: ev.deviceLabel ?? '—',
    }));

    const summary = `Outcome: ${signinOutcome}, Method: ${signinMethod || 'All'}, Rows: ${filteredLoginEvents.length}`;
    const ws = createReportWorksheet('Sign-in Security Audit Log', data, [
      summary,
      `Date range: ${signinFromDate || 'Any'} to ${signinToDate || 'Any'}`,
      `Search: ${signinSearch.trim() || 'None'}`,
    ]);
    ws['!cols'] = [
      { wch: 20 },
      { wch: 22 },
      { wch: 18 },
      { wch: 26 },
      { wch: 24 },
      { wch: 16 },
      { wch: 20 },
      { wch: 16 },
      { wch: 24 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sign-in Activity');

    const fileName = `KLE_SignIn_Audit_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, fileName);

    if (user) {
      await loginEventService.recordExport({
        actor: user,
        format: 'XLSX',
        rowCount: filteredLoginEvents.length,
      });
    }
    addToast({
      title: 'Sign-in activity exported',
      description: `${fileName} downloaded and recorded in the audit log.`,
      variant: 'success',
    });
  };

  const columns: DataTableColumn<AuditLogEntry>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      sortable: true,
      sortValue: (r) => r.actionTimestamp,
      render: (r) => (
        <span className="font-mono text-[12px] text-ink-700">
          {formatDateTime(r.actionTimestamp)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      sortable: true,
      sortValue: (r) => r.actorName,
      render: (r) => (
        <div className="flex items-center gap-2.5 min-w-[160px]">
          <UserAvatar userId={r.actorUserId} name={r.actorName} size="sm" />
          <div className="min-w-0">
            <p className="font-bold text-ink-900 truncate">{r.actorName}</p>
            <p className="text-[11px] text-ink-500 font-mono truncate">{r.actorRole}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      sortable: true,
      sortValue: (r) => r.actionCode,
      render: (r) => (
        <span className="font-mono font-bold text-[11px] bg-sand-100 px-2 py-0.5 rounded text-ink-900">
          {r.actionCode}
        </span>
      ),
    },
    {
      key: 'entity',
      header: 'Entity / Record',
      render: (r) => (
        <div>
          <span className="font-semibold text-ink-900">{r.entityName}</span>
          <span className="font-mono text-ink-500 text-[11px] ml-1.5">
            ({r.entityRecordId})
          </span>
        </div>
      ),
    },
    {
      key: 'remarks',
      header: 'Remarks',
      render: (r) => (
        <span
          className="text-[12px] text-ink-700 truncate max-w-[280px] block"
          title={r.remarks}
        >
          {r.remarks}
        </span>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      render: (r) => (
        <span className="text-[11px] font-mono text-ink-500 bg-sand-50 px-1.5 py-0.5 rounded border border-[#ECECEC]">
          {r.source}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (r) => (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          leftIcon={<Eye className="h-3.5 w-3.5" />}
          onClick={(e) => {
            e.stopPropagation();
            handleOpenDetail(r);
          }}
        >
          Details
        </Button>
      ),
    },
  ];

  const loginColumns: DataTableColumn<LoginEvent>[] = [
    {
      key: 'createdAt',
      header: 'Time',
      sortable: true,
      sortValue: (ev) => ev.createdAt,
      render: (ev) => (
        <span className="font-mono text-[12px] text-ink-700 whitespace-nowrap">
          {formatDateTime(ev.createdAt)}
        </span>
      ),
    },
    {
      key: 'user',
      header: 'User',
      sortable: true,
      sortValue: (ev) => ev.userName ?? ev.identifierAttempted,
      render: (ev) => (
        <div className="flex items-center gap-2.5 min-w-[170px]">
          <UserAvatar
            userId={ev.userId}
            name={ev.userName ?? 'Unknown'}
            size="sm"
          />
          <div className="min-w-0">
            <p className="font-bold text-ink-900 truncate">
              {ev.userName ?? 'Unknown account'}
            </p>
            <p className="text-[11px] text-ink-500 font-mono truncate">
              {ev.userRole ?? 'UNMATCHED'}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'identifier',
      header: 'Identifier',
      sortable: true,
      sortValue: (ev) => ev.identifierAttempted,
      render: (ev) => (
        <span className="text-[12px] text-ink-800">{ev.identifierAttempted}</span>
      ),
    },
    {
      key: 'eventType',
      header: 'Event',
      sortable: true,
      sortValue: (ev) => ev.eventType,
      render: (ev) => {
        const failed = isFailureEvent(ev.eventType);
        return (
          <StatusChip
            label={ev.eventType.replace(/_/g, ' ')}
            status={failed ? 'failed' : 'active'}
          />
        );
      },
    },
    {
      key: 'method',
      header: 'Method',
      sortable: true,
      sortValue: (ev) => ev.method,
      render: (ev) => (
        <Badge variant="outline">{ev.method.replace(/_/g, ' ')}</Badge>
      ),
    },
    {
      key: 'failureReason',
      header: 'Reason',
      render: (ev) => (
        <span className="text-[12px] text-ink-600 font-mono">
          {ev.failureReason ?? '—'}
        </span>
      ),
    },
    {
      key: 'ipAddress',
      header: 'IP',
      render: (ev) => (
        <span className="font-mono text-[12px] text-ink-700">
          {ev.ipAddress ?? '—'}
        </span>
      ),
    },
    {
      key: 'deviceLabel',
      header: 'Device',
      render: (ev) => (
        <span className="text-[12px] text-ink-700">
          {ev.deviceLabel ?? 'Unknown browser'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Audit & Sign-in Activity"
        subtitle="Immutable audit trail tracking institutional changes, marks workflow events, and authentication security."
        breadcrumbs={[{ label: 'Administration' }, { label: 'Audit & Security' }]}
        actions={
          activeTab === 'activity' ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={handleExportAuditExcel}
              disabled={filteredLogs.length === 0}
            >
              Export Audit Log (.xlsx)
            </Button>
          ) : canViewSignIns && canExportSignIns ? (
            <Button
              type="button"
              variant="primary"
              size="sm"
              leftIcon={<Download className="h-4 w-4" />}
              onClick={handleExportSignInsExcel}
              disabled={filteredLoginEvents.length === 0}
            >
              Export Sign-in Log (.xlsx)
            </Button>
          ) : undefined
        }
      />

      <Tabs
        activeTab={activeTab}
        onChange={handleTabChange}
        tabs={[
          {
            id: 'activity',
            label: 'All activity',
            count: filteredLogs.length,
          },
          {
            id: 'signins',
            label: 'Sign-in activity',
            count: canViewSignIns ? filteredLoginEvents.length : undefined,
          },
        ]}
      />

      {activeTab === 'activity' ? (
        <>
          <Card className="bg-white border border-[#ECECEC] p-4">
            <div className={`grid grid-cols-1 sm:grid-cols-2 ${isSuperAdmin ? 'lg:grid-cols-5' : 'lg:grid-cols-4'} gap-4`}>
              <Input
                placeholder="Search actor, action, remarks..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                leftIcon={<Search className="h-3.5 w-3.5 text-ink-400" />}
                className="h-9 text-[13px]"
              />

              <Select
                value={selectedAction}
                onChange={(e) => setSelectedAction(e.target.value)}
                options={actionOptions}
              />

              <Select
                value={selectedEntity}
                onChange={(e) => setSelectedEntity(e.target.value)}
                options={entityOptions}
              />

              {isSuperAdmin && (
                <Select
                  value={selectedCourseId}
                  onChange={(e) => setSelectedCourseId(e.target.value)}
                  options={courseOptions}
                />
              )}

              <div className="flex items-center gap-2">
                <input
                  type="date"
                  aria-label="Filter audit logs from date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full h-9 text-[12px] px-2.5 border border-[#D4D4D8] rounded-[6px] focus:outline-none focus:ring-1 focus:ring-primary-500"
                />
                <span className="text-ink-400 text-[12px]">to</span>
                <input
                  type="date"
                  aria-label="Filter audit logs to date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full h-9 text-[12px] px-2.5 border border-[#D4D4D8] rounded-[6px] focus:outline-none focus:ring-1 focus:ring-primary-500"
                />
              </div>
            </div>
          </Card>

          <DataTable
            data={filteredLogs}
            columns={columns}
            rowKey={(r) => r.id}
            loading={isLoading}
            emptyTitle="No audit logs recorded"
            emptyDescription="No events match your current filter criteria."
            onRowClick={(r) => handleOpenDetail(r)}
          />
        </>
      ) : !canViewSignIns ? (
        <Card className="p-8 text-center space-y-3">
          <div className="mx-auto h-14 w-14 rounded-full bg-[#FDECEC] text-danger flex items-center justify-center">
            <Ban className="h-7 w-7" />
          </div>
          <h2 className="text-[18px] font-bold text-ink-900">
            Access Restricted (403)
          </h2>
          <p className="text-[13px] text-ink-500 max-w-md mx-auto">
            Only College Admin and Super Admin accounts are permitted to inspect institutional sign-in security events.
          </p>
        </Card>
      ) : (
        <>
          <Card className="bg-white border border-[#ECECEC] p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <div className="lg:col-span-2">
                <Input
                  label="Search"
                  placeholder="Search user, identifier, IP, device..."
                  value={signinSearch}
                  onChange={(e) => setSigninSearch(e.target.value)}
                  leftIcon={<Search className="h-3.5 w-3.5 text-ink-400" />}
                />
              </div>

              <Select
                label="User"
                placeholder="All users"
                value={signinUserId}
                onChange={(e) => setSigninUserId(e.target.value)}
                options={usersList.map((u) => ({
                  value: String(u.id),
                  label: u.fullName,
                }))}
              />

              <Select
                label="Outcome"
                value={signinOutcome}
                onChange={(e) =>
                  setSigninOutcome(
                    e.target.value as 'ALL' | 'SUCCESS' | 'FAILURE'
                  )
                }
                options={[
                  { value: 'ALL', label: 'All Outcomes' },
                  { value: 'SUCCESS', label: 'Success & Info' },
                  { value: 'FAILURE', label: 'Failures & Lockouts' },
                ]}
              />

              <Select
                label="Method"
                placeholder="All methods"
                value={signinMethod}
                onChange={(e) => setSigninMethod(e.target.value)}
                options={[
                  { value: 'PASSWORD', label: 'Password' },
                  { value: 'OTP_EMAIL', label: 'Email OTP' },
                  { value: 'OTP_SMS', label: 'SMS OTP' },
                  { value: 'SYSTEM', label: 'System' },
                ]}
              />

              <Button
                type="button"
                variant="secondary"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                onClick={handleClearSigninFilters}
              >
                Clear filters
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <Input
                label="From Date"
                type="date"
                value={signinFromDate}
                onChange={(e) => setSigninFromDate(e.target.value)}
              />
              <Input
                label="To Date"
                type="date"
                value={signinToDate}
                onChange={(e) => setSigninToDate(e.target.value)}
              />
            </div>
          </Card>

          <DataTable
            data={filteredLoginEvents}
            columns={loginColumns}
            rowKey={(ev) => ev.id}
            loading={signinsLoading}
            pageSize={15}
            emptyTitle="No sign-in events match your filters"
            emptyDescription="Adjust user, outcome, method, or date range filters to inspect sign-in history."
            emptyActionLabel="Clear filters"
            onEmptyAction={handleClearSigninFilters}
            onRowClick={(ev) => setSelectedLoginEvent(ev)}
          />
        </>
      )}

      {/* Audit Detail Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={
          selectedLog
            ? `${selectedLog.actionCode} on ${selectedLog.entityName}`
            : 'Audit Details'
        }
        subtitle={
          selectedLog
            ? `Event ID: ${selectedLog.id} · ${formatDateTime(selectedLog.actionTimestamp)}`
            : ''
        }
        width="lg"
      >
        {selectedLog && (
          <div className="space-y-5 text-[13px]">
            <div className="bg-sand-50 p-4 rounded-[8px] border border-[#ECECEC] space-y-2">
              <div className="flex justify-between">
                <span className="text-ink-500 font-semibold">Actor:</span>
                <span className="font-bold text-ink-900">
                  {selectedLog.actorName} ({selectedLog.actorRole})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500 font-semibold">Timestamp:</span>
                <span className="font-mono text-ink-900">
                  {formatDateTime(selectedLog.actionTimestamp)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500 font-semibold">Entity &amp; Record:</span>
                <span className="font-mono font-bold text-primary-700">
                  {selectedLog.entityName} / {selectedLog.entityRecordId}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-500 font-semibold">Source:</span>
                <span className="font-mono text-ink-700">{selectedLog.source}</span>
              </div>
            </div>

            <div>
              <h4 className="text-[12px] font-bold text-ink-600 uppercase tracking-wider mb-1.5">
                Remarks
              </h4>
              <p className="bg-white p-3 border border-[#ECECEC] rounded-[6px] text-ink-900">
                {selectedLog.remarks}
              </p>
            </div>

            {selectedLog.oldValueSnapshot && (
              <div>
                <h4 className="text-[12px] font-bold text-[#AE2E2E] uppercase tracking-wider mb-1.5">
                  Before Snapshot (Previous State)
                </h4>
                <pre className="p-3 bg-[#FDECEC]/40 border border-[#F5C2C2] rounded-[6px] font-mono text-[11px] overflow-x-auto text-ink-800">
                  {JSON.stringify(selectedLog.oldValueSnapshot, null, 2)}
                </pre>
              </div>
            )}

            {selectedLog.newValueSnapshot && (
              <div>
                <h4 className="text-[12px] font-bold text-[#1D7340] uppercase tracking-wider mb-1.5">
                  After Snapshot (Updated State)
                </h4>
                <pre className="p-3 bg-[#E8F7EE]/50 border border-[#C5E8D1] rounded-[6px] font-mono text-[11px] overflow-x-auto text-ink-800">
                  {JSON.stringify(selectedLog.newValueSnapshot, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Sign-in Event Detail Drawer */}
      <Drawer
        open={Boolean(selectedLoginEvent)}
        onClose={() => setSelectedLoginEvent(null)}
        title={
          selectedLoginEvent
            ? selectedLoginEvent.eventType.replace(/_/g, ' ')
            : 'Sign-in Event'
        }
        subtitle={
          selectedLoginEvent
            ? `${selectedLoginEvent.userName ?? selectedLoginEvent.identifierAttempted} · ${formatDateTime(selectedLoginEvent.createdAt)}`
            : undefined
        }
        width="md"
      >
        {selectedLoginEvent && (
          <div className="space-y-4 text-[13px]">
            <div className="p-4 rounded-[12px] bg-[#FAFAFA] border border-[#ECECEC] space-y-2.5">
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">User</span>
                <span className="font-bold text-ink-900">
                  {selectedLoginEvent.userName ?? 'Unknown account'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Role</span>
                <span className="font-mono text-ink-800">
                  {selectedLoginEvent.userRole ?? '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Identifier attempted</span>
                <span className="font-bold text-ink-900">
                  {selectedLoginEvent.identifierAttempted}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Method</span>
                <span className="font-mono text-ink-900">
                  {selectedLoginEvent.method}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Outcome / Reason</span>
                <span className="font-mono text-ink-900">
                  {selectedLoginEvent.failureReason ?? 'OK'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">IP address</span>
                <span className="font-mono text-ink-900">
                  {selectedLoginEvent.ipAddress ?? '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Device</span>
                <span className="font-bold text-ink-900">
                  {selectedLoginEvent.deviceLabel ?? 'Unknown browser'}
                </span>
              </div>
            </div>

            <div>
              <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500 mb-1">
                User Agent
              </p>
              <p className="p-3 rounded-[10px] bg-white border border-[#ECECEC] font-mono text-[11px] text-ink-700 break-all">
                {selectedLoginEvent.userAgent ?? 'Not recorded'}
              </p>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
