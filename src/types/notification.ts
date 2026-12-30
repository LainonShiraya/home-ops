export type NotificationCategory =
  | 'TASK_ASSIGNED'
  | 'TASK_COMPLETED'
  | 'REWARD_REDEEMED'
  | 'REWARD_APPROVED'
  | 'REWARD_REJECTED';

export type Notification = {
  id: string;
  category: NotificationCategory;
  householdId: string;
  title: string;
  message: string;
  navigationPath: '/tasks' | '/household';
  createdAt: string;
  readAt: string | null;
};

export type NotificationPage = {
  notifications: Notification[];
  nextCursor: string | null;
};
