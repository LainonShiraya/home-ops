import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import type {
  TaskInput,
  Task,
  TaskPriority,
  TaskRepetition,
} from "../../types/task";
import { useHouseholds } from "../../context/HouseholdContext/useHouseholds";
import { getApiErrorMessage } from "../../api/apiClient";
import { getTaskPoints, splitTaskPoints } from "../../utils/taskUtils";
type TaskFormProps = {
  onSubmit: (input: TaskInput) => Promise<void>;
  onCancel: () => void;
  initialValues?: Task;
};

type TaskFormState = {
  errors: {
    title?: string;
    dueDate?: string;
    request?: string;
  };
};

const initialState: TaskFormState = {
  errors: {},
};

function SubmitButton({ isEditButton }: { isEditButton: boolean }) {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className="
        flex-1 rounded-xl
        bg-blue-600 px-4 py-3
        text-sm font-medium text-white
        transition
        hover:bg-blue-700
        disabled:cursor-not-allowed
        disabled:opacity-50
      "
    >
      {pending
        ? "Zapisywanie..."
        : isEditButton
          ? "Zapisz zmiany"
          : "Dodaj zadanie"}
    </button>
  );
}

function TaskForm({ onSubmit, onCancel, initialValues }: TaskFormProps) {
  const { members, currentUserId } = useHouseholds();

  const [priority, setPriority] = useState<TaskPriority>(
    initialValues?.priority ?? "medium",
  );
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>(initialValues?.assigneeIds ?? (initialValues?.assigneeId ? [initialValues.assigneeId] : currentUserId ? [currentUserId] : []));

  const [formState, formAction] = useActionState(
    async (
      _previousState: TaskFormState,
      formData: FormData,
    ): Promise<TaskFormState> => {
      const title = String(formData.get("title") ?? "").trim();
      const dueDate = String(formData.get("dueDate") ?? "");

      const errors: TaskFormState["errors"] = {};

      if (!title) {
        errors.title = "Nazwa zadania jest wymagana";
      }

      if (!dueDate) {
        errors.dueDate = "Termin jest wymagany";
      }
      if (selectedAssignees.length === 0) {
        errors.request = "Wybierz co najmniej jedną osobę";
      }

      if (Object.keys(errors).length > 0) {
        return { errors };
      }

      const taskInput: TaskInput = {
        title,
        category: String(formData.get("category") ?? "Dom"),
        priority,
        dueDate,
        assigneeIds: selectedAssignees,
        repetition: formData.get("repetition") as TaskRepetition,
      };

      try {
        await onSubmit(taskInput);
      } catch (error) {
        return { errors: { request: getApiErrorMessage(error) } };
      }

      return {
        errors: {},
      };
    },
    initialState,
  );

  const today = new Date();

  const todayString = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");

  const minDate = initialValues?.dueDate
    ? initialValues.dueDate < todayString
      ? initialValues.dueDate
      : todayString
    : todayString;

  return (
    <form action={formAction} className="space-y-5">
      {formState.errors.request && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{formState.errors.request}</p>}
      {/* Title */}

      <div>
        <label
          htmlFor="title"
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Nazwa zadania
        </label>

        <input
          id="title"
          name="title"
          type="text"
          defaultValue={initialValues?.title ?? ""}
          placeholder="Np. odkurzyć mieszkanie"
          className="
            w-full rounded-xl border border-slate-200
            bg-white px-4 py-3 text-sm
            outline-none transition
            focus:border-blue-500
            focus:ring-2 focus:ring-blue-100
          "
        />

        {formState.errors.title && (
          <p className="mt-1 text-sm text-red-600">{formState.errors.title}</p>
        )}
      </div>

      {/* Category */}

      <div>
        <label
          htmlFor="category"
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Kategoria
        </label>

        <select
          id="category"
          name="category"
          defaultValue={initialValues?.category ?? "Dom"}
          className="
            w-full rounded-xl border border-slate-200
            bg-white px-4 py-3 text-sm
            outline-none
            focus:border-blue-500
            focus:ring-2 focus:ring-blue-100
          "
        >
          <option value="Dom">Dom</option>
          <option value="Sprzątanie">Sprzątanie</option>
          <option value="Zakupy">Zakupy</option>
          <option value="Pranie">Pranie</option>
        </select>
      </div>

      {/* Priority */}

      <div>
        <p className="mb-2 text-sm font-medium text-slate-700">Priorytet</p>

        <input type="hidden" name="priority" value={priority} />

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ["low", "Niski"],
              ["medium", "Średni"],
              ["high", "Wysoki"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setPriority(value)}
              className={`
                rounded-xl border px-3 py-3 text-sm font-medium transition
                ${
                  priority === value
                    ? "border-blue-500 bg-blue-50 text-blue-600"
                    : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                }
              `}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Assignee */}

      <div>
        <label
          htmlFor="assigneeIds"
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Przypisz osoby
        </label>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {selectedAssignees.map((id) => {
            const member = members.find((candidate) => candidate.id === id);
            if (!member) return null;
            return <span key={id} className="inline-flex items-center gap-1 rounded-full bg-blue-50 py-1 pl-2 pr-1 text-xs text-blue-800">
              {member.name}
              <button type="button" aria-label={`Usuń ${member.name} z przypisania`} onClick={() => setSelectedAssignees((current) => current.filter((value) => value !== id))} className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-blue-100">×</button>
            </span>;
          })}
          {members.length > 1 && <button type="button" onClick={() => setSelectedAssignees(selectedAssignees.length === members.length ? [] : members.map((member) => member.id))} className="min-h-8 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-600">{selectedAssignees.length === members.length ? "Odznacz wszystkie" : "Wybierz wszystkie"}</button>}
        </div>

        <div id="assigneeIds" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {members.map((member) => {
            const checked = selectedAssignees.includes(member.id);
            return <label key={member.id} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm ${checked ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white"}`}>
              <input type="checkbox" checked={checked} onChange={() => setSelectedAssignees((current) => checked ? current.filter((id) => id !== member.id) : [...current, member.id])} className="h-4 w-4 accent-blue-600" />
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-700">{member.name.slice(0, 1).toUpperCase()}</span>
              <span>{member.name}</span>
            </label>;
          })}
        </div>
        {selectedAssignees.length > 0 && <p className="mt-2 text-xs text-slate-500">Pula {getTaskPoints(priority)} pkt · {splitTaskPoints(getTaskPoints(priority), selectedAssignees).map((share) => `${members.find((member) => member.id === share.userId)?.name ?? "Osoba"}: ${share.pointsAwarded}`).join(" · ")}</p>}
      </div>

      {/* Due date */}

      <div>
        <label
          htmlFor="dueDate"
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Termin
        </label>

        <input
          id="dueDate"
          name="dueDate"
          type="date"
          min={minDate}
          defaultValue={initialValues?.dueDate?.split("T")[0] ?? ""}
          className="
            w-full rounded-xl border border-slate-200
            bg-white px-4 py-3 text-sm
            outline-none
            focus:border-blue-500
            focus:ring-2 focus:ring-blue-100
          "
        />

        {formState.errors.dueDate && (
          <p className="mt-1 text-sm text-red-600">
            {formState.errors.dueDate}
          </p>
        )}
      </div>

      {/* Repetition */}

      <div>
        <label
          htmlFor="repetition"
          className="mb-2 block text-sm font-medium text-slate-700"
        >
          Powtarzanie
        </label>

        <select
          id="repetition"
          name="repetition"
          defaultValue={initialValues?.repetition ?? "none"}
          className="
            w-full rounded-xl border border-slate-200
            bg-white px-4 py-3 text-sm
            outline-none
            focus:border-blue-500
            focus:ring-2 focus:ring-blue-100
          "
        >
          <option value="none">Nie powtarza się</option>
          <option value="daily">Codziennie</option>
          <option value="weekly">Co tydzień</option>
          <option value="monthly">Co miesiąc</option>
        </select>
      </div>

      {/* Actions */}

      <div className="flex gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="
            flex-1 rounded-xl
            border border-slate-200
            px-4 py-3 text-sm font-medium
            text-slate-600
            transition hover:bg-slate-50
          "
        >
          Anuluj
        </button>

        <SubmitButton isEditButton={!!initialValues} />
      </div>
    </form>
  );
}

export default TaskForm;
