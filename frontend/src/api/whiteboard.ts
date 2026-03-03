import { api } from './client';

export const whiteboardApi = {
  getSnapshot: (channelId: string) =>
    api.get<{ snapshot: string }>(`/channels/${channelId}/whiteboard`),

  saveSnapshot: (channelId: string, snapshot: string) =>
    api.post<{ success: boolean }>(`/channels/${channelId}/whiteboard`, { snapshot }),
};
