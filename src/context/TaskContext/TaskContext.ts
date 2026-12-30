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
};

export const TaskContext =
  createContext<TaskContextValue | undefined>(undefined);
