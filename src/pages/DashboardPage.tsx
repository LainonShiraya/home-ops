import TaskCard from "../components/tasks/TaskCard";
import TaskFilters, { type TaskFilter } from "../components/tasks/TaskFilters";
import TaskStats from "../components/tasks/TaskStats";
import { useState } from "react";
import { getApiErrorMessage } from "../api/apiClient";
import { sortTasksByPriority } from "../utils/taskUtils";
import { useTaskUI } from "../context/TaskUIContext/useTaskUI";
import TaskModal from "../components/tasks/TaskModal";
import type { TaskInput, Task } from "../types/task";
import TaskDeleteModal from "../components/tasks/TaskDeleteModal";
import { useHouseholds } from "../context/HouseholdContext/useHouseholds";
import HouseholdEmptyState from "../components/household/HouseholdEmptyState";
import { useTasks } from "../context/TaskContext/useTasks";

function DashboardPage() {
  const { activeHousehold, currentUserId } = useHouseholds();
  const [activeFilter, setActiveFilter] = useState<TaskFilter>("mine");
  const { isTaskModalOpen, openTaskModal, closeTaskModal } = useTaskUI();
  const [selectedTask, setSelectedTask] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const { tasks, pendingTaskIds, createTask, updateTask, deleteTask, toggleTaskStatus } =
    useTasks();
  const [actionError, setActionError] = useState("");
  const [isDeletingTask, setIsDeletingTask] = useState(false);
  const householdTasks = tasks.filter(
    (task) => task.householdId === activeHousehold?.id,
  );

  const isMine = (task: Task) => (task.assigneeIds?.length ? task.assigneeIds : [task.assigneeId]).includes(currentUserId ?? "");
  const myTasks = householdTasks.filter(isMine);

  const completedTasks = householdTasks.filter(
    (task) => task.status === "completed",
  );

  const filteredTasks = sortTasksByPriority(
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
  );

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
  if (!activeHousehold) {
    return <HouseholdEmptyState />;
  }
  return (
    <main className="px-6 pb-24 lg:pb-6">
      <h1 className="text-2xl font-bold text-slate-900 pb-2 lg:pb-4">
        Moje zadania
      </h1>

      <TaskFilters
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
      />

      <TaskStats
        total={householdTasks.length}
        myTasks={myTasks.length}
        completed={completedTasks.length}
      />
      {actionError && <p role="alert" className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{actionError}</p>}
      <section className="mt-6 space-y-3">
        {filteredTasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            onToggle={(taskId) => { void handleToggleTask(taskId); }}
            isPending={pendingTaskIds.includes(task.id)}
            onEdit={handleEditTask}
            onDelete={setTaskToDelete}
          />
        ))}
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
