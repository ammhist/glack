import { Fragment, useEffect, useRef, useState } from 'react';
import { HexColorPicker, HexColorInput } from 'react-colorful';
import { useRolesStore } from '../../store/rolesStore';
import { rolesApi } from '../../api/roles';
import { usersApi } from '../../api/users';
import type { Role, User } from '../../types';

const PERMISSION_LABELS: Record<string, string> = {
  manage_roles: 'Manage Roles',
  manage_channels: 'Manage Channels',
  manage_messages: 'Manage Messages',
};

const ALL_PERMISSIONS = Object.keys(PERMISSION_LABELS);

const DEFAULT_FORM = {
  name: '',
  color: '#99aab5',
  permissions: [] as string[],
  position: 0,
};

export function RolesPanel() {
  const roles = useRolesStore((s) => s.roles);
  const fetchRoles = useRolesStore((s) => s.fetchRoles);
  const addRole = useRolesStore((s) => s.addRole);
  const updateRole = useRolesStore((s) => s.updateRole);
  const removeRole = useRolesStore((s) => s.removeRole);

  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [form, setForm] = useState(DEFAULT_FORM);
  const [isSaving, setIsSaving] = useState(false);
  const [users, setUsers] = useState<User[]>([]);
  const [assigningUserId, setAssigningUserId] = useState<string | null>(null);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const colorPickerRef = useRef<HTMLDivElement>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropIdx, setDropIdx] = useState<number | null>(null);

  useEffect(() => {
    fetchRoles();
  }, [fetchRoles]);

  useEffect(() => {
    usersApi.list().then((r) => setUsers(r.users || [])).catch(() => {});
  }, []);

  const selectedRole = roles.find((r) => r.id === selectedRoleId) ?? null;

  const startCreate = () => {
    setSelectedRoleId(null);
    setIsCreating(true);
    setForm(DEFAULT_FORM);
  };

  const selectRole = (role: Role) => {
    setIsCreating(false);
    setSelectedRoleId(role.id);
    setForm({
      name: role.name,
      color: role.color,
      permissions: role.permissions,
      position: role.position,
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      if (isCreating) {
        const { role } = await rolesApi.create(form);
        addRole(role);
        setIsCreating(false);
        setSelectedRoleId(role.id);
        setForm({
          name: role.name,
          color: role.color,
          permissions: role.permissions,
          position: role.position,
        });
      } else if (selectedRoleId) {
        const { role } = await rolesApi.update(selectedRoleId, form);
        updateRole(role);
        setForm({
          name: role.name,
          color: role.color,
          permissions: role.permissions,
          position: role.position,
        });
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to save role');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedRoleId) return;
    const role = roles.find((r) => r.id === selectedRoleId);
    if (!confirm(`Delete role "${role?.name}"? This will remove it from all users.`)) return;
    try {
      await rolesApi.delete(selectedRoleId);
      removeRole(selectedRoleId);
      setSelectedRoleId(null);
      setIsCreating(false);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete role');
    }
  };

  const togglePermission = (perm: string) => {
    setForm((f) => ({
      ...f,
      permissions: f.permissions.includes(perm)
        ? f.permissions.filter((p) => p !== perm)
        : [...f.permissions, perm],
    }));
  };

  const getUserRoleIds = (user: User): string[] =>
    (user.roles || []).map((r) => r.id);

  const handleAssign = async (user: User) => {
    if (!selectedRoleId) return;
    const hasRole = getUserRoleIds(user).includes(selectedRoleId);
    setAssigningUserId(user.id);
    try {
      if (hasRole) {
        await rolesApi.removeFromUser(user.id, selectedRoleId);
        setUsers((prev) =>
          prev.map((u) =>
            u.id === user.id
              ? { ...u, roles: (u.roles || []).filter((r) => r.id !== selectedRoleId) }
              : u
          )
        );
      } else {
        const { role } = await rolesApi.assignToUser(user.id, selectedRoleId);
        setUsers((prev) =>
          prev.map((u) =>
            u.id === user.id
              ? { ...u, roles: [...(u.roles || []).filter((r) => r.id !== role.id), role] }
              : u
          )
        );
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update role assignment');
    } finally {
      setAssigningUserId(null);
    }
  };

  const sortedRoles = [...roles].sort((a, b) => b.position - a.position || a.name.localeCompare(b.name));

  const handleDragStart = (e: React.DragEvent, roleId: string) => {
    setDragId(roleId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const isTopHalf = e.clientY < rect.top + rect.height / 2;
    setDropIdx(isTopHalf ? idx : idx + 1);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragId || dropIdx === null) {
      setDragId(null);
      setDropIdx(null);
      return;
    }
    const ordered = [...sortedRoles];
    const fromIdx = ordered.findIndex((r) => r.id === dragId);
    if (fromIdx === -1) {
      setDragId(null);
      setDropIdx(null);
      return;
    }
    const insertAt = fromIdx < dropIdx ? dropIdx - 1 : dropIdx;
    if (insertAt === fromIdx) {
      setDragId(null);
      setDropIdx(null);
      return;
    }
    const [moved] = ordered.splice(fromIdx, 1);
    ordered.splice(insertAt, 0, moved);
    // first item in list = highest position value
    const updates = ordered.map((role, i) => ({
      id: role.id,
      position: ordered.length - 1 - i,
    }));
    // optimistically update store
    for (const { id, position } of updates) {
      const role = roles.find((r) => r.id === id);
      if (role) updateRole({ ...role, position });
    }
    setDragId(null);
    setDropIdx(null);
    // persist only changed roles
    const changed = updates.filter(({ id, position }) => {
      const role = roles.find((r) => r.id === id);
      return role && role.position !== position;
    });
    for (const { id, position } of changed) {
      try {
        await rolesApi.update(id, { position });
      } catch {
        fetchRoles();
        break;
      }
    }
  };

  const handleDragEnd = () => {
    setDragId(null);
    setDropIdx(null);
  };

  const showForm = isCreating || selectedRole !== null;

  return (
    <div className="flex h-full gap-4">
      {/* Left pane: role list */}
      <div
          className="flex w-48 shrink-0 flex-col gap-1"
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
        >
        <button
          type="button"
          onClick={startCreate}
          className="mb-2 rounded bg-sidebar-active px-3 py-2 text-sm font-medium text-white hover:bg-blue-600"
        >
          + New Role
        </button>

        {roles.length === 0 && (
          <p className="text-xs text-sidebar-muted">No roles yet.</p>
        )}

        {dragId && dropIdx === 0 && (
            <div className="h-0.5 w-full rounded-full bg-sidebar-active" />
          )}

          {sortedRoles.map((role, idx) => (
            <Fragment key={role.id}>
              <div
                draggable
                onDragStart={(e) => handleDragStart(e, role.id)}
                onDragOver={(e) => handleDragOver(e, idx)}
                onDragEnd={handleDragEnd}
                onClick={() => selectRole(role)}
                className={`flex items-center gap-2 rounded px-2 py-2 text-left text-sm cursor-grab active:cursor-grabbing select-none ${
                  dragId === role.id ? 'opacity-30' : 'opacity-100'
                } ${
                  selectedRoleId === role.id
                    ? 'bg-sidebar-active text-white'
                    : 'text-sidebar-text hover:bg-message-hover'
                }`}
              >
                <svg className="h-3 w-3 shrink-0 opacity-40" fill="currentColor" viewBox="0 0 20 20">
                  <path d="M7 4a1 1 0 100-2 1 1 0 000 2zM13 4a1 1 0 100-2 1 1 0 000 2zM7 8a1 1 0 100-2 1 1 0 000 2zM13 8a1 1 0 100-2 1 1 0 000 2zM7 12a1 1 0 100-2 1 1 0 000 2zM13 12a1 1 0 100-2 1 1 0 000 2z" />
                </svg>
                <span
                  className="h-3 w-3 shrink-0 rounded-full border border-white/20"
                  style={{ backgroundColor: role.color }}
                />
                <span className="min-w-0 flex-1 truncate">{role.name}</span>
                {role.permissions.length > 0 && (
                  <span className="shrink-0 rounded bg-black/10 px-1 text-xs">
                    {role.permissions.length}
                  </span>
                )}
              </div>
              {dragId && dropIdx === idx + 1 && (
                <div className="h-0.5 w-full rounded-full bg-sidebar-active" />
              )}
            </Fragment>
          ))}
      </div>

      {/* Right pane: edit form */}
      <div className="flex-1 overflow-y-auto">
        {!showForm && (
          <p className="text-sm text-sidebar-muted">Select a role or create a new one.</p>
        )}

        {showForm && (
          <div className="space-y-4">
            <h4 className="text-base font-semibold text-sidebar-text">
              {isCreating ? 'New Role' : `Edit: ${selectedRole?.name}`}
            </h4>

            <label className="block text-sm text-sidebar-text">
              Name
              <input
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="mt-1 w-full rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text"
                placeholder="e.g. Moderator"
              />
            </label>

            <div className="block text-sm text-sidebar-text">
              Color
              <div className="relative mt-1" ref={colorPickerRef}>
                {/* Swatch button */}
                <button
                  type="button"
                  onClick={() => setColorPickerOpen((o) => !o)}
                  className="flex items-center gap-2 rounded border border-channel-border bg-menu-bg px-3 py-2 text-sm text-sidebar-text hover:bg-message-hover"
                >
                  <span
                    className="h-5 w-5 shrink-0 rounded-full border border-white/20"
                    style={{ backgroundColor: form.color }}
                  />
                  <span className="font-mono">{form.color}</span>
                  <svg className="ml-1 h-3 w-3 opacity-60" fill="currentColor" viewBox="0 0 20 20">
                    <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clipRule="evenodd" />
                  </svg>
                </button>

                {/* Color wheel popover */}
                {colorPickerOpen && (
                  <>
                    {/* Click-away overlay */}
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setColorPickerOpen(false)}
                    />
                    <div className="absolute left-0 top-full z-50 mt-2 rounded-lg border border-channel-border bg-menu-bg p-3 shadow-xl">
                      <HexColorPicker
                        color={form.color.match(/^#[0-9a-fA-F]{6}$/) ? form.color : '#99aab5'}
                        onChange={(c) => setForm((f) => ({ ...f, color: c }))}
                      />
                      <div className="mt-2 flex items-center gap-2">
                        <span className="text-xs text-sidebar-muted">#</span>
                        <HexColorInput
                          color={form.color.match(/^#[0-9a-fA-F]{6}$/) ? form.color : '#99aab5'}
                          onChange={(c) => setForm((f) => ({ ...f, color: c }))}
                          className="w-full rounded border border-channel-border bg-sidebar-bg px-2 py-1 font-mono text-sm text-sidebar-text focus:outline-none focus:ring-1 focus:ring-sidebar-active"
                          prefixed
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-1">
              <p className="text-sm font-medium text-sidebar-text">Permissions</p>
              {ALL_PERMISSIONS.map((perm) => (
                <label
                  key={perm}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-message-hover"
                >
                  <input
                    type="checkbox"
                    checked={form.permissions.includes(perm)}
                    onChange={() => togglePermission(perm)}
                    className="h-4 w-4 accent-sidebar-active"
                  />
                  <span className="text-sm text-sidebar-text">{PERMISSION_LABELS[perm]}</span>
                </label>
              ))}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                disabled={isSaving || !form.name.trim()}
                onClick={handleSave}
                className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white hover:bg-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? 'Saving...' : 'Save'}
              </button>
              {!isCreating && selectedRoleId && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="rounded border border-red-400 px-4 py-2 text-sm font-medium text-red-400 hover:bg-red-50"
                >
                  Delete
                </button>
              )}
            </div>

            {/* Members list */}
            {!isCreating && selectedRoleId && (
              <div className="space-y-2 border-t border-channel-border pt-4">
                <p className="text-sm font-semibold text-sidebar-text">Members</p>
                <div className="max-h-56 overflow-y-auto space-y-1">
                  {users.map((user) => {
                    const hasRole = getUserRoleIds(user).includes(selectedRoleId);
                    return (
                      <div
                        key={user.id}
                        className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-message-hover"
                      >
                        <span className="text-sm text-sidebar-text truncate">
                          {user.display_name || user.username}
                        </span>
                        <button
                          type="button"
                          disabled={assigningUserId === user.id}
                          onClick={() => handleAssign(user)}
                          className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${
                            hasRole
                              ? 'bg-red-100 text-red-600 hover:bg-red-200'
                              : 'bg-green-100 text-green-700 hover:bg-green-200'
                          } disabled:opacity-50`}
                        >
                          {assigningUserId === user.id ? '...' : hasRole ? 'Remove' : 'Add'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
