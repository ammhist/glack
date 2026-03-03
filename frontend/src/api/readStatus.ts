import { api } from './client';
import type { UnreadInfo } from '../types';

export const readStatusApi = {
  markRead: (channelId: string, messageId: string) =>
    api.post<{ success: boolean }>(`/channels/${channelId}/read`, { message_id: messageId }),

  getUnreadCounts: () =>
    api.get<{ unread: UnreadInfo[] }>('/users/me/unread'),
};
