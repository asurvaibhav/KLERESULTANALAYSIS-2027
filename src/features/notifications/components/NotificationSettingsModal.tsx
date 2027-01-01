import React, { useEffect, useState } from 'react';
import { Button, Modal, Switch } from '@/src/components/ui';
import { notificationService } from '@/src/services';
import { useAuthStore } from '@/src/store/authStore';
import { useUiStore } from '@/src/store/uiStore';
import type { NotificationPreferences } from '@/src/types';

export interface NotificationSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const NotificationSettingsModal: React.FC<NotificationSettingsModalProps> = ({
  open,
  onClose,
}) => {
  const user = useAuthStore((s) => s.user);
  const addToast = useUiStore((s) => s.addToast);

  const [prefs, setPrefs] = useState<NotificationPreferences>({
    userId: user?.id ?? 0,
    marksSubmitted: true,
    marksReviewed: true,
    importsCompleted: true,
    userInvites: true,
  });

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    void notificationService
      .getPreferences(user.id)
      .then((loaded) => {
        if (active) setPrefs(loaded);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, user]);

  const handleSave = async () => {
    if (!user) return;
    try {
      const saved = await notificationService.savePreferences(user.id, prefs);
      setPrefs(saved);
      addToast({
        title: 'Notification preferences saved',
        description: 'Your alert delivery settings have been updated.',
        variant: 'success',
      });
      onClose();
    } catch (err) {
      addToast({
        title: 'Unable to save preferences',
        description:
          err instanceof Error ? err.message : 'Please check your connection and try again.',
        variant: 'error',
      });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Notification settings"
      subtitle="Choose which institutional activity events trigger alerts in your feed."
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={handleSave}>
            Save preferences
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-4 p-3.5 rounded-[14px] border border-[#ECECEC] bg-[#FAFAFA]">
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink-900">Marks submitted</p>
            <p className="text-[12px] text-ink-500 mt-0.5">
              Notify when faculty submit a marks batch for verification.
            </p>
          </div>
          <Switch
            checked={prefs.marksSubmitted}
            onChange={(checked) =>
              setPrefs((prev) => ({ ...prev, marksSubmitted: checked }))
            }
            id="pref-marks-submitted"
          />
        </div>

        <div className="flex items-start justify-between gap-4 p-3.5 rounded-[14px] border border-[#ECECEC] bg-[#FAFAFA]">
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink-900">
              Marks approved or returned
            </p>
            <p className="text-[12px] text-ink-500 mt-0.5">
              Notify when an academic approver approves, returns, or reopens a batch.
            </p>
          </div>
          <Switch
            checked={prefs.marksReviewed}
            onChange={(checked) =>
              setPrefs((prev) => ({ ...prev, marksReviewed: checked }))
            }
            id="pref-marks-reviewed"
          />
        </div>

        <div className="flex items-start justify-between gap-4 p-3.5 rounded-[14px] border border-[#ECECEC] bg-[#FAFAFA]">
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink-900">
              Imports completed
            </p>
            <p className="text-[12px] text-ink-500 mt-0.5">
              Notify when bulk student spreadsheet imports finish processing.
            </p>
          </div>
          <Switch
            checked={prefs.importsCompleted}
            onChange={(checked) =>
              setPrefs((prev) => ({ ...prev, importsCompleted: checked }))
            }
            id="pref-imports-completed"
          />
        </div>

        <div className="flex items-start justify-between gap-4 p-3.5 rounded-[14px] border border-[#ECECEC] bg-[#FAFAFA]">
          <div className="min-w-0">
            <p className="text-[14px] font-bold text-ink-900">User invites</p>
            <p className="text-[12px] text-ink-500 mt-0.5">
              Notify when faculty onboarding invites are sent or accounts are created.
            </p>
          </div>
          <Switch
            checked={prefs.userInvites}
            onChange={(checked) =>
              setPrefs((prev) => ({ ...prev, userInvites: checked }))
            }
            id="pref-user-invites"
          />
        </div>
      </div>
    </Modal>
  );
};
