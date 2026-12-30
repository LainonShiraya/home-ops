export type TaskStatus = "todo" | "in-progress" | "completed"

export type TaskPriority = "low" | "medium" | "high"

export type TaskRepetition =
  | "none"
  | "daily"
  | "weekly"
  | "monthly";

export const priorityWeight: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
}

export type Task = {
  id: string;
  householdId: string;
  title: string;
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
  pointsAwarded: number;
  pointsAwardedTo?: string;
  createdBy: string;
  completion?: TaskCompletionSummary | null;
};

export type TaskAssignee = { id: string; name: string; active: boolean };
export type TaskCompletionSummary = {
  completedBy: string;
  completedByName?: string;
  awards: Array<{ userId: string; name?: string; pointsAwarded: number; position: number }>;
};

export type TaskInput = {
  title: string
  category: string
  priority: TaskPriority
  dueDate: string | null
  dueTime: string | null
  repetition: TaskRepetition
  assigneeIds: string[]
}

