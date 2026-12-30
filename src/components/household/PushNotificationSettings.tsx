import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import { useAuth } from '@clerk/react';
import { apiRequest } from '../../api/apiClient';
import { usePwa } from '../../context/PwaContext';

type Preferences = {
  enabled: boolean;
  taskAssigned: boolean;
  taskCompleted: boolean;
  rewardRedeemed: boolean;
  rewardApproved: boolean;
  rewardRejected: boolean;
};
type PushConfig = { configured: boolean; publicKey: string | null };
const defaults: Preferences = { enabled: false, taskAssigned: false, taskCompleted: false, rewardRedeemed: false, rewardApproved: false, rewardRejected: false };
const categories: Array<[keyof Omit<Preferences, 'enabled'>, string]> = [
  ['taskAssigned', 'Przypisanie nowego zadania'],
  ['taskCompleted', 'Ukończenie zadania przez inną osobę'],
  ['rewardRedeemed', 'Zakup Twojej nagrody'],
  ['rewardApproved', 'Zatwierdzenie zakupu nagrody'],
  ['rewardRejected', 'Odrzucenie zakupu nagrody'],
];

function ToggleSwitch({ label, checked, disabled, onChange }: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: () => void;
}) {
  return <button
    type="button"
    role="switch"
    aria-label={label}
    aria-checked={checked}
    disabled={disabled}
    onClick={onChange}
    className={`inline-flex h-7 w-12 shrink-0 items-center rounded-full p-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-not-allowed disabled:opacity-50 ${checked ? 'bg-indigo-600' : 'bg-slate-300'}`}
  >
    <span aria-hidden="true" className={`size-5 rounded-full bg-white shadow-sm transition-transform ${checked ? 'translate-x-5' : 'translate-x-0'}`} />
  </button>;
}

function decodeKey(value: string) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

function isHomeOpsPwaWorker(worker: ServiceWorker | null) {
  if (!worker) return false;
  try { return new URL(worker.scriptURL).pathname.endsWith('/sw.js'); }
  catch { return false; }
}

async function getHomeOpsRegistration() {
  const registrations = await navigator.serviceWorker.getRegistrations();
  const registration = registrations.find((candidate) =>
    isHomeOpsPwaWorker(candidate.active) || isHomeOpsPwaWorker(candidate.waiting) || isHomeOpsPwaWorker(candidate.installing),
  );
  if (!registration || !isHomeOpsPwaWorker(registration.active)) {
    throw new Error('Service worker HomeOps nie jest gotowy. Uruchom npm run preview:stack i odśwież stronę.');
  }
  return registration;
}

export default function PushNotificationSettings() {
  const { getToken } = useAuth();
  const { isIOS, isInstalled } = usePwa();
  const [preferences, setPreferences] = useState(defaults);
  const [config, setConfig] = useState<PushConfig>({ configured: false, publicKey: null });
  const [deviceActive, setDeviceActive] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState('');

  const supported = typeof window !== 'undefined' && window.isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [nextConfig, nextPreferences] = await Promise.all([
        apiRequest<PushConfig>(getToken, '/notifications/push/config'),
        apiRequest<Preferences>(getToken, '/notifications/push/preferences'),
      ]);
      setConfig(nextConfig);
      setPreferences(nextPreferences);
      if (supported) {
        setPermission(Notification.permission);
        const registrations = await navigator.serviceWorker.getRegistrations();
        const registration = registrations.find((candidate) => isHomeOpsPwaWorker(candidate.active));
        const subscription = await registration?.pushManager.getSubscription();
        if (subscription && registration) {
          const status = await apiRequest<{ active: boolean }>(getToken, '/notifications/push/subscriptions/status', {
            method: 'POST', body: JSON.stringify({ endpoint: subscription.endpoint }),
          });
          setDeviceActive(status.active);
        } else setDeviceActive(false);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Nie udało się pobrać ustawień powiadomień.');
    } finally { setBusy(false); }
  }, [getToken, supported]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const activate = async () => {
    setMessage('');
    if (!supported) { setMessage('Powiadomienia push wymagają obsługiwanej przeglądarki i bezpiecznego połączenia HTTPS.'); return; }
    if (isIOS && !isInstalled) { setMessage('Na iPhonie lub iPadzie dodaj HomeOps do ekranu początkowego i uruchom aplikację z tej ikony.'); return; }
    if (!config.configured || !config.publicKey) { setMessage('Powiadomienia push nie są skonfigurowane na serwerze.'); return; }
    setBusy(true);
    try {
      const registration = await getHomeOpsRegistration();
      let granted = Notification.permission;
      if (granted === 'default') granted = await Notification.requestPermission();
      setPermission(granted);
      if (granted !== 'granted') { setMessage(granted === 'denied' ? 'Dostęp jest zablokowany w ustawieniach przeglądarki.' : 'Nie przyznano dostępu do powiadomień.'); return; }
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(config.publicKey) as BufferSource });
      const serialized = subscription.toJSON();
      if (!serialized.endpoint || !serialized.keys?.p256dh || !serialized.keys.auth) throw new Error('Przeglądarka zwróciła nieprawidłową subskrypcję.');
      await apiRequest(getToken, '/notifications/push/subscriptions', {
        method: 'POST', body: JSON.stringify({ endpoint: serialized.endpoint, p256dh: serialized.keys.p256dh, auth: serialized.keys.auth }),
      });
      await apiRequest(getToken, '/notifications/push/preferences', { method: 'PATCH', body: JSON.stringify({ enabled: true }) });
      setPreferences((current) => ({ ...current, enabled: true }));
      setDeviceActive(true);
      setMessage('Powiadomienia dla tego urządzenia są włączone. Wybierz niżej interesujące Cię kategorie.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się włączyć powiadomień.'); }
    finally { setBusy(false); }
  };

  const deactivate = async () => {
    setBusy(true); setMessage('');
    try {
      const registration = await getHomeOpsRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await apiRequest(getToken, '/notifications/push/subscriptions', { method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }) });
        await subscription.unsubscribe();
      }
      setDeviceActive(false);
      setMessage('Subskrypcja tego urządzenia została wyłączona.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się wyłączyć urządzenia.'); }
    finally { setBusy(false); }
  };

  const showTestNotification = async () => {
    setBusy(true); setMessage('');
    try {
      if (Notification.permission !== 'granted') throw new Error('Najpierw zezwól przeglądarce na powiadomienia.');
      const registration = await getHomeOpsRegistration();
      await registration.showNotification('HomeOps', {
        body: 'Testowe powiadomienie działa na tym urządzeniu.',
        icon: '/icons/homeops-192.png',
        badge: '/icons/homeops-192.png',
        tag: 'homeops-local-test',
        data: { url: '/tasks' },
      });
      setMessage('Wyświetlono testowe powiadomienie na tym urządzeniu.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się wyświetlić testowego powiadomienia.'); }
    finally { setBusy(false); }
  };

  const updatePreference = async (patch: Partial<Preferences>) => {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    setBusy(true);
    try {
      const saved = await apiRequest<Preferences>(getToken, '/notifications/push/preferences', { method: 'PATCH', body: JSON.stringify(patch) });
      setPreferences(saved);
      setMessage('Ustawienia powiadomień zapisano.');
    } catch (error) { setPreferences(preferences); setMessage(error instanceof Error ? error.message : 'Nie udało się zapisać ustawienia.'); }
    finally { setBusy(false); }
  };

  const permissionText = permission === 'unsupported' ? 'brak obsługi lub wymagane HTTPS' : permission === 'granted' ? 'przyznane' : permission === 'denied' ? 'zablokowane w przeglądarce' : 'jeszcze nieprzyznane';

  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4" aria-labelledby="push-settings-title">
    <div className="flex min-w-0 items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600"><BellRing size={20} aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <h2 id="push-settings-title" className="font-semibold text-slate-900">Powiadomienia push</h2>
        <p className="mt-1 text-sm text-slate-600">Status uprawnień przeglądarki: {permissionText}.</p>
        {isIOS && !isInstalled && <p className="mt-2 text-sm text-amber-800">Na iOS powiadomienia są dostępne po dodaniu HomeOps do ekranu początkowego i uruchomieniu aplikacji standalone.</p>}
        {!config.configured && <p className="mt-2 text-sm text-slate-600">Serwer nie ma jeszcze konfiguracji VAPID. Pozostałe funkcje aplikacji działają normalnie.</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {!deviceActive ? <button type="button" disabled={busy || !supported} onClick={() => void activate()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"><Bell size={16} aria-hidden="true" />Włącz na tym urządzeniu</button> : <button type="button" disabled={busy} onClick={() => void deactivate()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"><BellOff size={16} aria-hidden="true" />Wyłącz to urządzenie</button>}
          {deviceActive && <button type="button" disabled={busy || permission !== 'granted'} onClick={() => void showTestNotification()} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-indigo-200 px-3 py-2 text-sm font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"><BellRing size={16} aria-hidden="true" />Pokaż testowe powiadomienie</button>}
        </div>
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <div className="flex min-h-10 items-center justify-between gap-3 text-sm font-medium text-slate-800">
            <span className="min-w-0 flex-1">Powiadomienia globalnie</span>
            <ToggleSwitch label="Powiadomienia globalnie" checked={preferences.enabled} disabled={busy} onChange={() => void updatePreference({ enabled: !preferences.enabled })} />
          </div>
          {categories.map(([field, label]) => <div key={field} className="flex min-h-9 items-center justify-between gap-3 text-sm text-slate-700">
            <span className="min-w-0 flex-1">{label}</span>
            <ToggleSwitch label={label} checked={preferences[field]} disabled={busy} onChange={() => void updatePreference({ [field]: !preferences[field] } as Partial<Preferences>)} />
          </div>)}
        </div>
        {message && <p role="status" className="mt-3 text-sm text-slate-700">{message}</p>}
      </div>
    </div>
  </section>;
}
