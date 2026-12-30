import { RefreshCw, WifiOff, X } from 'lucide-react';
import { usePwa } from '../../context/PwaContext';

export default function PwaNotices() {
  const { isOnline, offlineReady, needRefresh, refreshNow, dismissOfflineReady, dismissUpdate } = usePwa();
  const showNotice = !isOnline || offlineReady || needRefresh;
  if (!showNotice) return null;

  return <div className="pointer-events-none fixed inset-x-0 top-[env(safe-area-inset-top)] z-[100] mx-auto flex max-w-xl flex-col gap-2 px-3 pt-3" aria-live="polite">
    {!isOnline && <div role="status" className="pointer-events-auto flex min-w-0 items-start gap-3 rounded-2xl border border-amber-200 bg-white p-3 text-sm text-slate-800 shadow-lg">
      <WifiOff size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden="true" />
      <p className="min-w-0 flex-1">Brak połączenia z internetem. Aplikacja nie zapisuje zmian offline.</p>
    </div>}
    {offlineReady && <div role="status" className="pointer-events-auto flex min-w-0 items-start gap-3 rounded-2xl border border-emerald-200 bg-white p-3 text-sm text-slate-800 shadow-lg">
      <p className="min-w-0 flex-1">Podstawowe pliki HomeOps są gotowe do uruchomienia bez sieci. Dane i logowanie nadal wymagają połączenia.</p>
      <button type="button" onClick={dismissOfflineReady} aria-label="Zamknij komunikat" className="shrink-0 rounded-lg p-1 text-slate-500 hover:bg-slate-100"><X size={17} /></button>
    </div>}
    {needRefresh && <div role="status" className="pointer-events-auto flex min-w-0 flex-wrap items-center gap-2 rounded-2xl border border-indigo-200 bg-white p-3 text-sm text-slate-800 shadow-lg">
      <RefreshCw size={18} className="shrink-0 text-indigo-600" aria-hidden="true" />
      <p className="min-w-0 flex-1">Dostępna jest nowa wersja. Zapisz formularze przed odświeżeniem.</p>
      <button type="button" onClick={dismissUpdate} className="min-h-9 rounded-lg px-2 text-xs font-medium text-slate-600 hover:bg-slate-100">Później</button>
      <button type="button" onClick={() => void refreshNow()} className="min-h-9 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-700">Odśwież</button>
    </div>}
  </div>;
}
