import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuthStore } from '../../store/authStore';
import { useChannelStore } from '../../store/channelStore';
import { usePresenceStore } from '../../store/presenceStore';
import { usersApi } from '../../api/users';
import { channelsApi } from '../../api/channels';
import { UserAvatar } from '../common/UserAvatar';
import { RolesPanel } from './RolesPanel';
import { CreateChannelModal } from '../channels/CreateChannelModal';
import { EditChannelModal } from '../channels/EditChannelModal';
import type { User, Channel } from '../../types';

interface ServerModalProps {
  onClose: () => void;
}

type ServerTab = 'members' | 'channels' | 'roles';

const TABS: Array<[ServerTab, string]> = [
  ['members', 'Members'],
  ['channels', 'Channels'],
  ['roles', 'Roles'],
];

function MembersTab() {
  const currentUser = useAuthStore((s) => s.user);
  const onlineUsers = usePresenceStore((s) => s.onlineUsers);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionUserId, setActionUserId] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    usersApi.list()
      .then((r) => setUsers(r.users || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleKick = async (user: User) => {
    setActionUserId(user.id);
    try {
      await usersApi.kick(user.id);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to kick user');
    } finally {
      setActionUserId(null);
    }
  };

  const handleBan = async (user: User, isBanned: boolean) => {
    setActionUserId(user.id);
    try {
      const { user: updated } = await usersApi.ban(user.id, isBanned);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? { ...u, ...updated } : u)));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to update ban status');
    } finally {
      setActionUserId(null);
    }
  };

  if (loading) {
    return <p className="text-sm text-sidebar-muted">Loading members...</p>;
  }

  return (
    <div className="space-y-1">
      {users.map((user) => {
        const isSelf = user.id === currentUser?.id;
        const isOnline = onlineUsers.has(user.id);
        const isBanned = !!user.is_banned;
        const acting = actionUserId === user.id;

        return (
          <div
            key={user.id}
            className={`flex items-center gap-3 rounded px-2 py-1.5 ${isBanned ? 'opacity-50' : ''}`}
          >
            {/* Avatar */}
            <div className="relative shrink-0">
              <UserAvatar avatarUrl={user.avatar_url} displayName={user.display_name} username={user.username} />
              <div
                className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-menu-bg ${
                  isOnline ? 'bg-green-500' : 'bg-gray-400'
                }`}
              />
            </div>

            {/* Name */}
            <div className="min-w-0 flex-1">
              <span className="truncate text-sm text-sidebar-text">
                {user.display_name || user.username}
              </span>
              {isBanned && (
                <span className="ml-2 rounded bg-red-100 px-1 py-0.5 text-xs text-red-600">
                  Banned
                </span>
              )}
              {user.is_admin && (
                <span className="ml-2 rounded bg-blue-100 px-1 py-0.5 text-xs text-blue-600">
                  Admin
                </span>
              )}
            </div>

            {/* Actions (not for self) */}
            {!isSelf && (
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  disabled={acting || !isOnline}
                  onClick={() => handleKick(user)}
                  className="rounded border border-channel-border px-2 py-0.5 text-xs text-sidebar-text hover:bg-message-hover disabled:cursor-not-allowed disabled:opacity-40"
                  title={isOnline ? 'Kick user' : 'User is offline'}
                >
                  {acting ? '...' : 'Kick'}
                </button>
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => handleBan(user, !isBanned)}
                  className={`rounded border px-2 py-0.5 text-xs disabled:cursor-not-allowed disabled:opacity-40 ${
                    isBanned
                      ? 'border-green-400 text-green-600 hover:bg-green-50'
                      : 'border-red-400 text-red-500 hover:bg-red-50'
                  }`}
                >
                  {acting ? '...' : isBanned ? 'Unban' : 'Ban'}
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ChannelsTab() {
  const channels = useChannelStore((s) => s.channels);
  const [showCreate, setShowCreate] = useState(false);
  const [editChannel, setEditChannel] = useState<Channel | null>(null);

  const serverChannels = channels.filter((c) => c.type !== 'dm');

  const byType: Record<string, Channel[]> = {};
  for (const ch of serverChannels) {
    (byType[ch.type] ??= []).push(ch);
  }

  const TYPE_LABELS: Record<string, string> = {
    text: 'Text Channels',
    voice: 'Voice Channels',
    whiteboard: 'Whiteboard Channels',
  };

  const handleDelete = async (channel: Channel) => {
    if (!confirm(`Delete channel "${channel.name}"? This cannot be undone.`)) return;
    try {
      await channelsApi.delete(channel.id);
      // WebSocket will broadcast channel_delete to update the store
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete channel');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h4 className="text-sm font-semibold text-sidebar-text">Channels</h4>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="rounded bg-sidebar-active px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-600"
        >
          + New Channel
        </button>
      </div>

      {Object.entries(TYPE_LABELS).map(([type, label]) => {
        const list = byType[type] ?? [];
        if (list.length === 0) return null;
        return (
          <div key={type}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-sidebar-muted">
              {label}
            </p>
            <div className="space-y-0.5">
              {[...list].sort((a, b) => a.position - b.position).map((ch) => (
                <div
                  key={ch.id}
                  className="flex items-center gap-2 rounded px-2 py-1 hover:bg-message-hover"
                >
                  <span className="min-w-0 flex-1 truncate text-sm text-sidebar-text">
                    #{ch.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditChannel(ch)}
                    className="shrink-0 rounded p-1 text-sidebar-muted hover:bg-sidebar"
                    title="Edit channel"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(ch)}
                    className="shrink-0 rounded p-1 text-red-400 hover:bg-red-50"
                    title="Delete channel"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })}

      {showCreate && <CreateChannelModal onClose={() => setShowCreate(false)} />}
      {editChannel && (
        <EditChannelModal channel={editChannel} onClose={() => setEditChannel(null)} />
      )}
    </div>
  );
}

export function ServerModal({ onClose }: ServerModalProps) {
  const [activeTab, setActiveTab] = useState<ServerTab>('members');

  const tabContent = (
    <>
      {activeTab === 'members' && <MembersTab />}
      {activeTab === 'channels' && <ChannelsTab />}
      {activeTab === 'roles' && (
        <div className="h-full">
          <h3 className="mb-4 text-lg font-semibold text-sidebar-text">Roles</h3>
          <RolesPanel />
        </div>
      )}
    </>
  );

  return createPortal(
    <>
      {/* Desktop: centered modal */}
      <div
        className="fixed inset-0 z-50 hidden items-center justify-center bg-black/50 md:flex"
        onClick={onClose}
      >
        <div
          className="w-full max-w-3xl overflow-hidden rounded-lg bg-menu-bg shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex min-h-[520px]">
            <aside className="w-48 shrink-0 border-r border-channel-border bg-sidebar-bg p-3">
              <h2 className="mb-3 px-2 text-sm font-semibold text-sidebar-text">Server Settings</h2>
              <nav className="space-y-1">
                {TABS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveTab(key)}
                    className={`w-full rounded px-2 py-1.5 text-left text-sm ${
                      activeTab === key
                        ? 'bg-sidebar-active text-white'
                        : 'text-sidebar-text hover:bg-message-hover'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            </aside>

            <section className="flex-1 overflow-y-auto p-6">{tabContent}</section>
          </div>

          <div className="flex justify-end border-t border-channel-border p-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded bg-sidebar-active px-4 py-2 text-sm font-medium text-white hover:bg-blue-600"
            >
              Done
            </button>
          </div>
        </div>
      </div>

      {/* Mobile: full-screen page */}
      <div className="fixed inset-0 z-50 flex flex-col bg-menu-bg md:hidden">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-channel-border px-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-sidebar-muted hover:bg-message-hover"
            aria-label="Close server settings"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <span className="text-sm font-semibold text-sidebar-text">Server Settings</span>
          <div className="w-10" />
        </div>

        <div className="flex shrink-0 border-b border-channel-border">
          {TABS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex-1 py-3 text-center text-sm font-medium transition ${
                activeTab === key
                  ? 'border-b-2 border-sidebar-active text-sidebar-active'
                  : 'text-sidebar-muted hover:bg-message-hover'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4">{tabContent}</div>
      </div>
    </>,
    document.body
  );
}
