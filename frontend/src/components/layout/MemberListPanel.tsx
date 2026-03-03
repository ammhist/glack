import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { usersApi } from '../../api/users';
import { dmsApi } from '../../api/dms';
import { useAuthStore } from '../../store/authStore';
import { useChannelStore } from '../../store/channelStore';
import { usePresenceStore } from '../../store/presenceStore';
import { useNotificationStore } from '../../store/notificationStore';
import { useRolesStore } from '../../store/rolesStore';
import { UserAvatar } from '../common/UserAvatar';
import { UserActionMenu } from '../common/UserActionMenu';
import type { User } from '../../types';

function MemberRow({ user, currentUserId, isOnline, roleColor, onContextMenu, onClick }: {
  user: User;
  currentUserId?: string;
  isOnline: boolean;
  roleColor?: string;
  onContextMenu: (e: MouseEvent) => void;
  onClick: (e: MouseEvent) => void;
}) {
  return (
    <div
      className="flex items-center gap-2 rounded px-2 py-1.5 text-sm text-sidebar-text hover:bg-message-hover"
      onContextMenu={onContextMenu}
    >
      <button
        type="button"
        className="relative shrink-0"
        onClick={onClick}
        title={user.id === currentUserId ? 'You' : 'Open user actions'}
      >
        <UserAvatar avatarUrl={user.avatar_url} displayName={user.display_name} username={user.username} />
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white ${
            isOnline ? 'bg-green-500' : 'bg-gray-400'
          }`}
        />
      </button>
      <div className="min-w-0">
        <div
          className="truncate font-medium"
          style={roleColor ? { color: roleColor } : undefined}
        >
          {user.display_name}
          {user.id === currentUserId ? ' (You)' : ''}
        </div>
        <div className={`truncate text-xs ${isOnline ? 'text-accent-success' : 'text-text-disabled'}`}>
          {isOnline ? 'Online' : 'Offline'}
        </div>
      </div>
    </div>
  );
}

interface MemberListPanelProps {
  mobileOpen?: boolean;
  onClose?: () => void;
}

export function MemberListPanel({ mobileOpen = false, onClose }: MemberListPanelProps = {}) {
  const currentUser = useAuthStore((s) => s.user);
  const onlineUsers = usePresenceStore((s) => s.onlineUsers);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const channels = useChannelStore((s) => s.channels);
  const addChannel = useChannelStore((s) => s.addChannel);
  const selectChannel = useChannelStore((s) => s.selectChannel);
  const blockUser = useNotificationStore((s) => s.blockUser);
  // Subscribe directly to data so updates to roles/members cause re-renders
  const userRolesMap = useRolesStore((s) => s.userRolesMap);
  const roles = useRolesStore((s) => s.roles);
  const setUserRoles = useRolesStore((s) => s.setUserRoles);
  const [users, setUsers] = useState<User[]>([]);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ x: number; y: number; user: User } | null>(null);

  useEffect(() => {
    let cancelled = false;

    const loadUsers = async () => {
      try {
        const response = await usersApi.list();
        if (!cancelled) {
          const loadedUsers = response.users || [];
          setUsers(loadedUsers);
          // Seed userRolesMap from embedded roles
          loadedUsers.forEach((u) => {
            if (u.roles) {
              setUserRoles(u.id, u.roles);
            }
          });
        }
      } catch {
        // ignore transient errors
      }
    };

    loadUsers();
    const timer = window.setInterval(loadUsers, 15000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [setUserRoles]);

  const isOnline = (user: User) => onlineUsers.has(user.id) || user.id === currentUser?.id;

  const sortMembers = (members: User[]) =>
    [...members].sort((a, b) => {
      const aOn = isOnline(a);
      const bOn = isOnline(b);
      if (aOn !== bOn) return aOn ? -1 : 1;
      return a.display_name.localeCompare(b.display_name);
    });

  // Build role groups: each user belongs to the group of their highest-position role
  const { roleGroups, noRoleMembers } = useMemo(() => {
    const sortedRoles = [...roles].sort((a, b) => b.position - a.position);
    const groupMap = new Map(sortedRoles.map((r) => [r.id, { role: r, members: [] as User[] }]));
    const noRole: User[] = [];

    users.forEach((user) => {
      const userRoles = userRolesMap[user.id] || [];
      if (userRoles.length === 0) {
        noRole.push(user);
        return;
      }
      const highest = [...userRoles].sort((a, b) => b.position - a.position)[0];
      const group = groupMap.get(highest.id);
      if (group) {
        group.members.push(user);
      } else {
        noRole.push(user);
      }
    });

    return {
      roleGroups: sortedRoles
        .map((r) => groupMap.get(r.id)!)
        .filter((g) => g.members.length > 0),
      noRoleMembers: noRole,
    };
  }, [users, roles, userRolesMap]);

  const totalOnline = users.filter(isOnline).length;

  const toggleGroup = (key: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const openDmWithUser = async (userId: string) => {
    if (!userId || userId === currentUser?.id) return undefined;
    const existingDm = channels.find((c) => c.type === 'dm' && c.dm_user?.id === userId);
    if (existingDm) {
      selectChannel(existingDm.id);
      return existingDm.id;
    }
    try {
      const response = await dmsApi.create(userId);
      addChannel(response.channel);
      selectChannel(response.channel.id);
      return response.channel.id;
    } catch {
      return undefined;
    }
  };

  const openUserMenu = (e: MouseEvent, user: User) => {
    if (user.id === currentUser?.id) return;
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, user });
  };

  const renderGroup = (key: string, label: string, color: string | null, members: User[]) => {
    const sorted = sortMembers(members);
    const collapsed = collapsedGroups.has(key);
    return (
      <div key={key} className="mb-2">
        <button
          type="button"
          onClick={() => toggleGroup(key)}
          className="flex w-full items-center gap-1 px-2 py-1 text-left"
        >
          <svg
            className={`h-3 w-3 shrink-0 text-text-muted transition-transform ${collapsed ? '-rotate-90' : ''}`}
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
          <span
            className="truncate text-xs font-semibold uppercase tracking-wide"
            style={color ? { color } : { color: 'var(--color-text-muted, #9ca3af)' }}
          >
            {label}
          </span>
          <span className="ml-1 text-xs text-text-muted">— {sorted.length}</span>
        </button>

        {!collapsed && (
          <div className="pl-3">
            {sorted.map((user) => {
              const userRoles = userRolesMap[user.id] || [];
              const highestRole = userRoles.length > 0
                ? [...userRoles].sort((a, b) => b.position - a.position)[0]
                : undefined;
              return (
                <MemberRow
                  key={user.id}
                  user={user}
                  currentUserId={currentUser?.id}
                  isOnline={isOnline(user)}
                  roleColor={highestRole?.color}
                  onContextMenu={(e) => openUserMenu(e, user)}
                  onClick={(e) => openUserMenu(e, user)}
                />
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      className={`fixed inset-y-0 right-0 z-40 flex w-64 flex-col border-l border-channel-border bg-sidebar transform transition-transform duration-200 xl:relative xl:inset-auto xl:z-auto xl:shrink-0 xl:translate-x-0 ${
        mobileOpen ? 'translate-x-0' : 'translate-x-full'
      }`}
    >
      <div className="flex items-start justify-between border-b border-channel-border px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">Members</h3>
          <p className="text-xs text-text-muted">{totalOnline} online • {users.length} total</p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            className="xl:hidden -mt-0.5 -mr-1 flex h-8 w-8 items-center justify-center rounded text-text-muted hover:text-text-primary"
            aria-label="Close members"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {/* Role groups */}
        {roleGroups.map((g) =>
          renderGroup(g.role.id, g.role.name, g.role.color, g.members)
        )}

        {/* Members without any role */}
        {noRoleMembers.length > 0 &&
          renderGroup('__no_role__', 'Members', null, noRoleMembers)}
      </div>

      {menu && (
        <UserActionMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          onMessageUser={async () => {
            await openDmWithUser(menu.user.id);
            setMenu(null);
          }}
          onCallUser={async () => {
            const dmId = await openDmWithUser(menu.user.id);
            if (dmId) {
              setMyVoiceState({ channelId: dmId });
            }
            setMenu(null);
          }}
          onBlockUser={() => {
            blockUser(menu.user.id);
            setMenu(null);
          }}
        />
      )}
    </aside>
  );
}
