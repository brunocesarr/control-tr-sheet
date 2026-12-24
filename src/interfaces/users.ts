/** One person on the "Usuários" screen: the sheet row and the Firebase account, merged. */
export type ManagedRole = 'owner' | 'admin' | 'user';

export interface ManagedUser {
  email: string;
  name: string;
  role: ManagedRole;
  /** May sign in now: listed in the tab and not blocked (or an owner). */
  active: boolean;
  /** Has a row in the "Usuários" tab. */
  inSheet: boolean;
  /** Has a Firebase account, i.e. a password to sign in with. */
  hasAccount: boolean;
  createdAt?: string;
  lastLoginAt?: string;
}

export interface UsersResponse {
  users: ManagedUser[];
  /** false when FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY are missing. */
  adminConfigured: boolean;
}

export interface CreateUserInput {
  email: string;
  name: string;
  role: 'admin' | 'user';
  password: string;
}

export interface UpdateUserInput {
  email: string;
  name?: string;
  role?: 'admin' | 'user';
  active?: boolean;
  password?: string;
}
