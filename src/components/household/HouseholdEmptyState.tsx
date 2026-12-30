import { Home, Plus } from 'lucide-react';
import { useState } from 'react';
import { useHouseholds } from '../../context/HouseholdContext/useHouseholds';
import FullPageLoader from '../layout/FullPageLoader';
import HouseholdModal from './HouseholdModal';
import PwaInstallSettings from './PwaInstallSettings';

export default function HouseholdEmptyState() {
  const { createHousehold, error, loading, refreshHouseholds } = useHouseholds();
  const [open, setOpen] = useState(false);

  if (loading) {
    return <FullPageLoader fullScreen={false} message="Ładowanie gospodarstwa..." />;
  }

  if (error) {
    return (
      <section role="alert" className="mx-6 mt-6 rounded-xl border border-red-200 bg-red-50 p-5 text-red-900">
        <h1 className="font-semibold">Nie udało się pobrać gospodarstw</h1>
        <p className="mt-2 text-sm">{error}</p>
        <button
          type="button"
          onClick={() => void refreshHouseholds()}
          className="mt-4 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white"
        >
          Spróbuj ponownie
        </button>
      </section>
    );
  }

  return (
    <>
      <div className="flex min-h-[60vh] items-center justify-center px-6">
        <div className="w-full max-w-md text-center">
          <div className="mx-auto flex size-16 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
            <Home size={30} />
          </div>
          <h1 className="mt-5 text-2xl font-bold text-slate-900">Nie masz jeszcze gospodarstwa</h1>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            Utwórz gospodarstwo lub zaakceptuj link zaproszenia od jego właściciela.
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 font-medium text-white"
          >
            <Plus size={18} />
            Utwórz gospodarstwo
          </button>
        </div>
      </div>
      <div className="mx-auto mt-4 w-full max-w-md px-4 pb-[calc(6rem+env(safe-area-inset-bottom))]"><PwaInstallSettings /></div>
      <HouseholdModal
        isOpen={open}
        onSubmit={(name) => {
          void createHousehold(name);
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
