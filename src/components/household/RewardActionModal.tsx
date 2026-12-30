import { X } from "lucide-react";

type RewardActionModalProps = {
  isOpen: boolean;
  rewardTitle?: string;
  onConfirm: () => void;
  onClose: () => void;
};

function RewardActionModal({
  isOpen,
  rewardTitle,
  onConfirm,
  onClose,
}: RewardActionModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-slate-900/40 sm:items-center sm:justify-center"
      onMouseDown={onClose}
    >
      <div
        className="max-h-[calc(100dvh-1rem)] w-full overflow-y-auto rounded-t-3xl bg-white p-4 sm:max-h-[calc(100dvh-2rem)] sm:max-w-md sm:rounded-2xl sm:p-6"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="min-w-0 break-words text-xl font-bold text-slate-900 [overflow-wrap:anywhere]">Archiwizuj nagrodę</h2>

          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-2 text-slate-400 hover:bg-slate-100"
            aria-label="Zamknij"
          >
            <X size={20} />
          </button>
        </div>

        <p className="mt-4 text-sm leading-6 text-slate-500">
          Czy na pewno chcesz zarchiwizować nagrodę{" "}
          <span className="break-words font-semibold text-slate-700 [overflow-wrap:anywhere]">„{rewardTitle}”</span>?
          Nagroda zniknie ze sklepu. Historia realizacji pozostanie dostępna.
        </p>

        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 cursor-pointer rounded-xl border border-slate-200 px-4 py-3 font-medium text-slate-700 hover:bg-slate-50"
          >
            Anuluj
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 cursor-pointer rounded-xl bg-red-600 px-4 py-3 font-medium text-white hover:bg-red-700"
          >
            Archiwizuj
          </button>
        </div>
      </div>
    </div>
  );
}

export default RewardActionModal;
