import { useState } from 'react';
import { Check, Gift, X } from 'lucide-react';
import type { HouseholdMember } from '../../types/householdMembers';
import type { Reward } from '../../types/reward';
import type { RedemptionView } from '../../hooks/useRewardRedemptions';

type Tab = 'mine' | 'authored' | 'decision';

export default function RewardRedemptionHistory({ redemptions, rewards, members, currentUserId, canManage = false, busy = false, onSettle }: {
  redemptions: RedemptionView[];
  rewards: Reward[];
  members: HouseholdMember[];
  currentUserId: string;
  canManage?: boolean;
  busy?: boolean;
  onSettle: (id: string, action: 'approve' | 'reject' | 'cancel') => void;
}) {
  const [tab, setTab] = useState<Tab>('mine');
  const mine = redemptions.filter((row) => row.redeemedBy === currentUserId);
  const authored = redemptions.filter((row) => row.rewardCreatorId === currentUserId && row.redeemedBy !== currentUserId);
  const decision = redemptions.filter((row) => row.status === 'PENDING' && row.redeemedBy !== currentUserId && (canManage || row.rewardCreatorId === currentUserId));
  const rows = tab === 'mine' ? mine : tab === 'authored' ? authored : decision;
  const tabs: Array<{ id: Tab; label: string; count: number }> = [
    { id: 'mine', label: 'Moje zakupy', count: mine.length },
    { id: 'authored', label: 'Moje nagrody', count: authored.length },
    { id: 'decision', label: 'Do decyzji', count: decision.length },
  ];
  const personName = (id: string) => members.find((member) => member.id === id)?.name ?? 'Domownik';

  return <section className="mt-6 border-t border-slate-100 pt-5">
    <h3 className="font-semibold text-slate-900">Realizacje nagród</h3>
    <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Widoki realizacji nagród">
      {tabs.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`shrink-0 rounded-full px-3 py-2 text-xs font-medium ${tab === item.id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{item.label} ({item.count})</button>)}
    </div>
    {rows.length === 0 ? <p className="mt-3 text-sm text-slate-500">Brak realizacji w tej sekcji.</p> : <div className="mt-3 space-y-2">
      {rows.map((row) => {
        const reward = rewards.find((item) => item.id === row.rewardId);
        const creatorId = row.rewardCreatorId ?? reward?.createdBy;
        const pending = row.status === 'PENDING';
        const canDecide = pending && row.redeemedBy !== currentUserId && (canManage || creatorId === currentUserId);
        const canCancel = pending && (row.redeemedBy === currentUserId || canManage);
        return <article key={row.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 p-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600"><Gift size={18}/></span>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{reward?.title ?? row.rewardTitle ?? 'Nagroda'}</p><p className="text-xs text-slate-500">Kupujący: {personName(row.redeemedBy)} · Autor: {personName(creatorId ?? '')}</p><p className="text-xs text-slate-500">{row.status} · {new Date(row.redeemedAt).toLocaleDateString('pl-PL')}</p></div>
          <p className="text-sm font-semibold text-indigo-600">-{row.cost} pkt</p>
          {pending && <div className="flex flex-wrap gap-1">
            {canDecide && <><button type="button" disabled={busy} onClick={() => onSettle(row.id, 'approve')} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-green-100 px-2 py-1 text-xs font-medium text-green-700 disabled:opacity-50"><Check size={14}/>Zatwierdź</button><button type="button" disabled={busy} onClick={() => onSettle(row.id, 'reject')} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-red-50 px-2 py-1 text-xs font-medium text-red-700 disabled:opacity-50"><X size={14}/>Odrzuć</button></>}
            {canCancel && <button type="button" disabled={busy} onClick={() => onSettle(row.id, 'cancel')} className="min-h-9 rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-600 disabled:opacity-50">Anuluj</button>}
          </div>}
        </article>;
      })}
    </div>}
  </section>;
}
