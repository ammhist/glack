import { api } from './client';
import type { Message } from '../types';

export const messagesApi = {
  list: (channelId: string, limit = 50, before?: string) => {
    let url = `/channels/${channelId}/messages?limit=${limit}`;
    if (before) {
      url += `&before=${before}`;
    }
    return api.get<{ messages: Message[] }>(url);
  },

  get: (channelId: string, messageId: string) =>
    api.get<{ message: Message }>(`/channels/${channelId}/messages/${messageId}`),

  send: (channelId: string, content: string, replyToId?: string, opts?: { thread_id?: string; also_send_to_channel?: boolean }) =>
    api.post<{ message: Message }>(`/channels/${channelId}/messages`, {
      content,
      reply_to_id: replyToId,
      thread_id: opts?.thread_id,
      also_send_to_channel: opts?.also_send_to_channel,
    }),

  edit: (channelId: string, messageId: string, content: string) =>
    api.patch<{ message: Message }>(`/channels/${channelId}/messages/${messageId}`, { content }),

  delete: (channelId: string, messageId: string) =>
    api.delete<{ success: boolean }>(`/channels/${channelId}/messages/${messageId}`),

  thread: (channelId: string, messageId: string) =>
    api.get<{ root_message: Message; messages: Message[] }>(`/channels/${channelId}/messages/${messageId}/thread`),
};
