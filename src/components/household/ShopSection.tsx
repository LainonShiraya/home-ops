import { useState } from 'react';
import { EllipsisVertical, Gift } from 'lucide-react';
import { useHouseholds } from '../../context/HouseholdContext/useHouseholds';
import { useRewards } from '../../hooks/useRewards';
import { useRewardRedemptions } from '../../hooks/useRewardRedemptions';
import type { Reward } from '../../types/reward';
import RewardActionModal from './RewardActionModal';
import RewardModal from './RewardModal';
import RewardRedeemModal from './RewardRedeemModal';
import RewardRedemptionHistory from './RewardRedemptionHistory';

export default function ShopSection() {
  const { activeHousehold, members, currentUserPoints, currentUserRole } = useHouseholds();
  const { rewards, createReward, updateReward, deleteReward } = useRewards();
  const { addRedemption, householdRedemptions, settleRedemption } = useRewardRedemptions();
  const [rewardToEdit, setRewardToEdit] = useState<Reward | null>(null);
  const [rewardToDelete, setRewardToDelete] = useState<Reward | null>(null);
  const [rewardToRedeem, setRewardToRedeem] = useState<Reward | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  if (!activeHousehold) return null;
  const manager = currentUserRole === 'owner' || currentUserRole === 'admin';
  const report = async (action: () => Promise<unknown>) => { setError(''); setSaving(true); try { await action(); } catch (reason) { setError(reason instanceof Error ? reason.message : 'Operacja nie powiodła się.'); } finally { setSaving(false); } };
  return <section className="rounded-2xl border border-slate-200 bg-white p-4">
    <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Gift size={20}/><h2 className="font-semibold text-slate-900">Sklepik</h2><span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-600">{currentUserPoints?.points ?? 0} pkt</span></div>{manager && <button type="button" onClick={() => setRewardToEdit({} as Reward)} className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white">+ Dodaj nagrodę</button>}</div>
    {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    <div className="mt-4 grid gap-3 sm:grid-cols-2">{rewards.map((reward) => { const creator = members.find((member) => member.id === reward.createdBy); return <article key={reward.id} className="rounded-2xl border border-slate-200 p-4"><div className="flex items-start justify-between"><span className="flex size-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600"><Gift size={20}/></span>{manager && <div className="relative"><button type="button" aria-label="Opcje nagrody" onClick={() => setRewardToEdit(reward)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><EllipsisVertical size={18}/></button><button type="button" onClick={() => setRewardToDelete(reward)} className="ml-1 rounded-lg px-2 py-1 text-sm text-red-600">Usuń</button></div>}</div><h3 className="mt-3 font-semibold">{reward.title}</h3>{reward.description && <p className="mt-1 text-sm text-slate-500">{reward.description}</p>}<p className="mt-3 text-xs text-slate-400">Dodane przez {creator?.name ?? 'domownika'}</p><div className="mt-4 flex items-center justify-between"><span className="font-semibold text-indigo-600">{reward.cost} pkt</span><button type="button" disabled={saving || (currentUserPoints?.points ?? 0) < reward.cost} onClick={() => setRewardToRedeem(reward)} className="rounded-xl bg-indigo-600 px-3 py-2 text-sm font-medium text-white disabled:opacity-50">Zrealizuj</button></div></article>; })}</div>
    <RewardRedemptionHistory redemptions={householdRedemptions} rewards={rewards} members={members} onSettle={(id, action) => void report(() => settleRedemption(id, action))} canManage={manager} />
    <RewardModal isOpen={Boolean(rewardToEdit)} initialValues={rewardToEdit?.id ? rewardToEdit : undefined} onClose={() => setRewardToEdit(null)} onSubmit={(input) => { void report(async () => { if (rewardToEdit?.id) await updateReward(rewardToEdit.id, input); else await createReward(input); setRewardToEdit(null); }); }}/>
    <RewardActionModal isOpen={Boolean(rewardToDelete)} rewardTitle={rewardToDelete?.title} onClose={() => setRewardToDelete(null)} onConfirm={() => { if (rewardToDelete) void report(async () => { await deleteReward(rewardToDelete.id); setRewardToDelete(null); }); }}/>
    <RewardRedeemModal isOpen={Boolean(rewardToRedeem)} reward={rewardToRedeem} currentPoints={currentUserPoints?.points ?? 0} onClose={() => setRewardToRedeem(null)} onConfirm={() => { if (rewardToRedeem) void report(async () => { await addRedemption(rewardToRedeem.id); setRewardToRedeem(null); }); }}/>
  </section>;
}
