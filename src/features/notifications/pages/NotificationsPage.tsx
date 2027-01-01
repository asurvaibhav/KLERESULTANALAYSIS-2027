import React, { useMemo, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Settings,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { canUserAccessRoute } from '@/src/app/navConfig';
import { PageHeader } from '@/src/components/layout/PageHeader';
import {
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  Input,
  Select,
} from '@/src/components/ui';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type { NotificationItem, NotificationType } from '@/src/types';
import { NotificationRow } from '../components/NotificationRow';
import { NotificationSettingsModal } from '../components/NotificationSettingsModal';

const TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All Types' },
  { value: 'marks_submitted', label: 'Marks Submitted' },
  { value: 'marks_approved', label: 'Marks Approved' },
  { value: 'marks_returned', label: 'Marks Returned' },
  { value: 'marks_reopened', label: 'Marks Reopened' },
  { value: 'import_completed', label: 'Imports Completed' },
  { value: 'invite_sent', label: 'User Invites' },
  { value: 'user_created', label: 'User Created' },
  { value: 'delivery_failed', label: 'Delivery Failed' },
  { value: 'activation_expired', label: 'Activation Expired' },
  { value: 'account_locked', label: 'Account Locked' },
  { value: 'repeated_failed_logins', label: 'Repeated Failed Logins' },
  { value: 'password_reset_completed', label: 'Password Reset Completed' },
  { value: 'system', label: 'System Alerts' },
];

const STATUS_OPTIONS = [
  { value: 'all', label: 'All Statuses' },
  { value: 'unread', label: 'Unread Only' },
  { value: 'read', label: 'Read Only' },
];

const PAGE_SIZE = 15;

export const NotificationsPage: React.FC = () => {
  const {
    user,
    notifications,
    markNotificationRead,
    toggleNotificationRead,
    markAllNotificationsRead,
    markNotificationsReadBulk,
    deleteNotificationsBulk,
  } = useAuthStore();
  const addToast = useUiStore((s) => s.addToast);
  const navigate = useNavigate();

  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [readFilter, setReadFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.readAt).length,
    [notifications]
  );

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return notifications.filter((item) => {
      if (typeFilter !== 'all' && item.type !== (typeFilter as NotificationType)) {
        return false;
      }
      if (readFilter === 'unread' && item.readAt !== null) return false;
      if (readFilter === 'read' && item.readAt === null) return false;

      if (fromDate) {
        const itemDate = item.createdAt.slice(0, 10);
        if (itemDate < fromDate) return false;
      }
      if (toDate) {
        const itemDate = item.createdAt.slice(0, 10);
        if (itemDate > toDate) return false;
      }

      if (q) {
        const hay =
          `${item.title} ${item.description} ${item.actorName} ${item.actionStatus}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [notifications, typeFilter, readFilter, fromDate, toDate, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredNotifications.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);

  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredNotifications.slice(start, start + PAGE_SIZE);
  }, [filteredNotifications, currentPage]);

  const pageIds = useMemo(() => paginatedItems.map((n) => n.id), [paginatedItems]);
  const allOnPageSelected =
    pageIds.length > 0 && pageIds.every((id) => selectedIds.includes(id));

  const handleToggleSelectAllOnPage = (checked: boolean) => {
    if (checked) {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
    } else {
      const pageSet = new Set(pageIds);
      setSelectedIds((prev) => prev.filter((id) => !pageSet.has(id)));
    }
  };

  const handleToggleItem = (id: number, checked: boolean) => {
    setSelectedIds((prev) =>
      checked ? [...prev, id] : prev.filter((x) => x !== id)
    );
  };

  const handleMarkSelectedRead = () => {
    if (selectedIds.length === 0) return;
    markNotificationsReadBulk(selectedIds);
    addToast({
      title: 'Marked as read',
      description: `${selectedIds.length} notification(s) marked as read.`,
      variant: 'success',
    });
    setSelectedIds([]);
  };

  const handleConfirmDeleteSelected = () => {
    if (selectedIds.length === 0) return;
    const count = selectedIds.length;
    deleteNotificationsBulk(selectedIds);
    setSelectedIds([]);
    setDeleteConfirmOpen(false);
    addToast({
      title: 'Notifications deleted',
      description: `${count} notification(s) removed from your history.`,
      variant: 'info',
    });
  };

  const handleRowSelect = (item: NotificationItem) => {
    if (!item.readAt) {
      markNotificationRead(item.id);
    }
    if (item.route) {
      const cleanPath = item.route.split('?')[0];
      if (canUserAccessRoute(user, cleanPath)) {
        navigate(item.route);
      }
    }
  };

  const handleResetFilters = () => {
    setTypeFilter('all');
    setReadFilter('all');
    setFromDate('');
    setToDate('');
    setSearchQuery('');
    setPage(1);
    setSelectedIds([]);
  };

  return (
    <div className="space-y-5 pb-12">
      <PageHeader
        title="Notifications"
        subtitle="Full activity feed of marks submissions, review decisions, spreadsheet imports, and user onboarding alerts."
        breadcrumbs={[
          { label: 'Dashboard', to: '/dashboard' },
          { label: 'Notifications' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Settings className="h-4 w-4" />}
              onClick={() => setSettingsOpen(true)}
            >
              Settings
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={unreadCount === 0}
              leftIcon={<CheckCheck className="h-4 w-4" />}
              onClick={() => {
                markAllNotificationsRead();
                addToast({
                  title: 'All notifications marked as read',
                  variant: 'success',
                });
              }}
            >
              Mark all as read ({unreadCount})
            </Button>
          </div>
        }
      />

      <Card className="p-4 bg-white border border-[#ECECEC]">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div className="lg:col-span-2">
            <Input
              label="Search"
              placeholder="Search notifications..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <Select
            label="Type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            options={TYPE_OPTIONS}
          />

          <Select
            label="Status"
            value={readFilter}
            onChange={(e) => {
              setReadFilter(e.target.value);
              setPage(1);
            }}
            options={STATUS_OPTIONS}
          />

          <Input
            label="From Date"
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />

          <div className="flex items-end gap-2">
            <Input
              label="To Date"
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="md"
              title="Reset filters"
              aria-label="Reset filters"
              onClick={handleResetFilters}
              className="shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </Card>

      <Card className="p-0 overflow-hidden bg-white border border-[#ECECEC]">
        {/* Bulk Action Toolbar */}
        <div className="px-4 py-3 border-b border-[#ECECEC] bg-[#FAFAFA] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Checkbox
              checked={allOnPageSelected}
              onChange={handleToggleSelectAllOnPage}
              label={
                selectedIds.length > 0
                  ? `${selectedIds.length} selected`
                  : `Select all on page (${paginatedItems.length})`
              }
            />
          </div>

          <div className="flex items-center gap-2">
            {selectedIds.length > 0 && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<CheckCheck className="h-3.5 w-3.5" />}
                  onClick={handleMarkSelectedRead}
                >
                  Mark selected as read
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  Delete selected
                </Button>
              </>
            )}
            <span className="text-[12px] text-ink-500 tabular-nums">
              {filteredNotifications.length} item
              {filteredNotifications.length === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        {/* List */}
        {paginatedItems.length === 0 ? (
          <EmptyState
            icon={<Bell className="h-7 w-7" />}
            title="No notifications match your filters"
            description="Adjust the type, read status, or date filters to view earlier alerts."
            actionLabel="Reset filters"
            onAction={handleResetFilters}
          />
        ) : (
          <div className="p-3 space-y-1.5" role="list">
            {paginatedItems.map((item) => (
              <NotificationRow
                key={item.id}
                item={item}
                onSelect={handleRowSelect}
                onToggleRead={(it) => toggleNotificationRead(it.id)}
                selectable
                selected={selectedIds.includes(item.id)}
                onToggleChecked={handleToggleItem}
                compact={false}
              />
            ))}
          </div>
        )}

        {/* Pagination */}
        {filteredNotifications.length > PAGE_SIZE && (
          <div className="px-4 py-3 border-t border-[#ECECEC] bg-[#FAFAFA] flex items-center justify-between">
            <p className="text-[12px] text-ink-500 tabular-nums">
              Page {currentPage} of {totalPages}
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={currentPage <= 1}
                leftIcon={<ChevronLeft className="h-4 w-4" />}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={currentPage >= totalPages}
                rightIcon={<ChevronRight className="h-4 w-4" />}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>

      <NotificationSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        title="Delete selected notifications?"
        description={`Remove ${selectedIds.length} notification(s) permanently from your alert history?`}
        confirmLabel="Delete selected"
        variant="danger"
        onConfirm={handleConfirmDeleteSelected}
      />
    </div>
  );
};
