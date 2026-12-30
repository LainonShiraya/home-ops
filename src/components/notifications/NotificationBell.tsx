import { BadgeCheck, Bell, CheckCircle2, CircleX, ClipboardCheck, Gift, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { getApiErrorMessage } from '../../api/apiClient';
import type { Notification, NotificationCategory } from '../../types/notification';
import { useNotifications } from '../../context/NotificationContext/useNotifications';

const categoryStyles: Record<NotificationCategory, { icon: typeof Bell; color: string }> = {
  TASK_ASSIGNED: { icon: ClipboardCheck, color: 'bg-blue-100 text-blue-700' },
  TASK_COMPLETED: { icon: CheckCircle2, color: 'bg-emerald-100 text-emerald-700' },
  REWARD_REDEEMED: { icon: Gift, color: 'bg-violet-100 text-violet-700' },
  REWARD_APPROVED: { icon: BadgeCheck, color: 'bg-emerald-100 text-emerald-700' },
  REWARD_REJECTED: { icon: CircleX, color: 'bg-rose-100 text-rose-700' },
};

function relativeTime(value: string) {
  const ageSeconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (ageSeconds < 45) return 'teraz';
  const formatter = new Intl.RelativeTimeFormat('pl', { numeric: 'auto' });
  if (ageSeconds < 3_600) return formatter.format(-Math.floor(ageSeconds / 60), 'minute');
  if (ageSeconds < 86_400) return formatter.format(-Math.floor(ageSeconds / 3_600), 'hour');
  return formatter.format(-Math.floor(ageSeconds / 86_400), 'day');
}

function NotificationRow({ notification, onRead, onRemove, onNavigate }: {
  notification: Notification;
  onRead: (notification: Notification) => void;
  onRemove: (notification: Notification) => void;
  onNavigate: () => void;
}) {
  const { icon: Icon, color } = categoryStyles[notification.category];
  const unread = notification.readAt === null;
  return <article className={`flex min-w-0 items-start gap-2 border-b border-slate-100 px-3 py-3 last:border-b-0 ${unread ? 'bg-indigo-50/60' : 'bg-white'}`}>
    <span className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg ${color}`} aria-hidden="true"><Icon size={17} /></span>
    <Link
      to={notification.navigationPath}
      onClick={() => { if (unread) onRead(notification); onNavigate(); }}
      className="min-w-0 flex-1 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      aria-label={`${unread ? 'Nieprzeczytane. ' : ''}${notification.title}. ${notification.message}. ${relativeTime(notification.createdAt)}`}
    >
      <span className={`block break-words text-sm [overflow-wrap:anywhere] ${unread ? 'font-semibold text-slate-900' : 'font-medium text-slate-700'}`}>{notification.title}</span>
      <span className="mt-0.5 block break-words text-xs leading-5 text-slate-600 [overflow-wrap:anywhere]">{notification.message}</span>
      <time dateTime={notification.createdAt} className="mt-1 block text-[11px] text-slate-400">{relativeTime(notification.createdAt)}</time>
    </Link>
    <button
      type="button"
      onClick={() => onRemove(notification)}
      aria-label={`Usuń powiadomienie: ${notification.title}`}
      title="Usuń powiadomienie"
      className="flex size-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
    ><X size={16} aria-hidden="true" /></button>
  </article>;
}

function NotificationBell() {
  const [isOpen, setIsOpen] = useState(false);
  const [desktopPosition, setDesktopPosition] = useState({ top: 0, right: 0 });
  const [confirmClear, setConfirmClear] = useState(false);
  const [actionError, setActionError] = useState('');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const {
    notifications,
    unreadCount,
    loading,
    loadingMore,
    error,
    hasMore,
    refresh,
    loadMore,
    markAsRead,
    markAllAsRead,
    remove,
    clear,
  } = useNotifications();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setIsOpen(false); };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const openPanel = () => {
    if (!isOpen && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setDesktopPosition({ top: rect.bottom + 8, right: window.innerWidth - rect.right });
      void refresh();
      setActionError('');
    }
    setIsOpen((current) => !current);
  };

  const handleRead = (notification: Notification) => {
    void markAsRead(notification.id).catch((requestError: unknown) => setActionError(getApiErrorMessage(requestError, 'Nie udało się oznaczyć powiadomienia jako przeczytane.')));
  };
  const handleRemove = (notification: Notification) => {
    void remove(notification.id).catch((requestError: unknown) => setActionError(getApiErrorMessage(requestError, 'Nie udało się usunąć powiadomienia.')));
  };
  const handleMarkAll = () => {
    void markAllAsRead().catch((requestError: unknown) => setActionError(getApiErrorMessage(requestError, 'Nie udało się oznaczyć powiadomień jako przeczytane.')));
  };
  const handleClear = () => {
    void clear().then(() => setConfirmClear(false)).catch((requestError: unknown) => setActionError(getApiErrorMessage(requestError, 'Nie udało się wyczyścić powiadomień.')));
  };

  return <>
    <button
      ref={triggerRef}
      type="button"
      onClick={openPanel}
      className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-700 sm:size-10"
      aria-label={unreadCount ? `Powiadomienia, ${unreadCount} nieprzeczytanych` : 'Powiadomienia'}
      aria-expanded={isOpen}
      aria-controls="notification-panel"
    >
      <Bell size={20} aria-hidden="true" />
      {unreadCount > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{unreadCount > 99 ? '99+' : unreadCount}</span>}
    </button>
    {isOpen && createPortal(<>
      <button type="button" aria-label="Zamknij powiadomienia" className="fixed inset-0 z-[100] cursor-default" onClick={() => setIsOpen(false)} />
      <section
        id="notification-panel"
        role="dialog"
        aria-labelledby="notification-panel-title"
        className="notification-panel fixed z-[101] flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
        style={{ '--notification-top': `${desktopPosition.top}px`, '--notification-right': `${desktopPosition.right}px` } as React.CSSProperties}
      >
        <div className="shrink-0 border-b border-slate-100 px-3 py-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <h2 id="notification-panel-title" className="min-w-0 font-semibold text-slate-900">Powiadomienia</h2>
            <button type="button" onClick={() => { setConfirmClear(true); setActionError(''); }} disabled={!notifications.length} className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40">Wyczyść</button>
          </div>
          {unreadCount > 0 && <button type="button" onClick={handleMarkAll} className="mt-2 min-h-9 rounded-lg text-left text-xs font-medium text-indigo-700 hover:text-indigo-800 focus-visible:outline-2 focus-visible:outline-indigo-600">Oznacz wszystkie jako przeczytane</button>}
        </div>
        {confirmClear && <div role="alertdialog" aria-label="Potwierdź wyczyszczenie powiadomień" className="shrink-0 border-b border-amber-100 bg-amber-50 px-3 py-3">
          <p className="text-sm font-medium text-slate-800">Wyczyścić wszystkie powiadomienia?</p>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmClear(false)} className="min-h-9 rounded-lg px-3 text-xs font-medium text-slate-600 hover:bg-white">Anuluj</button>
            <button type="button" onClick={handleClear} className="min-h-9 rounded-lg bg-rose-600 px-3 text-xs font-medium text-white hover:bg-rose-700">Wyczyść</button>
          </div>
        </div>}
        {actionError && <p role="alert" className="shrink-0 px-3 pt-2 text-xs text-rose-700">{actionError}</p>}
        {error && <div role="alert" className="shrink-0 px-3 py-3 text-sm text-rose-700"><p>{error}</p><button type="button" onClick={() => void refresh()} className="mt-2 rounded-lg text-xs font-semibold underline">Spróbuj ponownie</button></div>}
        {loading && notifications.length === 0 && !error ? <p role="status" className="px-4 py-8 text-center text-sm text-slate-500">Ładowanie powiadomień…</p> : null}
        {!loading && !error && notifications.length === 0 && <div className="px-4 py-8 text-center">
          <Bell size={28} className="mx-auto text-slate-300" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-slate-700">Brak powiadomień</p>
          <p className="mt-1 text-xs text-slate-400">Nowe informacje pojawią się tutaj.</p>
        </div>}
        {notifications.length > 0 && <div className="min-h-0 overflow-y-auto overscroll-contain">
          {notifications.map((notification) => <NotificationRow key={notification.id} notification={notification} onRead={handleRead} onRemove={handleRemove} onNavigate={() => setIsOpen(false)} />)}
          {hasMore && <div className="p-2 text-center"><button type="button" disabled={loadingMore} onClick={() => void loadMore()} className="min-h-9 rounded-lg px-3 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">{loadingMore ? 'Ładowanie…' : 'Pokaż starsze'}</button></div>}
        </div>}
      </section>
    </>, document.body)}
  </>;
}

export default NotificationBell;
