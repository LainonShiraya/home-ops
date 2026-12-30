import TaskCard from "../components/tasks/TaskCard";
import TaskFilters, { type TaskFilter } from "../components/tasks/TaskFilters";
import TaskStats from "../components/tasks/TaskStats";
import { useEffect, useState } from "react";
import { getApiErrorMessage } from "../api/apiClient";
import { DEFAULT_HOUSEHOLD_TIME_ZONE, getTaskGroup, sortTasks, taskSortOptions, type TaskSort } from "../utils/taskDeadline";
import { useTaskUI } from "../context/TaskUIContext/useTaskUI";
import TaskModal from "../components/tasks/TaskModal";
import type { TaskInput, Task } from "../types/task";
import TaskDeleteModal from "../components/tasks/TaskDeleteModal";
import { useHouseholds } from "../context/HouseholdContext/useHouseholds";
import HouseholdEmptyState from "../components/household/HouseholdEmptyState";
import { useTasks } from "../context/TaskContext/useTasks";
import { ChevronDown } from "lucide-react";

function DashboardPage() {
  const { activeHousehold, currentUserId } = useHouseholds();
  const [activeFilter, setActiveFilter] = useState<TaskFilter>("mine");
  const [sortOverride, setSortOverride] = useState<{ userId: string; value: TaskSort }>();
  const [now, setNow] = useState(() => new Date());
  const { isTaskModalOpen, openTaskModal, closeTaskModal } = useTaskUI();
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const { tasks, pendingTaskIds, createTask, updateTask, deleteTask, toggleTaskStatus, skipTask, restoreSkippedTask, stopRecurrence,
    setChecklistCompletion, addChecklistItem, updateChecklistItem, deleteChecklistItem } = useTasks();
  const [actionError, setActionError] = useState("");
  const [isDeletingTask, setIsDeletingTask] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const savedSort = currentUserId ? localStorage.getItem(`homeops.task-sort:${currentUserId}`) as TaskSort | null : null;
  const sortBy = sortOverride && sortOverride.userId === currentUserId
    ? sortOverride.value
    : savedSort && taskSortOptions.some((option) => option.value === savedSort) ? savedSort : "due-nearest";
  const householdTasks = tasks.filter(
    (task) => task.householdId === activeHousehold?.id,
  );

  const isMine = (task: Task) => (task.assigneeIds?.length ? task.assigneeIds : [task.assigneeId]).includes(currentUserId ?? "");
  const myTasks = householdTasks.filter(isMine);

  const completedTasks = householdTasks.filter(
    (task) => task.status === "completed",
  );

  const timeZone = activeHousehold?.timeZone ?? DEFAULT_HOUSEHOLD_TIME_ZONE;
  const filteredTasks = sortTasks(
    householdTasks.filter((task) => {
      switch (activeFilter) {
        case "mine":
          return isMine(task);
        case "completed":
          return task.status === "completed";
        default:
          return true;
      }
    }),
    sortBy,
    now,
    timeZone,
  );
  const groupedTasks = sortBy === "due-nearest"
    ? [...filteredTasks.reduce((groups, task) => {
      const label = getTaskGroup(task, now, timeZone);
      const group = groups.get(label) ?? [];
      group.push(task);
      groups.set(label, group);
      return groups;
    }, new Map<string, Task[]>())]
    : [["", filteredTasks] as [string, Task[]]];

  const handleCreateTask = async (input: TaskInput) => {
    await createTask(input);
    setSelectedTask(null);
    closeTaskModal();
  };

  const handleUpdateTask = async (input: TaskInput) => {
    if (!selectedTask) {
      return;
    }

    await updateTask(selectedTask.id, input);
    setSelectedTask(null);
    closeTaskModal();
  };
  const handleEditTask = (task: Task) => {
    setSelectedTask(task);
    openTaskModal();
  };

  const confirmDeleteTask = async () => {
    if (!taskToDelete) {
      return;
    }

    try {
      setActionError("");
      setIsDeletingTask(true);
      await deleteTask(taskToDelete.id);
      setTaskToDelete(null);
    } catch (error) {
      setActionError(getApiErrorMessage(error));
    } finally {
      setIsDeletingTask(false);
    }
  };
  const handleToggleTask = async (taskId: string) => {
    setActionError("");
    try { await toggleTaskStatus(taskId); }
    catch (error) { setActionError(getApiErrorMessage(error)); }
  };
  const handleSkipTask = async (taskId: string) => {
    if (!window.confirm("Pominąć tylko to wystąpienie? Pozostałe zadania z serii pozostaną bez zmian.")) return;
    setActionError("");
    try { await skipTask(taskId); }
    catch (error) { setActionError(getApiErrorMessage(error)); }
  };
  const handleRestoreSkippedTask = async (taskId: string) => {
    setActionError("");
    try { await restoreSkippedTask(taskId); }
    catch (error) { setActionError(getApiErrorMessage(error)); }
  };
  const handleStopRecurrence = async (taskId: string) => {
    setActionError("");
    try { await stopRecurrence(taskId); }
    catch (error) { setActionError(getApiErrorMessage(error)); }
  };
  if (!activeHousehold) {
    return <HouseholdEmptyState />;
  }
  return (
    <main className="min-w-0 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-6">
      <h1 className="text-2xl font-bold text-slate-900 pb-2 lg:pb-4">
        Moje zadania
      </h1>

      <TaskFilters
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
      />
      <label className="mt-3 mb-4 flex max-w-sm items-center gap-3 text-sm text-slate-600">
        <span className="shrink-0">Sortuj</span>
        <span className="relative min-w-0 flex-1">
          <select aria-label="Sposób sortowania zadań" value={sortBy} onChange={(event) => {
            const value = event.target.value as TaskSort;
            setSortOverride({ userId: currentUserId ?? "", value });
            if (currentUserId) localStorage.setItem(`homeops.task-sort:${currentUserId}`, value);
          }} className="min-h-11 w-full appearance-none rounded-xl border border-slate-200 bg-white py-3 pl-4 pr-10 text-sm outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
            {taskSortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" />
        </span>
      </label>

      <TaskStats
        total={householdTasks.length}
        myTasks={myTasks.length}
        completed={completedTasks.length}
      />
      {actionError && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{actionError}</p>}
      <section className="mt-6 space-y-4">
        {groupedTasks.map(([label, groupTasks]) => <div key={label || "all"} className="space-y-3">
          {label && <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</h2>}
          {groupTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              now={now}
              timeZone={timeZone}
              onToggle={(taskId) => { void handleToggleTask(taskId); }}
              isPending={pendingTaskIds.includes(task.id)}
              onEdit={handleEditTask}
              onDelete={setTaskToDelete}
              onSkip={(taskId) => { void handleSkipTask(taskId); }}
              onRestoreSkipped={(taskId) => { void handleRestoreSkippedTask(taskId); }}
              onStopRecurrence={(taskId) => { void handleStopRecurrence(taskId); }}
              onChecklistCompletion={setChecklistCompletion}
              onAddChecklistItem={addChecklistItem}
              onUpdateChecklistItem={updateChecklistItem}
              onDeleteChecklistItem={deleteChecklistItem}
            />
          ))}
        </div>)}
      </section>
      <TaskModal
        isOpen={isTaskModalOpen}
        onSubmit={selectedTask ? handleUpdateTask : handleCreateTask}
        onClose={() => {
          setSelectedTask(null);
          closeTaskModal();
        }}
        initialValues={selectedTask ?? undefined}
      />
      <TaskDeleteModal
        task={taskToDelete}
        onConfirm={confirmDeleteTask}
        onClose={() => setTaskToDelete(null)}
        isPending={isDeletingTask}
      />
    </main>
  );
}

export default DashboardPage;
