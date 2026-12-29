import { useAuth } from '@clerk/react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/apiClient';
import { useHouseholds } from '../context/HouseholdContext/useHouseholds';
import type { RewardRedemption } from '../types/rewardRedemption';

type ApiRedemption = { id: string; rewardId: string; householdId: string; requestedBy: string; costSnapshot: number; requestedAt: string; status: string; reward?: { title: string } };
const mapRedemption = (row: ApiRedemption): RewardRedemption & { status: string; rewardTitle?: string } => ({ id: row.id, rewardId: row.rewardId, householdId: row.householdId, redeemedBy: row.requestedBy, cost: row.costSnapshot, redeemedAt: row.requestedAt, status: row.status, rewardTitle: row.reward?.title });
export function useRewardRedemptions() {
  const { getToken } = useAuth();
  const { activeHousehold, refreshPoints } = useHouseholds();
  const [redemptionState, setRedemptionState] = useState<{ householdId: string; rows: (RewardRedemption & { status: string; rewardTitle?: string })[] }>();
  const householdRedemptions = redemptionState && redemptionState.householdId === activeHousehold?.id ? redemptionState.rows : [];
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const householdId = activeHousehold?.id;
    if (!householdId) return;
    let active = true;
    void apiRequest<ApiRedemption[]>(getToken, `/households/${encodeURIComponent(householdId)}/redemptions`).then((rows) => { if (active) setRedemptionState({ householdId, rows: rows.map(mapRedemption) }); }).catch(() => { if (active) setRedemptionState({ householdId, rows: [] }); });
    return () => { active = false; };
  }, [activeHousehold?.id, getToken, reload]);
  const redeem = useCallback(async (rewardId: string) => {
    await apiRequest(getToken, `/rewards/${encodeURIComponent(rewardId)}/redemptions`, { method: 'POST', headers: { 'Idempotency-Key': crypto.randomUUID() } });
    setReload((value) => value + 1);
    await refreshPoints();
  }, [getToken, refreshPoints]);
  const settle = useCallback(async (id: string, action: 'approve' | 'reject' | 'cancel') => {
    await apiRequest(getToken, `/redemptions/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
    setReload((value) => value + 1);
    await refreshPoints();
  }, [getToken, refreshPoints]);
  return { redemptions: householdRedemptions, householdRedemptions, addRedemption: redeem, settleRedemption: settle };
}
