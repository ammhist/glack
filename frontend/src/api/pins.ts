import { api } from './client';
import type { Pin } from '../types';

export const pinsApi = {
  list: (channelId: string) =>
    api.get<{ pins: Pin[] }>(`/channels/${channelId}/pins`),

  pin: (channelId: string, messageId: string) =>
    api.post<{ success: boolean }>(`/channels/${channelId}/pins`, { message_id: messageId }),

  unpin: (channelId: string, messageId: string) =>
    api.delete<{ success: boolean }>(`/channels/${channelId}/pins/${messageId}`),
};
