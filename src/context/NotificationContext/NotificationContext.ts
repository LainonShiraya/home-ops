import { createContext } from 'react';
import type { Notification } from '../../types/notification';

export type NotificationContextValue = {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  remove: (notificationId: string) => Promise<void>;
  clear: () => Promise<void>;
};

export const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);
