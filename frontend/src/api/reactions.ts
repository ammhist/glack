import { api } from './client';
import type { Reaction } from '../types';

export const reactionsApi = {
  list: (messageId: string) =>
    api.get<{ reactions: Reaction[] }>(`/messages/${messageId}/reactions`),

  add: (messageId: string, emoji: string) =>
    api.post<{ success: boolean }>(`/messages/${messageId}/reactions`, { emoji }),

  remove: (messageId: string, emoji: string) =>
    api.delete<{ success: boolean }>(`/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`),
};
