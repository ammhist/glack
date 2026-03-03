import { api } from './client';
import type { Block } from '../types';

export const blocksApi = {
  list: () => api.get<{ blocks: Block[] }>('/users/me/blocks'),

  block: (userId: string) =>
    api.post<{ success: boolean }>('/users/me/blocks', { user_id: userId }),

  unblock: (userId: string) =>
    api.delete<{ success: boolean }>(`/users/me/blocks/${userId}`),
};
