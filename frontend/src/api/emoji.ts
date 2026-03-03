import { api } from './client';
import type { CustomEmoji } from '../types';

export const emojiApi = {
  list: () => api.get<{ emoji: CustomEmoji[] }>('/emoji'),

  createFromUrl: (name: string, imageUrl: string) =>
    api.post<{ emoji: CustomEmoji }>('/emoji', {
      name,
      image_url: imageUrl,
    }),

  upload: async (name: string, file: File) => {
    const formData = new FormData();
    formData.append('emoji', file);
    formData.append('name', name);
    const token = localStorage.getItem('session_token');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const response = await fetch(`/api/upload/emoji`, {
      method: 'POST',
      headers,
      body: formData,
    });
    if (!response.ok) throw new Error('Upload failed');
    return response.json() as Promise<{ emoji: CustomEmoji }>;
  },

  delete: (id: string) => api.delete<{ success: boolean }>(`/emoji/${id}`),
};
