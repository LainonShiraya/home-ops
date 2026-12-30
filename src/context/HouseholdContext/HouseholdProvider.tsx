import { useAuth } from '@clerk/react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiRequest } from '../../api/apiClient';
import type { Household, HouseholdPoints } from '../../types/household';
import type { HouseholdMember, HouseholdMembership } from '../../types/householdMembers';
import { HouseholdContext } from './HouseholdContext';

type MembershipResponse = {
  householdId: string;
  userId: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  household: Household;
};

type MemberResponse = {
  userId: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  user: { id: string; email: string; name: string | null; username: string | null };
};

type CurrentUser = { id: string; email: string; name: string | null; username: string | null };
const roleFromApi = (role: MembershipResponse['role']): HouseholdMembership['role'] => role.toLowerCase() as HouseholdMembership['role'];

export function HouseholdProvider({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const owner = isLoaded && isSignedIn ? userId ?? null : null;
  return <HouseholdStateProvider key={owner ?? 'signed-out'} owner={owner}>{children}</HouseholdStateProvider>;
}

function HouseholdStateProvider({ children, owner }: { children: ReactNode; owner: string | null }) {
  const { getToken, isLoaded } = useAuth();
  const isSignedIn = owner !== null;
  const [memberships, setMemberships] = useState<HouseholdMembership[]>([]);
  const [households, setHouseholds] = useState<Household[]>([]);
  const [memberState, setMemberState] = useState<{ householdId: string; rows: HouseholdMember[] }>();
  const [points, setPoints] = useState<HouseholdPoints[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUser>();
  const [notificationsMuted, setMuted] = useState(false);
  const [activeHouseholdId, setActiveHouseholdId] = useState(() => localStorage.getItem('homeops.active-household') ?? '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  const activeHousehold = households.find((household) => household.id === activeHouseholdId);
  const members = useMemo(() => memberState?.householdId === activeHouseholdId ? memberState.rows : [], [activeHouseholdId, memberState]);
  const currentUserRole = memberships.find((membership) => membership.householdId === activeHouseholdId)?.role;

  const refreshHouseholds = useCallback(async () => {
    if (!isSignedIn) {
      setHouseholds([]);
      setMemberships([]);
      setCurrentUser(undefined);
      setMuted(false);
      setPoints([]);
      setActiveHouseholdId('');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(undefined);
    try {
      const [me, rows] = await Promise.all([
        apiRequest<CurrentUser & { settings: { notificationsMuted: boolean } }>(getToken, '/auth/me'),
        apiRequest<MembershipResponse[]>(getToken, '/households'),
      ]);
      setCurrentUser(me);
      setMuted(me.settings.notificationsMuted);
      setMemberships(rows.map((row) => ({ householdId: row.householdId, userId: row.userId, role: roleFromApi(row.role) })));
      const available = rows.map((row) => row.household);
      setHouseholds(available);
      const saved = localStorage.getItem('homeops.active-household');
      const selected = available.some((household) => household.id === saved) ? saved! : available[0]?.id ?? '';
      setActiveHouseholdId(selected);
      if (selected) localStorage.setItem('homeops.active-household', selected);
      else localStorage.removeItem('homeops.active-household');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Nie udało się pobrać gospodarstw.');
    } finally {
      setLoading(false);
    }
  }, [getToken, isSignedIn]);

  useEffect(() => {
    if (!isLoaded) return;
    const timer = window.setTimeout(() => { void refreshHouseholds(); }, 0);
    return () => window.clearTimeout(timer);
  }, [isLoaded, refreshHouseholds]);

  const refreshPoints = useCallback(async () => {
    if (!activeHouseholdId || !currentUser) {
      setPoints([]);
      return;
    }
    const balance = await apiRequest<{ householdId: string; userId: string; points: number }>(
      getToken,
      `/households/${encodeURIComponent(activeHouseholdId)}/points/me`,
    );
    setPoints([balance]);
  }, [activeHouseholdId, currentUser, getToken]);

  useEffect(() => {
    if (!activeHouseholdId || !currentUser) {
      return;
    }
    let active = true;
    void Promise.all([
      apiRequest<MemberResponse[]>(getToken, `/households/${encodeURIComponent(activeHouseholdId)}/members`),
      apiRequest<{ householdId: string; userId: string; points: number }>(getToken, `/households/${encodeURIComponent(activeHouseholdId)}/points/me`),
    ]).then(([memberRows, balance]) => {
      if (!active) return;
      setMemberState({ householdId: activeHouseholdId, rows: memberRows.map((row) => ({
        id: row.user.id,
        email: row.user.email,
        name: row.user.name || row.user.username || row.user.email,
        role: row.role.toLowerCase() as HouseholdMember['role'],
      })) });
      setPoints([balance]);
    }).catch((requestError: unknown) => {
      if (active) setError(requestError instanceof Error ? requestError.message : 'Nie udało się pobrać domowników.');
    });
    return () => { active = false; };
  }, [activeHouseholdId, currentUser, getToken]);

  const createHousehold = useCallback(async (name: string) => {
    const created = await apiRequest<Household>(getToken, '/households', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    await refreshHouseholds();
    localStorage.setItem('homeops.active-household', created.id);
    setActiveHouseholdId(created.id);
  }, [getToken, refreshHouseholds]);

  const selectHousehold = useCallback((householdId: string) => {
    if (!households.some((household) => household.id === householdId)) return;
    localStorage.setItem('homeops.active-household', householdId);
    setActiveHouseholdId(householdId);
  }, [households]);

  const getMemberRole = useCallback((userId: string) => {
    return members.find((member) => member.id === userId)?.role;
  }, [members]);

  const removeMember = useCallback(async (householdId: string, userId: string) => {
    await apiRequest(getToken, `/households/${encodeURIComponent(householdId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    setMemberState((previous) => previous?.householdId === householdId ? { ...previous, rows: previous.rows.filter((member) => member.id !== userId) } : previous);
  }, [getToken]);

  const updateMemberRole = useCallback(async (householdId: string, userId: string, role: 'ADMIN' | 'MEMBER') => {
    await apiRequest(getToken, `/households/${encodeURIComponent(householdId)}/members/${encodeURIComponent(userId)}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
    setMemberState((previous) => previous?.householdId === householdId ? { ...previous, rows: previous.rows.map((member) => member.id === userId ? { ...member, role: role.toLowerCase() as HouseholdMember['role'] } : member) } : previous);
  }, [getToken]);

  const createInvitation = useCallback((householdId: string, email: string) => apiRequest<{ inviteUrl: string; expiresAt: string }>(
    getToken,
    `/households/${encodeURIComponent(householdId)}/invitations`,
    { method: 'POST', body: JSON.stringify({ email }) },
  ), [getToken]);

  const acceptInvitation = useCallback(async (token: string) => {
    await apiRequest(getToken, '/invitations/accept', { method: 'POST', body: JSON.stringify({ token }) });
    await refreshHouseholds();
  }, [getToken, refreshHouseholds]);

  const currentUserPoints = useMemo(
    () => points.find((entry) => entry.householdId === activeHouseholdId && entry.userId === currentUser?.id),
    [activeHouseholdId, currentUser?.id, points],
  );
  const setNotificationsMuted = useCallback(async (muted: boolean) => {
    await apiRequest(getToken, '/auth/settings', { method: 'PATCH', body: JSON.stringify({ notificationsMuted: muted }) });
    setMuted(muted);
  }, [getToken]);

  return (
    <HouseholdContext.Provider value={{
      households, members, activeHousehold, memberships, currentUserId: currentUser?.id,
      currentUserName: currentUser?.name || currentUser?.username || currentUser?.email,
      currentUserEmail: currentUser?.email, currentUserRole, loading, error,
      notificationsMuted, setNotificationsMuted,
      refreshHouseholds, refreshPoints, createHousehold, selectHousehold, getMemberRole,
      removeMember, updateMemberRole, createInvitation, acceptInvitation, points, currentUserPoints,
    }}>
      {children}
    </HouseholdContext.Provider>
  );
}
