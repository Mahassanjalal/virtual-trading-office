export type VtoRole = 'OWNER' | 'ADMIN' | 'OPERATOR' | 'RESEARCHER' | 'VIEWER';
export interface AuthenticatedUser {
  userId: string;
  accountId: string;
  email: string;
  role: VtoRole;
}
