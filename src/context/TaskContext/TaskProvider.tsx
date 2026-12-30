import { useAuth } from '@clerk/react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { apiRequest } from '../../api/apiClient';
import type { Task, TaskInput } from '../../types/task';
import { getTaskPoints } from '../../utils/taskUtils';
import { secureUuid } from '../../utils/secureUuid';
import { useHouseholds } from '../HouseholdContext/useHouseholds';
import { useNotifications } from '../NotificationContext/useNotifications';
import { TaskContext } from './TaskContext';

type ApiTask = Omit<Task, 'status' | 'priority' | 'repetition'> & { status: string; priority: string; repetition: string };
const mapTask = (task: ApiTask): Task => ({ ...task, status: task.status.toLowerCase().replace('_', '-') as Task['status'], priority: task.priority.toLowerCase() as Task['priority'], repetition: task.repetition.toLowerCase() as Task['repetition'] });
const toApiInput = (input: TaskInput) => ({ ...input, priority: input.priority.toUpperCase(), repetition: input.repetition.toUpperCase() });

export function TaskProvider({ children }: { children: ReactNode }) {
  const { getToken } = useAuth();
  const { activeHousehold, currentUserId, refreshPoints } = useHouseholds();
  const { addNotification } = useNotifications();
  const [taskState, setTaskState] = useState<{ householdId: string; rows: Task[] }>();
  const tasks = useMemo(() => taskState && taskState.householdId === activeHousehold?.id ? taskState.rows : [], [activeHousehold?.id, taskState]);
  const [reload, setReload] = useState(0);
  const [pendingTaskIds, setPendingTaskIds] = useState<string[]>([]);
  const pendingRef = useRef(new Set<string>());
  const idempotencyKeys = useRef(new Map<string, string>());
  useEffect(() => {
    const householdId = activeHousehold?.id;
    if (!householdId) return;
    let active = true;
    void apiRequest<ApiTask[]>(getToken, `/tasks?householdId=${encodeURIComponent(householdId)}`)
      .then((rows) => { if (active) setTaskState({ householdId, rows: rows.map(mapTask) }); })
      .catch(() => { if (active) setTaskState({ householdId, rows: [] }); });
    return () => { active = false; };
  }, [activeHousehold?.id, getToken, reload]);
  const createTask = useCallback(async (input: TaskInput) => {
    if (!activeHousehold) return;
    await apiRequest(getToken, '/tasks', { method: 'POST', body: JSON.stringify({ ...toApiInput(input), pointsAwarded: getTaskPoints(input.priority), householdId: activeHousehold.id }) });
    setReload((value) => value + 1);
  }, [activeHousehold, getToken]);
  const updateTask = useCallback(async (taskId: string, input: TaskInput) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}`, { method: 'PATCH', body: JSON.stringify({ ...toApiInput(input), pointsAwarded: getTaskPoints(input.priority) }) });
    setReload((value) => value + 1);
  }, [getToken]);
  const deleteTask = useCallback(async (taskId: string) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' });
    setReload((value) => value + 1);
  }, [getToken]);
  const skipTask = useCallback(async (taskId: string) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/skip`, { method: 'POST' });
    setReload((value) => value + 1);
  }, [getToken]);
  const restoreSkippedTask = useCallback(async (taskId: string) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/restore-skip`, { method: 'POST' });
    setReload((value) => value + 1);
  }, [getToken]);
  const stopRecurrence = useCallback(async (taskId: string) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/stop-recurrence`, { method: 'POST' });
    setReload((value) => value + 1);
  }, [getToken]);
  const toggleTaskStatus = useCallback(async (taskId: string) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task || pendingRef.current.has(taskId)) return;
    const next = task.status === 'completed' ? 'reopen' : 'complete';
    const operationId = `${taskId}:${next}`;
    const key = idempotencyKeys.current.get(operationId) ?? secureUuid();
    idempotencyKeys.current.set(operationId, key);
    pendingRef.current.add(taskId);
    setPendingTaskIds((ids) => [...ids, taskId]);
    try {
      await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/${next}`, { method: 'POST', headers: { 'Idempotency-Key': key } });
      idempotencyKeys.current.delete(operationId);
      setReload((value) => value + 1);
      await refreshPoints();
      if (next === 'complete' && task.createdBy !== currentUserId) {
        addNotification({ householdId: task.householdId, userId: task.createdBy, type: 'task-completed', title: 'Zadanie ukończone', message: `Ukończono „${task.title}”.` });
      }
    } finally {
      pendingRef.current.delete(taskId);
      setPendingTaskIds((ids) => ids.filter((id) => id !== taskId));
    }
  }, [addNotification, currentUserId, getToken, refreshPoints, tasks]);
  const setChecklistCompletion = useCallback(async (taskId: string, itemId: string, completed: boolean) => {
    const previousItem = tasks.find((task) => task.id === taskId)?.checklistItems?.find((item) => item.id === itemId);
    setTaskState((state) => state ? { ...state, rows: state.rows.map((task) => task.id !== taskId ? task : {
      ...task,
      checklistItems: task.checklistItems?.map((item) => item.id === itemId ? { ...item, completed, completedBy: completed ? currentUserId ?? null : null, completedAt: completed ? new Date().toISOString() : null } : item),
    }) } : state);
    try {
      await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/checklist/${encodeURIComponent(itemId)}`, { method: 'PATCH', body: JSON.stringify({ completed }) });
      setReload((value) => value + 1);
    } catch (error) {
      setTaskState((state) => state ? { ...state, rows: state.rows.map((task) => task.id !== taskId ? task : {
        ...task,
        checklistItems: task.checklistItems?.map((item) => item.id === itemId && previousItem ? { ...item, completed: previousItem.completed, completedBy: previousItem.completedBy, completedAt: previousItem.completedAt } : item),
      }) } : state);
      throw error;
    }
  }, [currentUserId, getToken, tasks]);
  const addChecklistItem = useCallback(async (taskId: string, content: string) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/checklist`, { method: 'POST', body: JSON.stringify({ content }) });
    setReload((value) => value + 1);
  }, [getToken]);
  const updateChecklistItem = useCallback(async (taskId: string, itemId: string, content: string) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/checklist/${encodeURIComponent(itemId)}`, { method: 'PATCH', body: JSON.stringify({ content }) });
    setReload((value) => value + 1);
  }, [getToken]);
  const deleteChecklistItem = useCallback(async (taskId: string, itemId: string) => {
    await apiRequest(getToken, `/tasks/${encodeURIComponent(taskId)}/checklist/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
    setReload((value) => value + 1);
  }, [getToken]);
  return <TaskContext.Provider value={{ tasks, pendingTaskIds, createTask, updateTask, deleteTask, skipTask, restoreSkippedTask, stopRecurrence, toggleTaskStatus, setChecklistCompletion, addChecklistItem, updateChecklistItem, deleteChecklistItem }}>{children}</TaskContext.Provider>;
}
