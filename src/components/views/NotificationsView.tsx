import { useEffect, useState } from 'react';
import { CheckCheck, Check } from 'lucide-react';
import type { SentoolNotification } from '@/src/types/sentool';
import { sentoolApi } from '@/src/services/api';
import { formatTimestamp } from '../format';

interface NotificationsViewProps {
  onNotify: (title: string, tone: 'info' | 'success' | 'warning' | 'error', detail?: string) => void;
  onDataChanged: () => void;
}

export function NotificationsView({ onNotify, onDataChanged }: NotificationsViewProps) {
  const [items, setItems] = useState<SentoolNotification[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    sentoolApi
      .notifications()
      .then((res) => setItems(res.notifications))
      .catch((err) => onNotify('Failed to load notifications', 'error', err instanceof Error ? err.message : undefined))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const markAllRead = async () => {
    try {
      await sentoolApi.readAllNotifications();
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onDataChanged();
      onNotify('All notifications marked read', 'success');
    } catch (err) {
      onNotify('Action failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const markOneRead = async (id: string) => {
    try {
      await sentoolApi.readNotification(id);
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      onDataChanged();
    } catch {
      // ignore
    }
  };

  const unread = items.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#18181B] dark:text-[#F5F5F5]">
            Notification Center
          </h1>
          <p className="text-sm text-[#71717A] dark:text-[#929292] mt-1">
            System notices and provider readiness alerts ({unread} unread).
          </p>
        </div>
        {unread > 0 ? (
          <button
            type="button"
            onClick={() => void markAllRead()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E4E4E7] dark:border-[#292929] bg-[#FFFFFF] dark:bg-[#121212] text-xs font-medium hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer self-start sm:self-auto"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark all read
          </button>
        ) : null}
      </div>

      <div className="rounded-lg border border-[#E4E4E7] dark:border-[#202020] bg-[#FFFFFF] dark:bg-[#121212] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">Loading…</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#71717A] dark:text-[#929292]">No notifications recorded.</div>
        ) : (
          <div className="divide-y divide-[#E4E4E7] dark:divide-[#202020]">
            {items.map((n) => (
              <div
                key={n.id}
                className={`px-4 py-4 flex items-start justify-between gap-4 ${
                  n.isRead ? 'opacity-70' : ''
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-xs text-[#71717A] dark:text-[#929292]">
                    <span
                      className={`font-medium capitalize ${
                        n.severity === 'success'
                          ? 'text-[#22C55E]'
                          : n.severity === 'warning'
                            ? 'text-[#EAB308]'
                            : n.severity === 'error'
                              ? 'text-[#EF4444]'
                              : 'text-[#38BDF8]'
                      }`}
                    >
                      {n.severity}
                    </span>
                    {' · '}
                    <span className="font-mono tabular-nums">{formatTimestamp(n.createdAt)}</span>
                    {!n.isRead ? ' · Unread' : ''}
                  </p>
                  <p className="text-sm font-medium text-[#18181B] dark:text-[#F5F5F5]">{n.title}</p>
                  <p className="text-xs text-[#71717A] dark:text-[#929292]">{n.body}</p>
                </div>
                {!n.isRead ? (
                  <button
                    type="button"
                    onClick={() => void markOneRead(n.id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E4E4E7] dark:border-[#292929] text-xs hover:bg-[#F4F4F5] dark:hover:bg-[#171717] cursor-pointer shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Read
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
