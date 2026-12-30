import { useAuth } from '@clerk/react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { apiRequest, getApiErrorMessage } from '../../api/apiClient';
import type { Notification, NotificationPage } from '../../types/notification';
import { NotificationContext } from './NotificationContext';

const PAGE_SIZE = 20;

export default function NotificationProvider({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const owner = isLoaded && isSignedIn ? userId ?? null : null;
  return <NotificationStateProvider key={owner ?? 'signed-out'} owner={owner}>
    {children}
  </NotificationStateProvider>;
}

function NotificationStateProvider({ children, owner }: { children: ReactNode; owner: string | null }) {
  const { getToken, isLoaded } = useAuth();
  const ownerRef = useRef(owner);
  const refreshInFlight = useRef(false);
  const refreshPending = useRef(false);
  const isSignedIn = owner !== null;
  const userId = owner;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!isLoaded) return;
    if (!isSignedIn || !userId) {
      setNotifications([]);
      setUnreadCount(0);
      setNextCursor(null);
      setError(null);
      return;
    }
    if (refreshInFlight.current) {
      refreshPending.current = true;
      return;
    }
    refreshInFlight.current = true;
    const owner = userId;
    setLoading(true);
    setError(null);
    try {
      do {
        refreshPending.current = false;
        const [page, count] = await Promise.all([
          apiRequest<NotificationPage>(getToken, `/notifications?limit=${PAGE_SIZE}`),
          apiRequest<{ unreadCount: number }>(getToken, '/notifications/unread-count'),
        ]);
        if (ownerRef.current !== owner) return;
        setNotifications(page.notifications);
        setUnreadCount(count.unreadCount);
        setNextCursor(page.nextCursor);
      } while (refreshPending.current);
    } catch (requestError) {
      if (ownerRef.current === owner) setError(getApiErrorMessage(requestError, 'Nie udało się pobrać powiadomień.'));
    } finally {
      refreshInFlight.current = false;
      refreshPending.current = false;
      if (ownerRef.current === owner) setLoading(false);
    }
  }, [getToken, isLoaded, isSignedIn, userId]);

  const loadMore = useCallback(async () => {
    if (!isSignedIn || !userId || !nextCursor || loadingMore) return;
    const owner = userId;
    setLoadingMore(true);
    setError(null);
    try {
      const page = await apiRequest<NotificationPage>(getToken, `/notifications?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(nextCursor)}`);
      if (ownerRef.current !== owner) return;
      setNotifications((current) => {
        const existing = new Set(current.map((notification) => notification.id));
        return [...current, ...page.notifications.filter((notification) => !existing.has(notification.id))];
      });
      setNextCursor(page.nextCursor);
    } catch (requestError) {
      if (ownerRef.current === owner) setError(getApiErrorMessage(requestError, 'Nie udało się wczytać kolejnych powiadomień.'));
    } finally {
      if (ownerRef.current === owner) setLoadingMore(false);
    }
  }, [getToken, isSignedIn, loadingMore, nextCursor, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    const refreshWhenActive = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(refreshWhenActive, 30_000);
    const handleServiceWorkerMessage = (event: MessageEvent) => {
      if (event.data?.type === 'homeops:notifications-changed') refreshWhenActive();
    };
    document.addEventListener('visibilitychange', refreshWhenActive);
    window.addEventListener('focus', refreshWhenActive);
    window.addEventListener('pageshow', refreshWhenActive);
    navigator.serviceWorker?.addEventListener('message', handleServiceWorkerMessage);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshWhenActive);
      window.removeEventListener('focus', refreshWhenActive);
      window.removeEventListener('pageshow', refreshWhenActive);
      navigator.serviceWorker?.removeEventListener('message', handleServiceWorkerMessage);
    };
  }, [isLoaded, isSignedIn, refresh]);

  const markAsRead = useCallback(async (notificationId: string) => {
    const notification = notifications.find((item) => item.id === notificationId);
    if (!notification || notification.readAt) return;
    const updated = await apiRequest<Notification>(getToken, `/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'PATCH' });
    setNotifications((current) => current.map((item) => item.id === notificationId ? updated : item));
    setUnreadCount((count) => Math.max(0, count - 1));
  }, [getToken, notifications]);

  const markAllAsRead = useCallback(async () => {
    await apiRequest<{ updatedCount: number }>(getToken, '/notifications/read-all', { method: 'PATCH' });
    setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt ?? new Date().toISOString() })));
    setUnreadCount(0);
  }, [getToken]);

  const remove = useCallback(async (notificationId: string) => {
    await apiRequest<{ deleted: boolean }>(getToken, `/notifications/${encodeURIComponent(notificationId)}`, { method: 'DELETE' });
    setNotifications((current) => current.filter((item) => item.id !== notificationId));
    await refresh();
  }, [getToken, refresh]);

  const clear = useCallback(async () => {
    await apiRequest<{ deletedCount: number }>(getToken, '/notifications', { method: 'DELETE' });
    setNotifications([]);
    setUnreadCount(0);
    setNextCursor(null);
  }, [getToken]);

  return <NotificationContext.Provider value={{
    notifications,
    unreadCount,
    loading,
    loadingMore,
    error,
    hasMore: nextCursor !== null,
    refresh,
    loadMore,
    markAsRead,
    markAllAsRead,
    remove,
    clear,
  }}>
    {children}
  </NotificationContext.Provider>;
}
