import { api } from './client';
import type { AuthResponse, User } from '../types';

export const authApi = {
  register: (username: string, password: string, display_name?: string) =>
    api.post<AuthResponse>('/auth/register', {
      username,
      password,
      display_name: display_name || username,
    }),

  login: (username: string, password: string) =>
    api.post<AuthResponse>('/auth/login', { username, password }),

  logout: () => api.post<{ success: boolean }>('/auth/logout'),

  me: () => api.get<{ user: User }>('/auth/me'),
};
