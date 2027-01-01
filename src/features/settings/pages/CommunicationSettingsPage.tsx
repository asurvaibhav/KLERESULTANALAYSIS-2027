import React, { useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Info,
  Mail,
  Phone,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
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
  type DataTableColumn,
  Drawer,
  ErrorState,
  Input,
  Select,
  StatusChip,
  Switch,
} from '@/src/components/ui';
import { normalizeIndianPhone } from '@/src/lib/academic';
import { formatDateTime } from '@/src/lib/format';
import { hasPermission } from '@/src/lib/permissions';
import { scopeService } from '@/src/services/scopeService';
import { communicationService } from '@/src/services';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type { NotificationLogEntry } from '@/src/types';
import { isMockServiceEnabled } from '@/src/features/auth/authConfig';

const testEmailSchema = z.object({
  to: z.string().trim().email('Enter a valid email address.'),
});

const testSmsSchema = z.object({
  to: z
    .string()
    .trim()
    .min(1, 'Enter a valid 10-digit Indian mobile number.')
    .refine(
      (v) => normalizeIndianPhone(v) !== null,
      'Enter a valid Indian mobile number (+91XXXXXXXXXX).'
    ),
});

type TestEmailValues = z.infer<typeof testEmailSchema>;
type TestSmsValues = z.infer<typeof testSmsSchema>;

export const CommunicationSettingsPage: React.FC = () => {
  const queryClient = useQueryClient();
  const user = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);

  const canTest = scopeService.isSuperAdmin(user) && hasPermission(user, 'COMMS_TEST');
  const canRetry = hasPermission(user, 'COMMS_RETRY');
  const canEditSecurity = scopeService.isSuperAdmin(user) && hasPermission(user, 'SECURITY_SETTINGS_EDIT');

  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedLog, setSelectedLog] = useState<NotificationLogEntry | null>(
    null
  );
  const [otpConfirmNext, setOtpConfirmNext] = useState<boolean | null>(null);

  const emailForm = useForm<TestEmailValues>({
    resolver: zodResolver(testEmailSchema),
    defaultValues: { to: user?.email ?? '' },
  });

  const smsForm = useForm<TestSmsValues>({
    resolver: zodResolver(testSmsSchema),
    defaultValues: { to: user?.phone ?? '' },
  });

  const {
    data: statusData,
    isLoading: statusLoading,
    isError: statusError,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ['comms-status', user?.id],
    queryFn: () => communicationService.getStatus(user),
    enabled: Boolean(user),
  });

  const { data: logs = [], isLoading: logsLoading } = useQuery({
    queryKey: ['comms-logs', user?.id, channelFilter, statusFilter, fromDate, toDate],
    queryFn: () =>
      communicationService.listLogs(
        {
          channel: channelFilter !== 'ALL' ? (channelFilter as 'EMAIL' | 'SMS') : '',
          status:
            statusFilter !== 'ALL'
              ? (statusFilter as 'SENT' | 'FAILED' | 'QUEUED' | 'RETRYING')
              : '',
          fromDate: fromDate || undefined,
          toDate: toDate || undefined,
        },
        user
      ),
    enabled: Boolean(user),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['comms-status'] });
    queryClient.invalidateQueries({ queryKey: ['comms-logs'] });
    queryClient.invalidateQueries({ queryKey: ['notification-logs'] });
    queryClient.invalidateQueries({ queryKey: ['audit'] });
  };

  const testEmailMutation = useMutation({
    mutationFn: (to: string) => {
      if (!user) throw new Error('Authentication required.');
      return communicationService.sendTestEmail(to, user);
    },
    onSuccess: (entry) => {
      invalidateAll();
      addToast({
        title:
          entry.deliveryStatus === 'SENT'
            ? 'Test email dispatched'
            : 'Test email delivery failed',
        description:
          entry.deliveryStatus === 'SENT'
            ? `Delivered to ${entry.recipientEmail}`
            : entry.failureReason ?? 'Delivery error occurred.',
        variant: entry.deliveryStatus === 'SENT' ? 'success' : 'error',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Test email failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const testSmsMutation = useMutation({
    mutationFn: (to: string) => {
      if (!user) throw new Error('Authentication required.');
      const normalized = normalizeIndianPhone(to) ?? to.trim();
      return communicationService.sendTestSms(normalized, user);
    },
    onSuccess: (entry) => {
      invalidateAll();
      addToast({
        title:
          entry.deliveryStatus === 'SENT'
            ? 'Test SMS dispatched'
            : 'Test SMS delivery failed',
        description:
          entry.deliveryStatus === 'SENT'
            ? `Delivered to ${entry.recipientEmail}`
            : entry.failureReason ?? 'Delivery error occurred.',
        variant: entry.deliveryStatus === 'SENT' ? 'success' : 'error',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Test SMS failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const retryMutation = useMutation({
    mutationFn: (logId: number) => {
      if (!user) throw new Error('Authentication required.');
      return communicationService.retryLog(logId, user);
    },
    onSuccess: (updated) => {
      invalidateAll();
      if (selectedLog?.id === updated.id) {
        setSelectedLog(updated);
      }
      addToast({
        title:
          updated.deliveryStatus === 'SENT'
            ? 'Delivery succeeded on retry'
            : 'Retry attempt failed',
        description: updated.failureReason ?? undefined,
        variant: updated.deliveryStatus === 'SENT' ? 'success' : 'error',
      });
    },
    onError: (err) => {
      addToast({
        title: 'Retry failed',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const securityMutation = useMutation({
    mutationFn: (requireLoginOtp: boolean) => {
      if (!user) throw new Error('Authentication required.');
      return communicationService.updateSecuritySettings(requireLoginOtp, user);
    },
    onSuccess: (updated) => {
      invalidateAll();
      setOtpConfirmNext(null);
      addToast({
        title: updated.requireLoginOtp
          ? 'Sign-in OTP enabled'
          : 'Sign-in OTP disabled',
        description: updated.requireLoginOtp
          ? 'All users will verify a 6-digit code at sign-in.'
          : 'Users can sign in directly with password.',
        variant: 'success',
      });
    },
    onError: (err) => {
      setOtpConfirmNext(null);
      addToast({
        title: 'Unable to update security setting',
        description: err instanceof Error ? err.message : undefined,
        variant: 'error',
      });
    },
  });

  const selectedSessionPreview = useMemo(() => {
    if (!selectedLog) return null;
    return communicationService.getSessionMessage(selectedLog.id);
  }, [selectedLog]);

  const columns: DataTableColumn<NotificationLogEntry>[] = [
    {
      key: 'sentAt',
      header: 'Time',
      sortable: true,
      sortValue: (r) => r.sentAt,
      render: (r) => (
        <span className="font-mono text-[12px] text-ink-700 whitespace-nowrap">
          {formatDateTime(r.sentAt)}
        </span>
      ),
    },
    {
      key: 'recipientEmail',
      header: 'Recipient / User',
      sortable: true,
      sortValue: (r) => r.recipientEmail,
      render: (r) => (
        <div className="min-w-[160px]">
          <p className="text-[13px] font-bold text-ink-900 truncate">
            {r.recipientEmail}
          </p>
          <p className="text-[11px] text-ink-500">
            {r.userId ? `USR-${r.userId}` : 'System test'}
          </p>
        </div>
      ),
    },
    {
      key: 'channel',
      header: 'Channel',
      sortable: true,
      sortValue: (r) => r.channel ?? 'EMAIL',
      render: (r) => <Badge variant="outline">{r.channel ?? 'EMAIL'}</Badge>,
    },
    {
      key: 'template',
      header: 'Template',
      render: (r) => (
        <span className="font-mono text-[12px] text-ink-800">
          {r.templateCode ?? r.notificationType}
        </span>
      ),
    },
    {
      key: 'deliveryStatus',
      header: 'Status',
      sortable: true,
      sortValue: (r) => r.deliveryStatus,
      render: (r) => (
        <StatusChip
          label={r.deliveryStatus}
          status={
            r.deliveryStatus === 'SENT'
              ? 'active'
              : r.deliveryStatus === 'FAILED'
              ? 'failed'
              : 'submitted'
          }
        />
      ),
    },
    {
      key: 'attempts',
      header: 'Attempts',
      align: 'right',
      render: (r) => (
        <span className="tabular-nums text-[13px] text-ink-700">
          {r.attempts ?? 1}
        </span>
      ),
    },
    {
      key: 'failureReason',
      header: 'Error',
      render: (r) => (
        <span
          className="text-[12px] text-danger truncate max-w-[200px] block"
          title={r.failureReason ?? ''}
        >
          {r.failureReason ?? '—'}
        </span>
      ),
    },
  ];

  if (statusError) {
    return (
      <ErrorState
        title="Unable to load communication settings"
        message="Could not retrieve Email and SMS gateway status. Try again."
        onRetry={() => refetchStatus()}
      />
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Communication Settings"
        subtitle="Configure SMTP email and SMS delivery channels, test outbound messaging, enforce sign-in OTP, and retry failed dispatches."
        breadcrumbs={[
          { label: 'Administration' },
          { label: 'Communication Settings' },
        ]}
      />

      {isMockServiceEnabled() && (
        <div
          role="status"
          className="flex items-center gap-2.5 px-4 py-2.5 rounded-[12px] bg-[#E9F2FB] border border-[#BFD8F2] text-[13px] text-[#245E96] font-bold"
        >
          <Info className="h-4 w-4 shrink-0" />
          <span>Demo mode: messages are simulated and not sent</span>
        </div>
      )}

      {/* Channel Status + Security Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mail className="h-5 w-5 text-primary-700" />
              <h2 className="text-[16px] font-bold text-ink-900">Email (SMTP)</h2>
            </div>
            <StatusChip
              label={statusData?.email.configured ? 'Configured' : 'Not configured'}
              status={statusData?.email.configured ? 'active' : 'returned'}
            />
          </div>
          <dl className="text-[13px] space-y-1.5">
            <div className="flex justify-between gap-2">
              <dt className="text-ink-500">Provider</dt>
              <dd className="font-bold text-ink-900">
                {statusLoading ? 'Loading...' : statusData?.email.provider ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-500">Sender</dt>
              <dd className="font-mono text-ink-800">
                {statusData?.email.senderMasked ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-500">Last success</dt>
              <dd className="text-ink-700 tabular-nums">
                {statusData?.email.lastSuccessAt
                  ? formatDateTime(statusData.email.lastSuccessAt)
                  : 'None yet'}
              </dd>
            </div>
          </dl>

          {canTest && (
            <form
              onSubmit={emailForm.handleSubmit((v) =>
                testEmailMutation.mutate(v.to)
              )}
              className="pt-3 border-t border-[#ECECEC] space-y-2.5"
              noValidate
            >
              <Input
                label="Send test email"
                type="email"
                placeholder="recipient@kle.edu"
                error={emailForm.formState.errors.to?.message}
                {...emailForm.register('to')}
              />
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                className="w-full"
                loading={testEmailMutation.isPending}
              >
                Send test email
              </Button>
            </form>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Phone className="h-5 w-5 text-primary-700" />
              <h2 className="text-[16px] font-bold text-ink-900">SMS Gateway</h2>
            </div>
            <StatusChip
              label={statusData?.sms.configured ? 'Configured' : 'Not configured'}
              status={statusData?.sms.configured ? 'active' : 'returned'}
            />
          </div>
          <dl className="text-[13px] space-y-1.5">
            <div className="flex justify-between gap-2">
              <dt className="text-ink-500">Driver</dt>
              <dd className="font-bold text-ink-900">
                {statusLoading ? 'Loading...' : statusData?.sms.provider ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-500">Sender ID</dt>
              <dd className="font-mono text-ink-800">
                {statusData?.sms.senderIdMasked ?? '—'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-ink-500">Last success</dt>
              <dd className="text-ink-700 tabular-nums">
                {statusData?.sms.lastSuccessAt
                  ? formatDateTime(statusData.sms.lastSuccessAt)
                  : 'None yet'}
              </dd>
            </div>
          </dl>
          <p className="text-[11px] text-ink-500 bg-[#FAFAFA] p-2.5 rounded-[8px] border border-[#ECECEC]">
            {statusData?.sms.dltNote ??
              'Indian SMS requires a TRAI DLT-registered sender ID and approved template IDs.'}
          </p>

          {canTest && (
            <form
              onSubmit={smsForm.handleSubmit((v) =>
                testSmsMutation.mutate(v.to)
              )}
              className="pt-2 border-t border-[#ECECEC] space-y-2.5"
              noValidate
            >
              <Input
                label="Send test SMS"
                placeholder="+919845000002"
                error={smsForm.formState.errors.to?.message}
                {...smsForm.register('to')}
              />
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                className="w-full"
                loading={testSmsMutation.isPending}
              >
                Send test SMS
              </Button>
            </form>
          )}
        </Card>

        <Card className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary-700" />
              <h2 className="text-[16px] font-bold text-ink-900">
                Sign-in Security
              </h2>
            </div>
            <StatusChip
              label={
                statusData?.security.requireLoginOtp ? 'OTP Active' : 'Standard'
              }
              status={statusData?.security.requireLoginOtp ? 'primary' : 'neutral'}
            />
          </div>
          <p className="text-[13px] text-ink-600 leading-relaxed">
            When enabled, all password sign-ins require a 6-digit one-time verification code sent to the user&apos;s institutional email.
          </p>
          <div className="p-3.5 rounded-[12px] bg-[#FAFAFA] border border-[#ECECEC]">
            {canEditSecurity ? (
              <Switch
                id="require-login-otp-switch"
                label="Require a one-time code at sign-in"
                checked={Boolean(statusData?.security.requireLoginOtp)}
                disabled={securityMutation.isPending}
                onChange={(nextChecked) => setOtpConfirmNext(nextChecked)}
              />
            ) : (
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className="font-medium text-ink-800">
                  One-time code at sign-in:{' '}
                  <strong>
                    {statusData?.security.requireLoginOtp ? 'Enabled' : 'Disabled'}
                  </strong>
                </span>
                <span className="text-[12px] text-ink-500">
                  Managed by Super Admin
                </span>
              </div>
            )}
          </div>
          <p className="text-[11px] text-ink-500">
            Accounts with a temporary password still go directly to initial password setup before OTP applies.
          </p>
        </Card>
      </div>

      {/* Outbox / Delivery Logs */}
      <DataTable
        data={logs}
        columns={columns}
        rowKey={(r) => r.id}
        loading={logsLoading}
        pageSize={12}
        emptyTitle="No delivery logs found"
        emptyDescription="Dispatched emails, SMS messages, and test sends appear here."
        onRowClick={(r) => setSelectedLog(r)}
        toolbar={
          <div className="flex flex-wrap items-end gap-2.5 w-full">
            <div className="w-36">
              <Select
                label="Channel"
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All channels' },
                  { value: 'EMAIL', label: 'Email' },
                  { value: 'SMS', label: 'SMS' },
                ]}
              />
            </div>
            <div className="w-36">
              <Select
                label="Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'ALL', label: 'All statuses' },
                  { value: 'SENT', label: 'Sent' },
                  { value: 'FAILED', label: 'Failed' },
                  { value: 'QUEUED', label: 'Queued' },
                  { value: 'RETRYING', label: 'Retrying' },
                ]}
              />
            </div>
            <div className="w-40">
              <Input
                label="From"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </div>
            <div className="w-40">
              <Input
                label="To"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => {
                setChannelFilter('ALL');
                setStatusFilter('ALL');
                setFromDate('');
                setToDate('');
              }}
            >
              Clear
            </Button>
          </div>
        }
        rowActions={(r) => (
          <div className="inline-flex items-center gap-1.5">
            {canRetry && r.deliveryStatus === 'FAILED' && (
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                loading={
                  retryMutation.isPending && retryMutation.variables === r.id
                }
                onClick={(e) => {
                  e.stopPropagation();
                  retryMutation.mutate(r.id);
                }}
              >
                Retry
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedLog(r);
              }}
            >
              Details
            </Button>
          </div>
        )}
      />

      {/* Detail Drawer */}
      <Drawer
        open={Boolean(selectedLog)}
        onClose={() => setSelectedLog(null)}
        title="Delivery Log Details"
        subtitle={
          selectedLog
            ? `${selectedLog.channel ?? 'EMAIL'} · ${formatDateTime(selectedLog.sentAt)}`
            : undefined
        }
        width="md"
        footer={
          selectedLog && (
            <div className="flex items-center justify-between w-full">
              <Button variant="secondary" onClick={() => setSelectedLog(null)}>
                Close
              </Button>
              {canRetry && selectedLog.deliveryStatus === 'FAILED' && (
                <Button
                  leftIcon={<RefreshCw className="h-4 w-4" />}
                  loading={retryMutation.isPending}
                  onClick={() => retryMutation.mutate(selectedLog.id)}
                >
                  Retry delivery
                </Button>
              )}
            </div>
          )
        }
      >
        {selectedLog && (
          <div className="space-y-4 text-[13px]">
            <div className="p-4 rounded-[12px] bg-[#FAFAFA] border border-[#ECECEC] space-y-2">
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Channel</span>
                <span className="font-bold text-ink-900">
                  {selectedLog.channel ?? 'EMAIL'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Destination</span>
                <span className="font-bold text-ink-900">
                  {selectedLog.recipientEmail}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Template</span>
                <span className="font-mono text-ink-900">
                  {selectedLog.templateCode ?? selectedLog.notificationType}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Status</span>
                <StatusChip
                  label={selectedLog.deliveryStatus}
                  status={
                    selectedLog.deliveryStatus === 'SENT'
                      ? 'active'
                      : selectedLog.deliveryStatus === 'FAILED'
                      ? 'failed'
                      : 'submitted'
                  }
                />
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-ink-500">Attempts</span>
                <span className="tabular-nums font-bold text-ink-900">
                  {selectedLog.attempts ?? 1}
                </span>
              </div>
            </div>

            {selectedLog.failureReason && (
              <div className="p-3 rounded-[10px] bg-[#FDECEC] border border-[#F5CACA] text-danger">
                <p className="font-bold text-[12px]">Sanitized Delivery Error</p>
                <p className="mt-0.5">{selectedLog.failureReason}</p>
              </div>
            )}

            {selectedSessionPreview && (
              <div className="space-y-1.5">
                <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-ink-500">
                  Session Message Preview (In-Memory Only)
                </p>
                <div className="p-3 rounded-[10px] bg-white border border-[#ECECEC] space-y-1">
                  <p className="font-bold text-ink-900">
                    {selectedSessionPreview.subject}
                  </p>
                  <p className="text-ink-700 whitespace-pre-wrap">
                    {selectedSessionPreview.preview}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* Security Switch ConfirmDialog */}
      <ConfirmDialog
        open={otpConfirmNext !== null}
        onClose={() => setOtpConfirmNext(null)}
        onConfirm={() => {
          if (otpConfirmNext !== null) {
            securityMutation.mutate(otpConfirmNext);
          }
        }}
        title={
          otpConfirmNext
            ? 'Require one-time code at sign-in?'
            : 'Disable sign-in one-time code requirement?'
        }
        description={
          otpConfirmNext
            ? 'Every user signing in with a password will receive a 6-digit verification code via email before entering the portal.'
            : 'Users will sign in directly with their password without an additional verification code step.'
        }
        confirmLabel={otpConfirmNext ? 'Enable sign-in OTP' : 'Disable sign-in OTP'}
        variant="primary"
        loading={securityMutation.isPending}
      />
    </div>
  );
};
