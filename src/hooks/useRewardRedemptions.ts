import { useAuth } from '@clerk/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../api/apiClient';
import { secureUuid } from '../utils/secureUuid';
import { useHouseholds } from '../context/HouseholdContext/useHouseholds';
import type { RewardRedemption } from '../types/rewardRedemption';

type ApiRedemption = { id: string; rewardId: string; householdId: string; requestedBy: string; costSnapshot: number; requestedAt: string; status: string; processedBy?: string | null; reward?: { title: string; createdBy: string } };
export type RedemptionView = RewardRedemption & { status: string; rewardTitle?: string; rewardCreatorId?: string; processedBy?: string | null };
const mapRedemption = (row: ApiRedemption): RedemptionView => ({ id: row.id, rewardId: row.rewardId, householdId: row.householdId, redeemedBy: row.requestedBy, cost: row.costSnapshot, redeemedAt: row.requestedAt, status: row.status, rewardTitle: row.reward?.title, rewardCreatorId: row.reward?.createdBy, processedBy: row.processedBy });
export function useRewardRedemptions() {
  const { getToken } = useAuth();
  const { activeHousehold, refreshPoints } = useHouseholds();
  const [redemptionState, setRedemptionState] = useState<{ householdId: string; rows: RedemptionView[] }>();
  const householdRedemptions = redemptionState && redemptionState.householdId === activeHousehold?.id ? redemptionState.rows : [];
  const [reload, setReload] = useState(0);
  const redemptionKeys = useRef(new Map<string, string>());
  const pendingRedemptions = useRef(new Set<string>());
  useEffect(() => {
    const householdId = activeHousehold?.id;
    if (!householdId) return;
    let active = true;
    void apiRequest<ApiRedemption[]>(getToken, `/households/${encodeURIComponent(householdId)}/redemptions`).then((rows) => { if (active) setRedemptionState({ householdId, rows: rows.map(mapRedemption) }); }).catch(() => { if (active) setRedemptionState({ householdId, rows: [] }); });
    return () => { active = false; };
  }, [activeHousehold?.id, getToken, reload]);
  const redeem = useCallback(async (rewardId: string) => {
    if (pendingRedemptions.current.has(rewardId)) return;
    pendingRedemptions.current.add(rewardId);
    const key = redemptionKeys.current.get(rewardId) ?? secureUuid();
    redemptionKeys.current.set(rewardId, key);
    try {
      await apiRequest(getToken, `/rewards/${encodeURIComponent(rewardId)}/redemptions`, { method: 'POST', headers: { 'Idempotency-Key': key } });
      setReload((value) => value + 1);
      await refreshPoints();
      redemptionKeys.current.delete(rewardId);
    } finally {
      pendingRedemptions.current.delete(rewardId);
    }
  }, [getToken, refreshPoints]);
  const settle = useCallback(async (id: string, action: 'approve' | 'reject' | 'cancel') => {
    await apiRequest(getToken, `/redemptions/${encodeURIComponent(id)}/${action}`, { method: 'POST' });
    setReload((value) => value + 1);
    await refreshPoints();
  }, [getToken, refreshPoints]);
  return { redemptions: householdRedemptions, householdRedemptions, addRedemption: redeem, settleRedemption: settle };
}
