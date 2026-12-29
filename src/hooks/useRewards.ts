import { useAuth } from '@clerk/react';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/apiClient';
import { useHouseholds } from '../context/HouseholdContext/useHouseholds';
import type { Reward } from '../types/reward';

type RewardInput = { title: string; description: string; cost: number };
export function useRewards() {
  const { getToken } = useAuth();
  const { activeHousehold } = useHouseholds();
  const [rewardState, setRewardState] = useState<{ householdId: string; rows: Reward[] }>();
  const rewards = rewardState && rewardState.householdId === activeHousehold?.id ? rewardState.rows : [];
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const householdId = activeHousehold?.id;
    if (!householdId) return;
    let active = true;
    void apiRequest<Reward[]>(getToken, `/households/${encodeURIComponent(householdId)}/rewards`).then((rows) => { if (active) setRewardState({ householdId, rows }); }).catch(() => { if (active) setRewardState({ householdId, rows: [] }); });
    return () => { active = false; };
  }, [activeHousehold?.id, getToken, reload]);
  const createReward = useCallback(async (input: RewardInput) => {
    if (!activeHousehold) return;
    await apiRequest(getToken, '/rewards', { method: 'POST', body: JSON.stringify({ ...input, householdId: activeHousehold.id }) });
    setReload((value) => value + 1);
  }, [activeHousehold, getToken]);
  const updateReward = useCallback(async (id: string, input: RewardInput) => {
    await apiRequest(getToken, `/rewards/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) });
    setReload((value) => value + 1);
  }, [getToken]);
  const deleteReward = useCallback(async (id: string) => {
    await apiRequest(getToken, `/rewards/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setReload((value) => value + 1);
  }, [getToken]);
  return { rewards, createReward, updateReward, deleteReward, refreshRewards: () => setReload((value) => value + 1) };
}
