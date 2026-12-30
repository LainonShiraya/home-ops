import { UserButton } from '@clerk/react';
import { Settings } from 'lucide-react';
import { Link } from 'react-router';
import { useHouseholds } from '../../context/HouseholdContext/useHouseholds';
import NotificationBell from '../notifications/NotificationBell';

export default function AppHeader() {
  const { currentUserName } = useHouseholds();

  return (
    <header className="flex min-w-0 items-center justify-between gap-2 px-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[calc(1.25rem+env(safe-area-inset-top))] pb-5 sm:px-[max(1.5rem,env(safe-area-inset-left))] sm:pr-[max(1.5rem,env(safe-area-inset-right))]">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-slate-500">Dzień dobry 👋</p>
        <h1 className="mt-1 break-words text-xl font-bold text-slate-900 [overflow-wrap:anywhere]">
          {currentUserName ?? 'HomeOps'}
        </h1>
      </div>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <NotificationBell />
        <Link to="/settings" aria-label="Ustawienia" title="Ustawienia" className="flex size-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-700">
          <Settings size={19} aria-hidden="true" />
        </Link>
        <UserButton />
      </div>
    </header>
  );
}
