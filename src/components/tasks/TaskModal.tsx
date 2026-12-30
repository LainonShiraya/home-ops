import { useEffect, type MouseEvent } from "react";
import { X } from "lucide-react";

import TaskForm from "./TaskForm";
import type { TaskInput, Task } from "../../types/task";

type TaskModalProps = {
  isOpen: boolean;
  onSubmit: (input: TaskInput) => Promise<void>;
  onClose: () => void;
  initialValues?: Task;
};

function TaskModal({
  isOpen,
  onSubmit,
  onClose,
  initialValues,
}: TaskModalProps) {
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleOverlayClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
      onMouseDown={handleOverlayClick}
      className="
  fixed inset-0 z-50
  flex items-center justify-center
  bg-slate-900/40
  p-3 sm:p-4
  backdrop-blur-sm
"
    >
      <div
        className="
          flex w-full max-h-[calc(100dvh-2rem)] min-h-0 flex-col overflow-hidden
          rounded-3xl
          bg-white
          shadow-2xl
          md:w-[90vw]
          lg:w-[60vw] lg:max-w-[1100px]
        "
      >
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4">
          <h2
            id="task-modal-title"
            className="text-xl font-semibold text-slate-900"
          >
            {initialValues ? "Edytuj zadanie" : "Nowe zadanie"}
          </h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="Zamknij"
            className="
              flex size-9 items-center justify-center
              rounded-full
              text-slate-400
              transition
              hover:bg-slate-100
              hover:text-slate-700
            "
          >
            <X size={20} />
          </button>
        </div>

        <TaskForm onSubmit={onSubmit} onCancel={onClose} initialValues={initialValues} />
      </div>
    </div>
  );
}

export default TaskModal;
