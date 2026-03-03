import { create } from 'zustand';
import type { Role } from '../types';
import { rolesApi } from '../api/roles';

interface RolesState {
  roles: Role[];
  userRolesMap: Record<string, Role[]>;

  fetchRoles: () => Promise<void>;
  setRoles: (roles: Role[]) => void;
  addRole: (role: Role) => void;
  updateRole: (role: Role) => void;
  removeRole: (roleId: string) => void;
  setUserRoles: (userId: string, roles: Role[]) => void;
  addUserRole: (userId: string, role: Role) => void;
  removeUserRole: (userId: string, roleId: string) => void;

  getUserRoles: (userId: string) => Role[];
  getHighestRole: (userId: string) => Role | null;
}

export const useRolesStore = create<RolesState>((set, get) => ({
  roles: [],
  userRolesMap: {},

  fetchRoles: async () => {
    try {
      const { roles } = await rolesApi.list();
      set({ roles });
    } catch {
      // ignore transient errors
    }
  },

  setRoles: (roles) => set({ roles }),

  addRole: (role) =>
    set((s) => ({ roles: [...s.roles.filter((r) => r.id !== role.id), role] })),

  updateRole: (role) =>
    set((s) => ({ roles: s.roles.map((r) => (r.id === role.id ? role : r)) })),

  removeRole: (roleId) =>
    set((s) => ({
      roles: s.roles.filter((r) => r.id !== roleId),
      userRolesMap: Object.fromEntries(
        Object.entries(s.userRolesMap).map(([uid, roles]) => [
          uid,
          roles.filter((r) => r.id !== roleId),
        ])
      ),
    })),

  setUserRoles: (userId, roles) =>
    set((s) => ({ userRolesMap: { ...s.userRolesMap, [userId]: roles } })),

  addUserRole: (userId, role) =>
    set((s) => {
      const existing = s.userRolesMap[userId] || [];
      const updated = existing.some((r) => r.id === role.id)
        ? existing
        : [...existing, role];
      return { userRolesMap: { ...s.userRolesMap, [userId]: updated } };
    }),

  removeUserRole: (userId, roleId) =>
    set((s) => {
      const existing = s.userRolesMap[userId] || [];
      return {
        userRolesMap: {
          ...s.userRolesMap,
          [userId]: existing.filter((r) => r.id !== roleId),
        },
      };
    }),

  getUserRoles: (userId) => get().userRolesMap[userId] || [],

  getHighestRole: (userId) => {
    const roles = get().userRolesMap[userId] || [];
    if (roles.length === 0) return null;
    return [...roles].sort((a, b) => b.position - a.position)[0];
  },
}));
