import { api } from './client';
import type { Role } from '../types';

export const rolesApi = {
  list: () => api.get<{ roles: Role[] }>('/roles'),

  create: (data: { name: string; color?: string; permissions?: string[]; position?: number }) =>
    api.post<{ role: Role }>('/roles', data),

  update: (id: string, data: { name?: string; color?: string; permissions?: string[]; position?: number }) =>
    api.patch<{ role: Role }>(`/roles/${id}`, data),

  delete: (id: string) => api.delete<{ success: boolean }>(`/roles/${id}`),

  assignToUser: (userId: string, roleId: string) =>
    api.post<{ success: boolean; role: Role }>(`/users/${userId}/roles`, { role_id: roleId }),

  removeFromUser: (userId: string, roleId: string) =>
    api.delete<{ success: boolean }>(`/users/${userId}/roles/${roleId}`),
};
