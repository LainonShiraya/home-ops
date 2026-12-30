import PushNotificationSettings from '../components/household/PushNotificationSettings';
import PwaInstallSettings from '../components/household/PwaInstallSettings';

export default function SettingsPage() {
  return <main className="min-w-0 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-6">
    <h1 className="pb-4 text-2xl font-bold text-slate-900">Ustawienia</h1>
    <div className="mx-auto grid min-w-0 w-full max-w-2xl gap-4">
      <PwaInstallSettings />
      <PushNotificationSettings />
    </div>
  </main>;
}
