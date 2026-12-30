export type TaskStatus = "todo" | "in-progress" | "completed"

export type TaskPriority = "low" | "medium" | "high"

export type TaskRepetition =
  | "none"
  | "daily"
  | "weekly"
  | "monthly";

export type TaskRecurrenceMode = "FIXED_SCHEDULE" | "AFTER_COMPLETION";
export type TaskRecurrence = {
  frequency: Exclude<TaskRepetition, "none">;
  interval: number;
  mode: TaskRecurrenceMode;
  weekdays: number[];
  anchorDay?: number | null;
  active: boolean;
};

export const priorityWeight: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
}

export type Task = {
  id: string;
  householdId: string;
  title: string;
  description?: string | null;
  category: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigneeId: string;
  assigneeIds?: string[];
  assignees?: TaskAssignee[];
  dueDate: string | null;
  dueTime?: string | null;
  createdAt?: string;
  repetition: TaskRepetition;
  recurrence?: TaskRecurrence | null;
  occurrenceDate?: string | null;
  skippedAt?: string | null;
  pointsAwarded: number;
  pointsAwardedTo?: string;
  createdBy: string;
  completion?: TaskCompletionSummary | null;
  checklistItems?: TaskChecklistItem[];
};

export type TaskChecklistItem = {
  id: string;
  content: string;
  completed: boolean;
  position: number;
  createdAt: string;
  completedBy: string | null;
  completedByName?: string | null;
  completedAt: string | null;
};

export type TaskAssignee = { id: string; name: string; active: boolean };
export type TaskCompletionSummary = {
  completedBy: string;
  completedByName?: string;
  awards: Array<{ userId: string; name?: string; pointsAwarded: number; position: number }>;
};

export type TaskInput = {
  title: string
  description: string | null
  category: string
  priority: TaskPriority
  dueDate: string | null
  dueTime: string | null
  repetition: TaskRepetition
  recurrenceInterval: number
  recurrenceMode: TaskRecurrenceMode
  recurrenceWeekdays: number[]
  recurrenceScope?: "THIS" | "THIS_AND_FUTURE"
  assigneeIds: string[]
  checklistItems: string[]
}

