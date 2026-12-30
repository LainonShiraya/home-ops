import { CalendarDays, CircleCheck, Circle, Repeat, RotateCcw, SkipForward } from "lucide-react";
import type { Task } from "../../types/task";
import { getTaskPoints, splitTaskPoints } from "../../utils/taskUtils";
import { DEFAULT_HOUSEHOLD_TIME_ZONE, formatTaskDeadline, isTaskOverdue } from "../../utils/taskDeadline";
import { useHouseholds } from "../../context/HouseholdContext/useHouseholds";
import { describeTaskRecurrence } from "../../utils/taskRecurrence";

type TaskCardProps = {
  task: Task;
  onToggle: (taskId: string) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onSkip: (taskId: string) => void;
  onRestoreSkipped: (taskId: string) => void;
  onStopRecurrence: (taskId: string) => void;
  isPending?: boolean;
  now: Date;
  timeZone?: string;
};

function TaskCard({ task, onToggle, onEdit, onDelete, onSkip, onRestoreSkipped, onStopRecurrence, isPending = false, now, timeZone = DEFAULT_HOUSEHOLD_TIME_ZONE }: TaskCardProps) {
  const isCompleted = task.status === "completed";
  const isSkipped = Boolean(task.skippedAt);
  const formattedDueDate = formatTaskDeadline(task, now, timeZone);
  const overdue = isTaskOverdue(task, now, timeZone);
  const { members, currentUserId } = useHouseholds();
  const assigneeIds = task.assigneeIds?.length ? task.assigneeIds : [task.assigneeId];
  const assignees = assigneeIds.map((id) => task.assignees?.find((person) => person.id === id) ?? members.find((member) => member.id === id)).filter(Boolean);
  const expectedShares = splitTaskPoints(getTaskPoints(task.priority), assigneeIds);
  const canComplete = assigneeIds.includes(currentUserId ?? "");

  return (
    <article
      className="
        flex items-start gap-3
        rounded-2xl
        border border-slate-200
        bg-white
        p-4
        shadow-sm
      "
    >
      {isSkipped && <div role="status" className="mt-0.5 flex shrink-0 flex-col items-center gap-1 text-slate-400" aria-label={`Pominięte: ${task.title}`}><SkipForward size={22} aria-hidden="true" /><span className="max-w-14 text-center text-[9px] leading-3 text-slate-500">Pominięte</span></div>}
      <button
        type="button"
        hidden={isSkipped}
        disabled={!canComplete || isPending || isSkipped}
        onClick={() => onToggle(task.id)}
        aria-label={
          isSkipped
            ? `Pominięto zadanie "${task.title}"`
            : isCompleted
            ? `Otwórz ponownie zadanie "${task.title}"`
            : `Oznacz "${task.title}" jako wykonane`
        }
        title={
          canComplete
            ? isCompleted
              ? "Otwórz ponownie zadanie"
              : "Oznacz jako wykonane"
            : "Zadanie może ukończyć przypisana osoba"
        }
        className={`
    ${isSkipped ? "!hidden" : ""}
    mt-0.5 flex shrink-0 flex-col items-center gap-1 transition
    ${
      canComplete
        ? "cursor-pointer text-slate-400 hover:text-blue-600"
        : "cursor-not-allowed text-slate-300 opacity-60"
    }
  `}
      >
          {isSkipped ? (
            <><SkipForward className="text-slate-400" size={22} /><span className="max-w-14 text-center text-[9px] leading-3 text-slate-500">Pominięte</span></>
          ) : isCompleted ? (
          <><CircleCheck className="text-blue-600" size={22} /><span className="max-w-14 text-center text-[9px] leading-3 text-blue-700">Otwórz ponownie</span></>
        ) : (
          <Circle size={22} />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <h2
          className={`
            text-sm font-semibold
            ${isCompleted || isSkipped ? "text-slate-400 line-through" : "text-slate-900"}
          `}
        >
          {task.title}
        </h2>

        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{task.category}</span>

          <span>•</span>

          <span className="flex items-center gap-1">
            <CalendarDays size={13} />
            <span className={overdue ? "font-semibold text-red-600" : task.dueDate ? "text-slate-500" : "text-slate-400"}>{formattedDueDate}</span>
          </span>
        </div>
        {task.description && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-500">{task.description}</p>}
        {task.recurrence && <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-slate-500">
          <Repeat size={13} aria-hidden="true" />
          <span>{task.recurrence.active ? describeTaskRecurrence(task.recurrence.frequency.toLowerCase() as Exclude<Task["repetition"], "none">, task.recurrence.interval, task.recurrence.mode, task.recurrence.weekdays, task.dueTime) : "Cykl zakończony"}</span>
        </div>}
      </div>

      <div className="ml-1 flex min-w-0 shrink-0 flex-col items-end gap-1 sm:ml-4">
        <span
          className={`
          shrink-0 rounded-full px-2.5 py-1 text-xs font-medium px-4 py-1 
          flex-1 min-w-[60px]
          ${
            task.priority === "high"
              ? "bg-red-50 text-red-600"
              : task.priority === "medium"
                ? "bg-amber-50 text-amber-600"
                : "bg-slate-100 text-slate-500"
          }
        `}
        >
          {task.priority === "high"
            ? "Wysoki"
            : task.priority === "medium"
              ? "Średni"
              : "Niski"}
        </span>
        <div className="flex max-w-36 flex-wrap justify-end gap-1" aria-label="Przypisane osoby">
          {assignees.map((assignee, index) => <span key={assignee?.id ?? index} title={assignee?.name ?? "Przypisana osoba"} className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800">{assignee?.name?.slice(0, 1).toUpperCase() ?? "?"}</span>)}
        </div>
        {!isCompleted && !isSkipped && <p className="text-right text-[11px] text-slate-500">Pula {getTaskPoints(task.priority)} pkt · {expectedShares.map((share) => `${assignees.find((person) => person?.id === share.userId)?.name ?? "Osoba"} ${share.pointsAwarded}`).join(" / ")}</p>}
        {isSkipped && <button type="button" disabled={isPending} onClick={() => onRestoreSkipped(task.id)} title="Przywraca tylko to wystąpienie; pozostałe zadania serii pozostają bez zmian." aria-label={`Cofnij pominięcie zadania ${task.title}`} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-full border border-blue-200 px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"><RotateCcw size={14} aria-hidden="true" />Cofnij pominięcie</button>}
        {task.completion && <p className="max-w-36 text-right text-[11px] text-slate-500">Wykonał(a): {task.completion.completedByName ?? members.find((member) => member.id === task.completion?.completedBy)?.name ?? "członek domu"}{task.completion.awards.length > 0 && <span className="block">{task.completion.awards.map((award) => `${award.name ?? members.find((member) => member.id === award.userId)?.name ?? "Osoba"} +${award.pointsAwarded}`).join(", ")}</span>}</p>}
        {!isCompleted && !isSkipped && <div className="flex flex-col gap-1 min-[500px]:flex-row">
          <button
            className="text-sm text-slate-500 rounded-full bg-blue-600 text-white
    shadow-lg transition
    hover:bg-blue-700
    active:scale-95 px-4 py-1
    flex-1 min-w-[60px]"
            type="button"
            onClick={() => onEdit(task)}
          >
            Edytuj
          </button>
          <button
            className="text-sm text-slate-500 rounded-full bg-red-600 text-white
    shadow-lg transition
    hover:bg-red-700
    active:scale-95 px-4 py-1
    flex-1 min-w-[60px]"
            type="button"
            onClick={() => onDelete(task)}
          >
            Usuń
          </button>
          {task.recurrence?.active && <>
            <button type="button" title="Pominięcie dotyczy tylko tego wystąpienia. Seria będzie kontynuowana." aria-label={`Pomiń tylko to wystąpienie zadania ${task.title}`} onClick={() => onSkip(task.id)} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50">Pomiń</button>
            <button type="button" onClick={() => onStopRecurrence(task.id)} className="rounded-full border border-amber-200 px-3 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50">Zakończ cykl</button>
          </>}
        </div>}
      </div>
    </article>
  );
}

export default TaskCard;
