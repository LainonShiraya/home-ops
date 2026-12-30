export type NotificationCategory = 'TASK_ASSIGNED' | 'TASK_COMPLETED' | 'REWARD_REDEEMED' | 'REWARD_APPROVED' | 'REWARD_REJECTED';

export const notificationContent: Record<NotificationCategory, { title: string; message: string; navigationPath: '/tasks' | '/household' }> = {
  TASK_ASSIGNED: { title: 'Nowe zadanie', message: 'Przypisano Ci nowe zadanie.', navigationPath: '/tasks' },
  TASK_COMPLETED: { title: 'Zadanie ukończone', message: 'Przypisana osoba ukończyła zadanie.', navigationPath: '/tasks' },
  REWARD_REDEEMED: { title: 'Zakup nagrody', message: 'Ktoś kupił nagrodę, której jesteś autorem.', navigationPath: '/household' },
  REWARD_APPROVED: { title: 'Nagroda zatwierdzona', message: 'Twoje zamówienie nagrody zostało zatwierdzone.', navigationPath: '/household' },
  REWARD_REJECTED: { title: 'Nagroda odrzucona', message: 'Twoje zamówienie nagrody zostało odrzucone.', navigationPath: '/household' },
};
