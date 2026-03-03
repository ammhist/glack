import { api } from './client';
import type { Message } from '../types';

export const searchApi = {
  messages: (query: string, channelId?: string, limit = 25) => {
    let url = `/search/messages?q=${encodeURIComponent(query)}&limit=${limit}`;
    if (channelId) url += `&channel_id=${channelId}`;
    return api.get<{ messages: Message[] }>(url);
  },
};
