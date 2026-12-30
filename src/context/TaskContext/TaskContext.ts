import { createContext } from "react";

import type { Task, TaskInput } from "../../types/task";

export type TaskContextValue = {
  tasks: Task[];
  pendingTaskIds: string[];

  createTask: (input: TaskInput) => Promise<void>;
  updateTask: (taskId: string, input: TaskInput) => Promise<void>;
  deleteTask: (taskId: string) => Promise<void>;
  skipTask: (taskId: string) => Promise<void>;
  restoreSkippedTask: (taskId: string) => Promise<void>;
  stopRecurrence: (taskId: string) => Promise<void>;
  toggleTaskStatus: (taskId: string) => Promise<void>;
  setChecklistCompletion: (taskId: string, itemId: string, completed: boolean) => Promise<void>;
  addChecklistItem: (taskId: string, content: string) => Promise<void>;
  updateChecklistItem: (taskId: string, itemId: string, content: string) => Promise<void>;
  deleteChecklistItem: (taskId: string, itemId: string) => Promise<void>;
};

export const TaskContext =
  createContext<TaskContextValue | undefined>(undefined);
