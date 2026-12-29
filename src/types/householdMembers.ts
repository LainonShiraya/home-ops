export type HouseholdMember = {
  id: string;
  name: string;
  email: string;
  role: 'owner' | 'admin' | 'member';
  avatar?: string;
};
export type HouseholdMembership = {
  householdId: string;
  userId: string;
  role: 'owner' | 'admin' | 'member';
};
