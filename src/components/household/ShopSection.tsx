import { useState } from 'react';
import { Archive, Gift, Pencil, Plus } from 'lucide-react';
import { getApiErrorMessage } from '../../api/apiClient';
import { useHouseholds } from '../../context/HouseholdContext/useHouseholds';
import { useRewards } from '../../hooks/useRewards';
import { useRewardRedemptions } from '../../hooks/useRewardRedemptions';
import type { Reward } from '../../types/reward';
import RewardActionModal from './RewardActionModal';
import RewardModal from './RewardModal';
import RewardRedeemModal from './RewardRedeemModal';
import RewardRedemptionHistory from './RewardRedemptionHistory';

export default function ShopSection() {
  const { activeHousehold, members, currentUserPoints, currentUserRole, currentUserId } = useHouseholds();
  const { rewards, createReward, updateReward, deleteReward } = useRewards();
  const { addRedemption, householdRedemptions, settleRedemption } = useRewardRedemptions();
  const [rewardToEdit, setRewardToEdit] = useState<Reward | null>(null);
  const [rewardToArchive, setRewardToArchive] = useState<Reward | null>(null);
  const [rewardToRedeem, setRewardToRedeem] = useState<Reward | null>(null);
  const [filter, setFilter] = useState<'all' | 'mine'>('all');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!activeHousehold) return null;
  const manager = currentUserRole === 'owner' || currentUserRole === 'admin';
  const visibleRewards = filter === 'mine' ? rewards.filter((reward) => reward.createdBy === currentUserId) : rewards;
  const report = async (action: () => Promise<unknown>) => {
    setError(''); setSaving(true);
    try { await action(); }
    catch (reason) { setError(getApiErrorMessage(reason, 'Nie udało się wykonać operacji.')); }
    finally { setSaving(false); }
  };
  const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toLocaleUpperCase('pl-PL');

  return <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2"><Gift size={20} className="shrink-0" aria-hidden="true"/><h2 className="font-semibold text-slate-900">Sklepik</h2><span className="shrink-0 rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-600">{currentUserPoints?.points ?? 0} pkt</span></div>
      <button type="button" disabled={saving} onClick={() => setRewardToEdit({} as Reward)} className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"><Plus size={16}/>Dodaj nagrodę</button>
    </div>
    {error && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
    <div className="mt-4 flex gap-2" role="group" aria-label="Filtr nagród">
      <button type="button" aria-pressed={filter === 'all'} onClick={() => setFilter('all')} className={`rounded-full px-3 py-2 text-xs font-medium ${filter === 'all' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>Wszystkie</button>
      <button type="button" aria-pressed={filter === 'mine'} onClick={() => setFilter('mine')} className={`rounded-full px-3 py-2 text-xs font-medium ${filter === 'mine' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600'}`}>Moje nagrody</button>
    </div>
    {visibleRewards.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-500">{filter === 'mine' ? 'Nie wystawiono jeszcze własnych nagród.' : 'Nie ma jeszcze dostępnych nagród.'}</p> : <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {visibleRewards.map((reward) => {
        const creator = members.find((member) => member.id === reward.createdBy);
        const own = reward.createdBy === currentUserId;
        const canManage = own || manager;
        const enoughPoints = (currentUserPoints?.points ?? 0) >= reward.cost;
        return <article key={reward.id} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 p-4">
          <div className="flex items-start justify-between gap-2"><span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600"><Gift size={20}/></span>{canManage && <div className="flex gap-1"><button type="button" disabled={saving} title="Edytuj nagrodę" aria-label={`Edytuj nagrodę ${reward.title}`} onClick={() => setRewardToEdit(reward)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><Pencil size={16}/></button><button type="button" disabled={saving} title="Archiwizuj nagrodę" aria-label={`Archiwizuj nagrodę ${reward.title}`} onClick={() => setRewardToArchive(reward)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50"><Archive size={16}/></button></div>}</div>
          <h3 className="mt-3 break-words font-semibold text-slate-900 [overflow-wrap:anywhere]">{reward.title}</h3>
          {reward.description && <p className="mt-1 min-w-0 flex-1 whitespace-pre-wrap break-words text-sm text-slate-500 [overflow-wrap:anywhere]">{reward.description}</p>}
          <div className="mt-3 flex min-w-0 items-center gap-2 text-xs text-slate-500"><span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-200 font-semibold text-slate-700" aria-hidden="true">{initials(creator?.name ?? 'Domownik')}</span><span className="min-w-0 break-words [overflow-wrap:anywhere]">Autor: {creator?.name ?? 'Domownik'}</span></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3"><div><span className="font-semibold text-indigo-600">{reward.cost} pkt</span>{!own && !enoughPoints && <p className="mt-1 text-xs text-red-600">Brakuje {reward.cost - (currentUserPoints?.points ?? 0)} pkt</p>}</div>{!canManage && <button type="button" disabled={saving || !enoughPoints} onClick={() => setRewardToRedeem(reward)} className="min-h-10 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500">Kup nagrodę</button>}</div>
        </article>;
      })}
    </div>}
    <RewardRedemptionHistory redemptions={householdRedemptions} rewards={rewards} members={members} currentUserId={currentUserId ?? ''} canManage={manager} busy={saving} onSettle={(id, action) => void report(() => settleRedemption(id, action))}/>
    <RewardModal isOpen={Boolean(rewardToEdit)} initialValues={rewardToEdit?.id ? rewardToEdit : undefined} onClose={() => setRewardToEdit(null)} onSubmit={(input) => { void report(async () => { if (rewardToEdit?.id) await updateReward(rewardToEdit.id, input); else await createReward(input); setRewardToEdit(null); }); }}/>
    <RewardActionModal isOpen={Boolean(rewardToArchive)} rewardTitle={rewardToArchive?.title} onClose={() => setRewardToArchive(null)} onConfirm={() => { if (rewardToArchive) void report(async () => { await deleteReward(rewardToArchive.id); setRewardToArchive(null); }); }}/>
    <RewardRedeemModal isOpen={Boolean(rewardToRedeem)} reward={rewardToRedeem} currentPoints={currentUserPoints?.points ?? 0} onClose={() => setRewardToRedeem(null)} onConfirm={() => { if (rewardToRedeem) void report(async () => { await addRedemption(rewardToRedeem.id); setRewardToRedeem(null); }); }}/>
  </section>;
}
