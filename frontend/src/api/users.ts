import { api } from './client';
import type { User } from '../types';

export const usersApi = {
  list: () => api.get<{ users: User[] }>('/users'),

  ban: (userId: string, isBanned: boolean) =>
    api.patch<{ user: User }>(`/users/${userId}/ban`, { is_banned: isBanned }),

  kick: (userId: string) =>
    api.post<{ success: boolean }>(`/users/${userId}/kick`, {}),

  updateMeProfile: (display_name: string, avatar_url?: string) =>
    api.patch<{ user: User }>('/users/me/profile', {
      display_name,
      avatar_url: avatar_url || '',
    }),

  updateMePassword: (current_password: string, new_password: string) =>
    api.patch<{ success: boolean }>('/users/me/password', {
      current_password,
      new_password,
    }),

  listThemes: () =>
    api.get<{ themes: Array<{ id: string; name: string; created_at: string }> }>('/users/me/themes'),

  saveTheme: (name: string, css_content: string) =>
    api.post<{ theme: { id: string; name: string; created_at: string } }>('/users/me/themes', { name, css_content }),

  getTheme: (themeId: string) =>
    api.get<{ css_content: string }>(`/users/me/themes/${themeId}`),

  deleteTheme: (themeId: string) =>
    api.delete<{ success: boolean }>(`/users/me/themes/${themeId}`),

  setActiveTheme: (theme: string) =>
    api.patch<{ success: boolean }>('/users/me/active-theme', { theme }),

  getActiveTheme: () =>
    api.get<{ theme: string }>('/users/me/active-theme'),
};
