import { Download, Smartphone } from 'lucide-react';
import { usePwa } from '../../context/PwaContext';

export default function PwaInstallSettings() {
  const { canInstall, isInstalled, isIOS, install } = usePwa();

  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4" aria-labelledby="pwa-install-title">
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><Smartphone size={20} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 id="pwa-install-title" className="font-semibold text-slate-900">Ustawienia aplikacji</h2>
        {isInstalled ? <p className="mt-1 text-sm text-slate-600">HomeOps jest zainstalowany i działa w trybie samodzielnym.</p> : <>
          <p className="mt-1 text-sm text-slate-600">Dodaj HomeOps do ekranu głównego, aby uruchamiać go jak aplikację.</p>
          {canInstall && <button type="button" onClick={() => void install()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700"><Download size={16} aria-hidden="true" />Zainstaluj HomeOps</button>}
          {isIOS && <p className="mt-3 text-sm text-slate-700">W Safari stuknij <strong>Udostępnij</strong>, a następnie wybierz <strong>Dodaj do ekranu początkowego</strong>.</p>}
          {!isIOS && !canInstall && <p className="mt-3 text-sm text-slate-700">W menu przeglądarki wybierz <strong>Zainstaluj aplikację</strong> lub <strong>Dodaj do ekranu głównego</strong>.</p>}
        </>}
      </div>
    </div>
  </section>;
}
