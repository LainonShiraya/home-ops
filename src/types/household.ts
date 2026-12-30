export type Household = {
  id: string;
  name: string;
  timeZone?: string;
};

export type HouseholdPoints = {
  householdId: string;
  userId: string;
  points: number;
};
