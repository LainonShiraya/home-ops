export type AuthenticatedUser = {
  id: string;
  clerkId: string;
};

export type AuthenticatedRequest = Request & {
  user?: AuthenticatedUser;
};
