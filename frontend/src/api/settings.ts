import { api } from './client';

export const settingsApi = {
  get: () => api.get<{ settings: Record<string, string> }>('/users/me/settings'),

  update: (settings: Record<string, string>) =>
    api.patch<{ success: boolean }>('/users/me/settings', settings),

  muteChannel: (channelId: string) =>
    api.post<{ success: boolean }>(`/channels/${channelId}/mute`),

  unmuteChannel: (channelId: string) =>
    api.delete<{ success: boolean }>(`/channels/${channelId}/mute`),
};
