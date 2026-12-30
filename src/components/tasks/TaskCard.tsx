import { CalendarDays, CircleCheck, Circle, Repeat, RotateCcw, SkipForward, ClipboardList, FileText, Plus, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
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
  onChecklistCompletion: (taskId: string, itemId: string, completed: boolean) => Promise<void>;
  onAddChecklistItem: (taskId: string, content: string) => Promise<void>;
  onUpdateChecklistItem: (taskId: string, itemId: string, content: string) => Promise<void>;
  onDeleteChecklistItem: (taskId: string, itemId: string) => Promise<void>;
};

function TaskCard({ task, onToggle, onEdit, onDelete, onSkip, onRestoreSkipped, onStopRecurrence, onChecklistCompletion, onAddChecklistItem, onUpdateChecklistItem, onDeleteChecklistItem, isPending = false, now, timeZone = DEFAULT_HOUSEHOLD_TIME_ZONE }: TaskCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [newItem, setNewItem] = useState("");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [checklistError, setChecklistError] = useState("");
  const isCompleted = task.status === "completed";
  const isSkipped = Boolean(task.skippedAt);
  const formattedDueDate = formatTaskDeadline(task, now, timeZone);
  const overdue = isTaskOverdue(task, now, timeZone);
  const { members, currentUserId } = useHouseholds();
  const assigneeIds = task.assigneeIds?.length ? task.assigneeIds : [task.assigneeId];
  const assignees = assigneeIds.map((id) => task.assignees?.find((person) => person.id === id) ?? members.find((member) => member.id === id)).filter(Boolean);
  const expectedShares = splitTaskPoints(getTaskPoints(task.priority), assigneeIds);
  const canComplete = assigneeIds.includes(currentUserId ?? "");
  const checklist = task.checklistItems ?? [];
  const completedChecklistCount = checklist.filter((item) => item.completed).length;
  const memberRole = useHouseholds().members.find((member) => member.id === currentUserId)?.role;
  const canEditChecklist = task.createdBy === currentUserId || memberRole === "owner" || memberRole === "admin";
  const canChangeChecklist = !isCompleted && !isSkipped;
  const runChecklistAction = async (action: () => Promise<void>) => {
    setChecklistError("");
    try { await action(); } catch { setChecklistError("Nie udało się zapisać checklisty. Spróbuj ponownie."); }
  };

  return (
    <article
      className="
        grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-3
        rounded-2xl
        border border-slate-200
        bg-white
        p-4
        shadow-sm
      "
    >
      <div className="col-start-1 row-start-1 mt-0.5 flex shrink-0 flex-col items-center gap-1">
      {isSkipped && <div role="status" className="flex flex-col items-center gap-1 text-slate-400" aria-label={`Pominięte: ${task.title}`}><SkipForward size={22} aria-hidden="true" /><span className="max-w-14 text-center text-[9px] leading-3 text-slate-500">Pominięte</span></div>}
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
    flex shrink-0 flex-col items-center gap-1 transition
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
      </div>

      <div className="col-start-2 row-start-1 min-w-0">
        <h2
          className={`
            break-words text-sm font-semibold [overflow-wrap:anywhere]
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
        {(task.description || checklist.length > 0) && <div className="mt-2 flex flex-wrap items-center gap-2">
          {task.description && <span className="inline-flex items-center gap-1 text-xs text-slate-500"><FileText size={14} aria-hidden="true" />Notatka</span>}
          {checklist.length > 0 && <button type="button" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)} className="inline-flex min-h-9 items-center gap-1 rounded-full bg-slate-50 px-3 text-xs font-medium text-slate-600 hover:bg-slate-100"><ClipboardList size={14} aria-hidden="true" />Lista {completedChecklistCount}/{checklist.length}<span className="sr-only">{detailsOpen ? ", zwiń szczegóły" : ", rozwiń szczegóły"}</span></button>}
          {task.description && !checklist.length && <button type="button" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)} className="min-h-9 rounded-full px-2 text-xs text-blue-700 hover:bg-blue-50">Pokaż notatkę</button>}
        </div>}
        {detailsOpen && (task.description || checklist.length > 0) && <section className="mt-3 space-y-3 rounded-xl bg-slate-50 p-3" aria-label={`Szczegóły zadania ${task.title}`}>
          {task.description && <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{task.description}</p>}
          {checklist.length > 0 && <>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200" aria-label={`Postęp checklisty: ${completedChecklistCount} z ${checklist.length}`}><div className="h-full rounded-full bg-blue-500 transition-all" style={{ width: `${completedChecklistCount / checklist.length * 100}%` }} /></div>
            <ul className="space-y-1">
              {checklist.map((item) => <li key={item.id} className="flex min-h-11 min-w-0 flex-wrap items-center gap-2">
                <input type="checkbox" checked={item.completed} disabled={!canChangeChecklist || !canComplete || isPending} onChange={(event) => { void runChecklistAction(() => onChecklistCompletion(task.id, item.id, event.target.checked)); }} aria-label={`${item.completed ? "Cofnij wykonanie" : "Oznacz jako wykonane"}: ${item.content}`} className="h-5 w-5 shrink-0 accent-blue-600 disabled:opacity-50" />
                {editingItemId === item.id && canEditChecklist && canChangeChecklist ? <input autoFocus value={editingText} maxLength={300} onChange={(event) => setEditingText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void runChecklistAction(async () => { await onUpdateChecklistItem(task.id, item.id, editingText); setEditingItemId(null); }); } if (event.key === "Escape") setEditingItemId(null); }} onBlur={() => { if (editingText.trim() && editingText.trim() !== item.content) void runChecklistAction(async () => { await onUpdateChecklistItem(task.id, item.id, editingText); setEditingItemId(null); }); else setEditingItemId(null); }} className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-300 px-2 text-sm" /> : <span className={`min-w-0 flex-1 break-words text-sm [overflow-wrap:anywhere] ${item.completed ? "text-slate-400 line-through" : "text-slate-700"}`}>{item.content}</span>}
                {canEditChecklist && canChangeChecklist && <span className="flex shrink-0">
                  <button type="button" aria-label={`Edytuj: ${item.content}`} onClick={() => { setEditingItemId(item.id); setEditingText(item.content); }} className="flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-white"><Pencil size={15} /></button>
                  <button type="button" aria-label={`Usuń: ${item.content}`} onClick={() => { void runChecklistAction(() => onDeleteChecklistItem(task.id, item.id)); }} className="flex min-h-10 min-w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-white"><Trash2 size={15} /></button>
                </span>}
              </li>)}
            </ul>
          </>}
          {canEditChecklist && canChangeChecklist && <div className="flex gap-2">
            <input value={newItem} maxLength={300} onChange={(event) => setNewItem(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); const text = newItem.trim(); if (text) void runChecklistAction(async () => { await onAddChecklistItem(task.id, text); setNewItem(""); }); } }} placeholder="Dodaj pozycję" aria-label="Nowa pozycja checklisty" className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm" />
            <button type="button" disabled={!newItem.trim()} onClick={() => { const text = newItem.trim(); if (text) void runChecklistAction(async () => { await onAddChecklistItem(task.id, text); setNewItem(""); }); }} className="flex min-h-11 items-center gap-1 rounded-lg bg-white px-3 text-sm font-medium text-blue-700 disabled:opacity-40"><Plus size={16} />Dodaj</button>
          </div>}
          {checklistError && <p role="alert" className="text-xs text-red-700">{checklistError}</p>}
        </section>}
        {task.recurrence && <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-slate-500">
          <Repeat size={13} aria-hidden="true" />
          <span>{task.recurrence.active ? describeTaskRecurrence(task.recurrence.frequency.toLowerCase() as Exclude<Task["repetition"], "none">, task.recurrence.interval, task.recurrence.mode, task.recurrence.weekdays, task.dueTime) : "Cykl zakończony"}</span>
        </div>}
      </div>

      <div className="col-span-2 col-start-1 row-start-2 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:ml-2 sm:flex-col sm:items-end sm:justify-start">
        <span
          className={`
          shrink-0 rounded-full px-3 py-1 text-xs font-medium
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
        <div className="flex min-w-0 max-w-full flex-wrap justify-end gap-1" aria-label="Przypisane osoby">
          {assignees.map((assignee, index) => <span key={assignee?.id ?? index} title={assignee?.name ?? "Przypisana osoba"} className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800">{assignee?.name?.slice(0, 1).toUpperCase() ?? "?"}</span>)}
        </div>
        {!isCompleted && !isSkipped && <p className="min-w-0 max-w-full break-words text-left text-[11px] text-slate-500 [overflow-wrap:anywhere] sm:text-right">Pula {getTaskPoints(task.priority)} pkt · {expectedShares.map((share) => `${assignees.find((person) => person?.id === share.userId)?.name ?? "Osoba"} ${share.pointsAwarded}`).join(" / ")}</p>}
        {isSkipped && <button type="button" disabled={isPending} onClick={() => onRestoreSkipped(task.id)} title="Przywraca tylko to wystąpienie; pozostałe zadania serii pozostają bez zmian." aria-label={`Cofnij pominięcie zadania ${task.title}`} className="inline-flex min-h-9 items-center justify-center gap-1 rounded-full border border-blue-200 px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"><RotateCcw size={14} aria-hidden="true" />Cofnij pominięcie</button>}
        {task.completion && <p className="min-w-0 max-w-full break-words text-left text-[11px] text-slate-500 [overflow-wrap:anywhere] sm:text-right">Wykonał(a): {task.completion.completedByName ?? members.find((member) => member.id === task.completion?.completedBy)?.name ?? "członek domu"}{task.completion.awards.length > 0 && <span className="block">{task.completion.awards.map((award) => `${award.name ?? members.find((member) => member.id === award.userId)?.name ?? "Osoba"} +${award.pointsAwarded}`).join(", ")}</span>}</p>}
        {!isCompleted && !isSkipped && <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:justify-end">
          <button
            className="min-w-0 rounded-full bg-blue-600 px-2 py-2 text-center text-xs text-white
    shadow-lg transition
    hover:bg-blue-700
    active:scale-95 sm:px-4 sm:py-1 sm:text-sm"
            type="button"
            onClick={() => onEdit(task)}
          >
            Edytuj
          </button>
          <button
            className="min-w-0 rounded-full bg-red-600 px-2 py-2 text-center text-xs text-white
    shadow-lg transition
    hover:bg-red-700
    active:scale-95 sm:px-4 sm:py-1 sm:text-sm"
            type="button"
            onClick={() => onDelete(task)}
          >
            Usuń
          </button>
          {task.recurrence?.active && <>
            <button type="button" title="Pominięcie dotyczy tylko tego wystąpienia. Seria będzie kontynuowana." aria-label={`Pomiń tylko to wystąpienie zadania ${task.title}`} onClick={() => onSkip(task.id)} className="min-w-0 rounded-full border border-slate-200 px-2 py-2 text-center text-[11px] font-medium leading-tight text-slate-600 hover:bg-slate-50 sm:px-3 sm:py-1 sm:text-xs">Pomiń</button>
            <button type="button" onClick={() => onStopRecurrence(task.id)} className="min-w-0 rounded-full border border-amber-200 px-2 py-2 text-center text-[11px] font-medium leading-tight text-amber-700 hover:bg-amber-50 sm:px-3 sm:py-1 sm:text-xs">Zakończ cykl</button>
          </>}
        </div>}
      </div>
    </article>
  );
}

export default TaskCard;
