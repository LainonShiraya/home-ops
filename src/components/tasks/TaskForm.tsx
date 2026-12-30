import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";

import type {
  TaskInput,
  Task,
  TaskPriority,
  TaskRepetition,
  TaskRecurrenceMode,
} from "../../types/task";
import { useHouseholds } from "../../context/HouseholdContext/useHouseholds";
import { getApiErrorMessage } from "../../api/apiClient";
import { getTaskPoints, splitTaskPoints } from "../../utils/taskUtils";
import { DEFAULT_HOUSEHOLD_TIME_ZONE, localDateAt } from "../../utils/taskDeadline";
import { formatRecurrencePreview, getNextTaskRecurrencePreview } from "../../utils/taskRecurrence";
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
  const { members, currentUserId, activeHousehold } = useHouseholds();

  const [priority, setPriority] = useState<TaskPriority>(
    initialValues?.priority ?? "medium",
  );
  const [selectedAssignees, setSelectedAssignees] = useState<string[]>(initialValues?.assigneeIds ?? (initialValues?.assigneeId ? [initialValues.assigneeId] : currentUserId ? [currentUserId] : []));
  const [selectedDate, setSelectedDate] = useState(initialValues?.dueDate ?? "");
  const [selectedTime, setSelectedTime] = useState(initialValues?.dueTime?.slice(0, 5) ?? "");
  const [selectedRepetition, setSelectedRepetition] = useState<TaskRepetition>(initialValues?.repetition ?? "none");
  const [recurrenceInterval, setRecurrenceInterval] = useState(initialValues?.recurrence?.interval ?? 1);
  const [recurrenceMode, setRecurrenceMode] = useState<TaskRecurrenceMode>(initialValues?.recurrence?.mode ?? "FIXED_SCHEDULE");
  const [recurrenceWeekdays, setRecurrenceWeekdays] = useState<number[]>(initialValues?.recurrence?.weekdays ?? []);
  const [recurrenceScope, setRecurrenceScope] = useState<"THIS" | "THIS_AND_FUTURE">("THIS");
  const [checklistItems, setChecklistItems] = useState<string[]>(initialValues?.checklistItems?.map((item) => item.content) ?? []);
  const [newChecklistItem, setNewChecklistItem] = useState("");

  const [formState, formAction] = useActionState(
    async (
      _previousState: TaskFormState,
      formData: FormData,
    ): Promise<TaskFormState> => {
      const title = String(formData.get("title") ?? "").trim();
      const errors: TaskFormState["errors"] = {};

      if (!title) {
        errors.title = "Nazwa zadania jest wymagana";
      }

      if (selectedAssignees.length === 0) {
        errors.request = "Wybierz co najmniej jedną osobę";
      }

      if (Object.keys(errors).length > 0) {
        return { errors };
      }

      const taskInput: TaskInput = {
        title,
        description: String(formData.get("description") ?? "").trim() || null,
        category: String(formData.get("category") ?? "Dom"),
        priority,
        dueDate: selectedDate || null,
        dueTime: selectedDate && selectedTime ? selectedTime : null,
        assigneeIds: selectedAssignees,
        repetition: selectedRepetition,
        recurrenceInterval,
        recurrenceMode,
        recurrenceWeekdays: selectedRepetition === "weekly" && recurrenceMode === "FIXED_SCHEDULE" ? recurrenceWeekdays : [],
        recurrenceScope: initialValues?.recurrence ? recurrenceScope : undefined,
        checklistItems: checklistItems.map((item) => item.trim()).filter(Boolean),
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

  const timeZone = activeHousehold?.timeZone ?? DEFAULT_HOUSEHOLD_TIME_ZONE;
  const todayString = localDateAt(new Date(), timeZone);
  const minDate = initialValues?.dueDate && initialValues.dueDate < todayString ? initialValues.dueDate : todayString;

  return (
    <form action={formAction} className="flex min-h-0 flex-1 flex-col">
      {formState.errors.request && <p role="alert" className="shrink-0 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{formState.errors.request}</p>}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 overflow-y-auto p-4 sm:p-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-5">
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

      <div>
        <label htmlFor="description" className="mb-2 block text-sm font-medium text-slate-700">Notatka (opcjonalnie)</label>
        <textarea id="description" name="description" rows={3} maxLength={10000} defaultValue={initialValues?.description ?? ""} placeholder="Dodatkowe instrukcje lub szczegóły" className="w-full resize-y rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-slate-700">Checklista (opcjonalnie)</legend>
        {checklistItems.length > 0 && <ol className="space-y-2">
          {checklistItems.map((item, index) => <li key={index} className="flex items-center gap-2">
            <input aria-label={`Pozycja checklisty ${index + 1}`} maxLength={300} value={item} onChange={(event) => setChecklistItems((rows) => rows.map((row, rowIndex) => rowIndex === index ? event.target.value : row))} className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
            <button type="button" aria-label={`Usuń pozycję ${index + 1}`} onClick={() => setChecklistItems((rows) => rows.filter((_, rowIndex) => rowIndex !== index))} className="min-h-11 min-w-11 rounded-xl border border-slate-200 text-lg text-slate-600 hover:bg-slate-50">×</button>
          </li>)}
        </ol>}
        {checklistItems.length < 50 && <div className="flex gap-2">
          <input aria-label="Nowa pozycja checklisty" maxLength={300} value={newChecklistItem} onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            if (!pasted.includes("\n")) return;
            event.preventDefault();
            const lines = pasted.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
            setChecklistItems((items) => [...items, ...lines].slice(0, 50));
            setNewChecklistItem("");
          }} onChange={(event) => {
            const value = event.target.value;
            if (!value.includes("\n")) { setNewChecklistItem(value); return; }
            const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
            setChecklistItems((items) => [...items, ...lines].slice(0, 50));
            setNewChecklistItem("");
          }} onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              const value = newChecklistItem.trim();
              if (value && checklistItems.length < 50) setChecklistItems((items) => [...items, value]);
              setNewChecklistItem("");
            }
          }} placeholder="Dodaj pozycję i naciśnij Enter" className="min-h-11 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
          <button type="button" onClick={() => { const value = newChecklistItem.trim(); if (value && checklistItems.length < 50) setChecklistItems((items) => [...items, value]); setNewChecklistItem(""); }} className="min-h-11 rounded-xl bg-slate-100 px-4 text-sm font-medium text-slate-700 hover:bg-slate-200">Dodaj</button>
        </div>}
        <p className="text-xs text-slate-500">Maksymalnie 50 pozycji, do 300 znaków każda. Wklej kilka linii, aby dodać je osobno.</p>
      </fieldset>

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
      </div>

      {/* Assignee */}

      <div className="min-w-0 space-y-5">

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
          type="date"
          min={minDate}
          value={selectedDate}
          onChange={(event) => {
            setSelectedDate(event.target.value);
            if (!event.target.value) setSelectedTime("");
          }}
          className="
            w-full rounded-xl border border-slate-200
            bg-white px-4 py-3 text-sm
            outline-none
            focus:border-blue-500
            focus:ring-2 focus:ring-blue-100
          "
        />

        <div className="mt-2 flex flex-wrap gap-2">
          {selectedDate && <button type="button" onClick={() => { setSelectedDate(""); setSelectedTime(""); }} className="min-h-9 rounded-full border border-slate-200 px-3 text-xs font-medium text-slate-600">Wyczyść termin</button>}
        </div>
        {selectedDate && <div className="mt-3">
          <label htmlFor="dueTime" className="mb-2 block text-sm font-medium text-slate-700">Godzina (opcjonalnie)</label>
          <div className="flex items-center gap-2">
            <input id="dueTime" type="time" step={60} lang="pl-PL" value={selectedTime} onChange={(event) => setSelectedTime(event.target.value)} className="min-h-11 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
            {selectedTime && <button type="button" onClick={() => setSelectedTime("")} className="min-h-11 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600">Wyczyść godzinę</button>}
          </div>
        </div>}
      </div>

      {/* Repetition */}

      <div>
        <label htmlFor="repetition" className="mb-2 block text-sm font-medium text-slate-700">Powtarzanie</label>
        <select id="repetition" value={selectedRepetition} onChange={(event) => setSelectedRepetition(event.target.value as TaskRepetition)} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100">
          <option value="none">Nie powtarza się</option>
          <option value="daily">Codziennie / co X dni</option>
          <option value="weekly">Co tydzień / wybrane dni</option>
          <option value="monthly">Co miesiąc / co X miesięcy</option>
        </select>
        {selectedRepetition !== "none" && <div className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-600">
              {selectedRepetition === "daily" ? "Powtarzaj co (dni)" : selectedRepetition === "weekly" ? "Powtarzaj co (tygodnie)" : "Powtarzaj co (miesiące)"}
              <input type="number" min={1} max={365} value={recurrenceInterval} onChange={(event) => setRecurrenceInterval(Math.max(1, Math.min(365, Number(event.target.value) || 1)))} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Następne wystąpienie
              <select value={recurrenceMode} onChange={(event) => { const mode = event.target.value as TaskRecurrenceMode; setRecurrenceMode(mode); if (mode === "AFTER_COMPLETION") setRecurrenceWeekdays([]); }} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100">
                <option value="FIXED_SCHEDULE">Według stałego harmonogramu</option>
                <option value="AFTER_COMPLETION">Po ukończeniu</option>
              </select>
            </label>
          </div>
          {selectedRepetition === "weekly" && recurrenceMode === "FIXED_SCHEDULE" && <fieldset>
            <legend className="mb-2 text-xs font-medium text-slate-600">Dni tygodnia (opcjonalnie)</legend>
            <div className="flex flex-wrap gap-2">
              {["Nd", "Pn", "Wt", "Śr", "Cz", "Pt", "Sb"].map((day, index) => <label key={day} className={`flex min-h-9 cursor-pointer items-center gap-1 rounded-full border px-3 text-xs ${recurrenceWeekdays.includes(index) ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600"}`}>
                <input type="checkbox" checked={recurrenceWeekdays.includes(index)} onChange={() => setRecurrenceWeekdays((days) => days.includes(index) ? days.filter((value) => value !== index) : [...days, index].sort())} className="sr-only" />{day}
              </label>)}
            </div>
          </fieldset>}
          <p className="text-xs leading-5 text-slate-600">{recurrenceMode === "FIXED_SCHEDULE" ? "Stały harmonogram nie przesuwa się po wcześniejszym ani późniejszym ukończeniu. Pominięte zaległe wystąpienia nie są odtwarzane." : "Kolejne wystąpienie powstaje atomowo po ukończeniu tego zadania; godzina terminu pozostaje taka sama."}</p>
          {recurrenceMode === "FIXED_SCHEDULE" && (() => {
            const anchorDate = selectedDate || todayString;
            const preview = getNextTaskRecurrencePreview({ anchorDate, frequency: selectedRepetition, interval: recurrenceInterval, mode: recurrenceMode, weekdays: recurrenceWeekdays, anchorDay: initialValues?.recurrence?.anchorDay });
            return <p className="text-xs font-medium text-slate-700">Przewidywany następny termin: {formatRecurrencePreview(preview)}</p>;
          })()}
          {recurrenceMode === "AFTER_COMPLETION" && <p className="text-xs font-medium text-slate-700">Termin następnego wystąpienia zostanie ustalony po ukończeniu zadania.</p>}
          {initialValues?.recurrence && <label className="block text-xs font-medium text-slate-600">
            Zakres edycji cyklu
            <select value={recurrenceScope} onChange={(event) => setRecurrenceScope(event.target.value as "THIS" | "THIS_AND_FUTURE")} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100">
              <option value="THIS">Tylko to wystąpienie</option>
              <option value="THIS_AND_FUTURE">To i przyszłe wystąpienia</option>
            </select>
          </label>}
        </div>}
      </div>
      </div>
      </div>

      {/* Actions */}

      <div className="flex shrink-0 gap-3 border-t border-slate-100 bg-white p-3 sm:px-6 sm:py-4">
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
