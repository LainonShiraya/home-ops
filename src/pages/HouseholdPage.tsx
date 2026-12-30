import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useHouseholds } from '../context/HouseholdContext/useHouseholds';
import HouseholdSwitcher from '../components/household/HouseholdSwitcher';
import HouseholdModal from '../components/household/HouseholdModal';
import HouseholdMembers from '../components/household/HouseholdMembers';
import HouseholdEmptyState from '../components/household/HouseholdEmptyState';
import ShopSection from '../components/household/ShopSection';
import PwaInstallSettings from '../components/household/PwaInstallSettings';

export default function HouseholdPage() {
  const { activeHousehold, createHousehold, createInvitation, acceptInvitation, currentUserRole } = useHouseholds();
  const [params, setParams] = useSearchParams();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const token = params.get('token');

  const accept = async () => {
    if (!token) return;
    setBusy(true); setMessage('');
    try { await acceptInvitation(token); setParams({}, { replace: true }); setMessage('Zaproszenie zostało zaakceptowane.'); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się zaakceptować zaproszenia.'); }
    finally { setBusy(false); }
  };

  if (!activeHousehold && !token) return <HouseholdEmptyState />;
  return <main className="min-w-0 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-6">
    <h1 className="pb-4 text-2xl font-bold text-slate-900">Gospodarstwo</h1>
    {token && <section className="mb-4 rounded-2xl border bg-white p-4"><h2 className="font-semibold">Zaproszenie do gospodarstwa</h2><button disabled={busy} onClick={() => void accept()} className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-white disabled:opacity-50">Dołącz do gospodarstwa</button>{message && <p className="mt-2 text-sm">{message}</p>}</section>}
    {activeHousehold && <>
      <HouseholdSwitcher />
      <button type="button" onClick={() => setIsModalOpen(true)} className="mt-4 w-full rounded-2xl border border-dashed border-slate-300 bg-white p-4 font-medium text-indigo-600">+ Utwórz gospodarstwo</button>
      <div className="mt-4"><PwaInstallSettings /></div>
      {currentUserRole === 'owner' && <section className="mt-4 rounded-2xl border bg-white p-4"><h2 className="font-semibold">Zaproś domownika</h2><form className="mt-3 flex gap-2" onSubmit={async (event) => { event.preventDefault(); setBusy(true); setMessage(''); try { const result = await createInvitation(activeHousehold.id, inviteEmail); setInviteUrl(result.inviteUrl); setMessage('Link zaproszenia utworzony. Skopiuj go i wyślij zapraszanej osobie.'); } catch (error) { setMessage(error instanceof Error ? error.message : 'Nie udało się utworzyć zaproszenia.'); } finally { setBusy(false); } }}><input type="email" required value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="email@example.com" className="min-w-0 flex-1 rounded-xl border px-3 py-2"/><button disabled={busy} className="rounded-xl bg-indigo-600 px-4 py-2 text-white disabled:opacity-50">Utwórz</button></form>{inviteUrl && <div className="mt-3 flex gap-2"><input readOnly value={inviteUrl} className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm"/><button onClick={() => void navigator.clipboard.writeText(inviteUrl)} className="rounded-xl border px-3">Kopiuj</button></div>}{message && <p className="mt-2 text-sm">{message}</p>}</section>}
      <section className="mt-6 space-y-3"><HouseholdMembers /><ShopSection /></section>
    </>}
    <HouseholdModal isOpen={isModalOpen} onSubmit={(name) => { void createHousehold(name); setIsModalOpen(false); }} onClose={() => setIsModalOpen(false)} />
  </main>;
}
