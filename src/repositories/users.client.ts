import type { CreateUserInput, UpdateUserInput, UsersResponse } from '@/interfaces/users';
import { apiManagerSheet } from '@/repositories/base/apiControlSheet';

/** Browser-side calls for the "Usuários" screen (admin only). */

export async function fetchUsers(): Promise<UsersResponse> {
  const { data } = await apiManagerSheet.get<UsersResponse>('/api/v1/users');
  return data;
}

export async function createUser(input: CreateUserInput): Promise<void> {
  await apiManagerSheet.post('/api/v1/users', input);
}

export async function updateUser(input: UpdateUserInput): Promise<void> {
  await apiManagerSheet.patch('/api/v1/users', input);
}

export async function removeUser(email: string): Promise<void> {
  await apiManagerSheet.delete('/api/v1/users', { data: { email } });
}
