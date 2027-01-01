import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Info,
  RotateCcw,
} from 'lucide-react';
import { UserAvatar } from '@/src/components/ui/UserAvatar';
import { Checkbox } from '@/src/components/ui/Checkbox';
import { BrandLogo } from '@/src/components/brand/BrandLogo';
import { cn, formatNotificationTimestamp } from '@/src/lib/format';
import { resolveUserIdByActorName } from '@/src/services/profileMediaService';
import type { NotificationItem, NotificationSeverity } from '@/src/types';

export interface NotificationRowProps {
  item: NotificationItem;
  onSelect: (item: NotificationItem) => void;
  onToggleRead: (item: NotificationItem) => void;
  selectable?: boolean;
  selected?: boolean;
  onToggleChecked?: (id: number, checked: boolean) => void;
  isFocused?: boolean;
  onFocusRow?: () => void;
  compact?: boolean;
}

const SEVERITY_BADGE: Record<
  NotificationSeverity,
  { bg: string; icon: React.ReactNode }
> = {
  success: {
    bg: 'bg-[#2E9E5B] text-white',
    icon: <CheckCircle2 className="h-2.5 w-2.5 stroke-[2.5]" />,
  },
  info: {
    bg: 'bg-[#3B82C4] text-white',
    icon: <Info className="h-2.5 w-2.5 stroke-[2.5]" />,
  },
  warning: {
    bg: 'bg-[#F2A100] text-white',
    icon: <AlertTriangle className="h-2.5 w-2.5 stroke-[2.5]" />,
  },
  error: {
    bg: 'bg-[#D64545] text-white',
    icon: <AlertCircle className="h-2.5 w-2.5 stroke-[2.5]" />,
  },
};

export const NotificationRow: React.FC<NotificationRowProps> = ({
  item,
  onSelect,
  onToggleRead,
  selectable = false,
  selected = false,
  onToggleChecked,
  isFocused = false,
  onFocusRow,
  compact = true,
}) => {
  const isUnread = !item.readAt;
  const badge = SEVERITY_BADGE[item.severity] ?? SEVERITY_BADGE.info;
  const isUrgentStatus =
    item.actionStatus === 'Action needed' || item.actionStatus === 'Reopened';

  return (
    <div
      role="listitem"
      tabIndex={0}
      onFocus={onFocusRow}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(item);
        } else if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          onToggleRead(item);
        }
      }}
      className={cn(
        'group relative flex items-start gap-3 rounded-[16px] p-3 min-h-[72px] transition-colors duration-150 cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500',
        isUnread
          ? 'bg-[rgba(255,247,234,0.9)]'
          : 'bg-transparent',
        'hover:bg-[rgba(254,235,208,0.55)]',
        isFocused && 'ring-2 ring-primary-500/70 bg-[rgba(254,235,208,0.55)]',
        selected && 'bg-[#FFF7EA] ring-1 ring-primary-500/40'
      )}
    >
      {selectable && onToggleChecked && (
        <div
          className="pt-2 shrink-0"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Checkbox
            checked={selected}
            onChange={(checked) => onToggleChecked(item.id, checked)}
            id={`notif-select-${item.id}`}
          />
        </div>
      )}

      {/* Left: 40px Avatar or college logo with overlapping status badge */}
      <div className="relative h-10 w-10 shrink-0 mt-0.5">
        {item.actorRole === 'SYSTEM' ? (
          <div className="h-10 w-10 flex items-center justify-center">
            <BrandLogo variant="icon" size="sm" align="center" />
          </div>
        ) : (
          <UserAvatar
            userId={resolveUserIdByActorName(item.actorName)}
            name={item.actorName}
            size="md"
            className="h-10 w-10"
          />
        )}
        <span
          aria-hidden="true"
          className={cn(
            'absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full flex items-center justify-center ring-2 ring-white',
            badge.bg
          )}
        >
          {badge.icon}
        </span>
      </div>

      {/* Middle: Title + Description + Timestamp */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          {isUnread && (
            <span
              aria-label="Unread notification"
              className="h-2 w-2 rounded-full bg-primary-500 shrink-0"
            />
          )}
          <p className="text-[14px] font-bold text-ink-900 leading-[19px] truncate">
            {item.title}
          </p>
        </div>

        <p
          className={cn(
            'text-[13px] font-normal text-ink-500 leading-[18px] mt-0.5',
            compact ? 'line-clamp-2' : 'line-clamp-3'
          )}
        >
          {item.description}
        </p>

        <div className="flex items-center gap-2 mt-1">
          <span className="text-[12px] font-normal text-ink-300 leading-[16px]">
            {formatNotificationTimestamp(item.createdAt)}
          </span>
          {!compact && item.actorName && (
            <span className="text-[11px] text-ink-500 truncate">
              • {item.actorName}
            </span>
          )}
        </div>
      </div>

      {/* Right: Status label + hover-revealed read/unread toggle */}
      <div className="flex flex-col items-end justify-between self-stretch shrink-0 gap-1.5 pl-1">
        <span
          className={cn(
            'text-[12px] leading-[16px] whitespace-nowrap',
            isUrgentStatus
              ? 'font-bold text-primary-700'
              : 'font-medium text-ink-500'
          )}
        >
          {item.actionStatus}
        </span>

        <button
          type="button"
          title={isUnread ? 'Mark as read' : 'Mark as unread'}
          aria-label={isUnread ? 'Mark as read' : 'Mark as unread'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleRead(item);
          }}
          className={cn(
            'h-7 w-7 rounded-full flex items-center justify-center transition-opacity duration-150 cursor-pointer',
            'bg-white/90 border border-[#ECECEC] text-ink-500 hover:text-primary-700 hover:border-primary-500/40',
            'opacity-0 group-hover:opacity-100 focus-visible:opacity-100',
            'max-sm:opacity-100'
          )}
        >
          {isUnread ? (
            <Check className="h-3.5 w-3.5" />
          ) : (
            <RotateCcw className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );
};
