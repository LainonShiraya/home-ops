import { Check, Home } from 'lucide-react';
import { useHouseholds } from '../../context/HouseholdContext/useHouseholds';

export default function HouseholdSwitcher() {
  const { households, activeHousehold, selectHousehold } = useHouseholds();
  return <section><h2 className="mb-3 text-sm font-medium text-slate-500">Twoje gospodarstwa</h2><div className="space-y-2">{households.map((household) => { const selected = household.id === activeHousehold?.id; return <button key={household.id} type="button" onClick={() => selectHousehold(household.id)} className={`flex w-full items-center gap-3 rounded-2xl border p-4 text-left ${selected ? 'border-indigo-200 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}><span className="flex size-10 items-center justify-center rounded-xl bg-slate-100"><Home size={20}/></span><span className="min-w-0 flex-1"><span className="block font-semibold text-slate-900">{household.name}</span></span>{selected && <Check size={20} className="text-indigo-600"/>}</button>; })}</div></section>;
}
