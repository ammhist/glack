import { api } from './client';
import type { Channel } from '../types';

export const channelsApi = {
  list: () => api.get<{ channels: Channel[] }>('/channels'),

  create: (name: string, type: 'text' | 'voice' | 'whiteboard', description?: string) =>
    api.post<{ channel: Channel }>('/channels', { name, type, description }),

  get: (id: string) => api.get<{ channel: Channel }>(`/channels/${id}`),

  update: (id: string, updates: Partial<Channel>) =>
    api.patch<{ channel: Channel }>(`/channels/${id}`, updates),

  delete: (id: string) => api.delete<{ success: boolean }>(`/channels/${id}`),
};
