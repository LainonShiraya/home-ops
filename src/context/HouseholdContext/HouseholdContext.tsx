import { createContext } from "react";
import type { Household, HouseholdPoints } from "../../types/household";
import type {
  HouseholdMember,
  HouseholdMembership,
} from "../../types/householdMembers";

export type HouseholdContextValue = {
  households: Household[];
  members: HouseholdMember[];
  activeHousehold: Household | undefined;
  memberships: HouseholdMembership[];
  currentUserId: string | undefined;
  currentUserName: string | undefined;
  currentUserEmail: string | undefined;
  notificationsMuted: boolean;
  setNotificationsMuted: (muted: boolean) => Promise<void>;
  currentUserRole: 'owner' | 'admin' | 'member' | undefined;
  loading: boolean;
  error: string | undefined;
  refreshHouseholds: () => Promise<void>;
  refreshPoints: () => Promise<void>;
  createHousehold: (name: string) => Promise<void>;
  selectHousehold: (householdId: string) => void;
  getMemberRole: (userId: string) => 'owner' | 'admin' | 'member' | undefined;
  removeMember: (householdId: string, userId: string) => Promise<void>;
  updateMemberRole: (householdId: string, userId: string, role: 'ADMIN' | 'MEMBER') => Promise<void>;
  createInvitation: (householdId: string, email: string) => Promise<{ inviteUrl: string; expiresAt: string }>;
  acceptInvitation: (token: string) => Promise<void>;
  points: HouseholdPoints[];
  currentUserPoints: HouseholdPoints | undefined;
};

export const HouseholdContext = createContext<HouseholdContextValue | null>(
  null,
);
