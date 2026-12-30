import { UserButton } from '@clerk/react';
import { BellOff } from 'lucide-react';
import { useHouseholds } from '../../context/HouseholdContext/useHouseholds';
import NotificationBell from '../notifications/NotificationBell';

export default function AppHeader() {
  const { currentUserName, notificationsMuted, setNotificationsMuted } = useHouseholds();

  return (
    <header className="flex items-center justify-between px-[max(1.5rem,env(safe-area-inset-left))] pr-[max(1.5rem,env(safe-area-inset-right))] pt-[calc(1.25rem+env(safe-area-inset-top))] pb-5">
      <div>
        <p className="text-sm text-slate-500">Dzień dobry 👋</p>
        <h1 className="mt-1 text-xl font-bold text-slate-900">
          {currentUserName ?? 'HomeOps'}
        </h1>
      </div>
      <div className="flex items-center gap-2">
        <NotificationBell />
        <button
          type="button"
          onClick={() => void setNotificationsMuted(!notificationsMuted)}
          aria-label={notificationsMuted ? 'Włącz powiadomienia' : 'Wycisz powiadomienia'}
          title={notificationsMuted ? 'Włącz powiadomienia' : 'Wycisz powiadomienia'}
          className={`flex size-10 items-center justify-center rounded-full ${notificationsMuted ? 'bg-slate-200 text-slate-600' : 'bg-white text-slate-500'}`}
        >
          <BellOff size={19} />
        </button>
        <UserButton />
      </div>
    </header>
  );
}
