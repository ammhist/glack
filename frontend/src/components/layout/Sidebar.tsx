import { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '../../store/authStore';
import { useChannelStore } from '../../store/channelStore';
import { usePresenceStore } from '../../store/presenceStore';
import { voiceApi } from '../../api/voice';
import { UserAvatar } from '../common/UserAvatar';
import { ChannelList } from '../channels/ChannelList';
import { CreateChannelModal } from '../channels/CreateChannelModal';
import { CreateDmModal } from '../channels/CreateDmModal';
import { SettingsModal } from './SettingsModal';
import { ServerModal } from '../admin/ServerModal';

export function Sidebar() {
  const user = useAuthStore((s) => s.user);
  const isAdmin = !!user?.is_admin;
  const logout = useAuthStore((s) => s.logout);
  const channels = useChannelStore((s) => s.channels);
  const setVoiceParticipants = usePresenceStore((s) => s.setVoiceParticipants);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCreateDmModal, setShowCreateDmModal] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showServer, setShowServer] = useState(false);

  const textChannels = channels.filter((c) => c.type === 'text');
  const dmChannels = channels.filter((c) => c.type === 'dm');
  const whiteboardChannels = channels.filter((c) => c.type === 'whiteboard');
  const voiceChannels = useMemo(
    () => channels.filter((c) => c.type === 'voice'),
    [channels]
  );
  const voiceChannelIdsKey = useMemo(
    () => voiceChannels.map((c) => c.id).join('|'),
    [voiceChannels]
  );

  useEffect(() => {
    let cancelled = false;

    const loadVoiceParticipants = async () => {
      await Promise.all(
        voiceChannels.map(async (channel) => {
          try {
            const response = await voiceApi.getParticipants(channel.id);
            if (!cancelled) {
              setVoiceParticipants(channel.id, response.participants || []);
            }
          } catch {
            // Keep previous participants on transient failures.
          }
        })
      );
    };

    if (voiceChannels.length > 0) {
      loadVoiceParticipants();
    }

    const interval = window.setInterval(() => {
      if (voiceChannels.length > 0) {
        loadVoiceParticipants();
      }
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [voiceChannelIdsKey, setVoiceParticipants]);

  return (
    <div className="flex h-full w-64 shrink-0 flex-col overflow-hidden bg-sidebar text-sidebar-text">
      {/* Workspace header */}
      <div className="flex h-12 items-center justify-between border-b border-sidebar-hover px-4">
        <h1 className="text-lg font-bold">Glack</h1>
      </div>

      {/* Channel lists */}
      <div className="min-h-0 flex-1 overflow-y-auto hide-scrollbar">
        <ChannelList
          title="Text Channels"
          channels={textChannels}
          type="text"
          onAdd={isAdmin ? () => setShowCreateModal(true) : undefined}
        />
        <ChannelList
          title="Direct Messages"
          channels={dmChannels}
          type="dm"
          onAdd={() => setShowCreateDmModal(true)}
        />
        <ChannelList
          title="Voice Channels"
          channels={voiceChannels}
          type="voice"
          onAdd={isAdmin ? () => setShowCreateModal(true) : undefined}
        />
        <ChannelList
          title="Whiteboard Channels"
          channels={whiteboardChannels}
          type="whiteboard"
          onAdd={isAdmin ? () => setShowCreateModal(true) : undefined}
        />
      </div>

      {/* User panel */}
      <div className="flex items-center gap-2 border-t border-sidebar-hover bg-sidebar-hover p-2">
        <div className="relative">
          <UserAvatar avatarUrl={user?.avatar_url} displayName={user?.display_name} username={user?.username} />
          <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-sidebar-hover bg-green-500" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="truncate text-sm font-medium">
            {user?.display_name}
          </div>
          <div className="truncate text-xs text-sidebar-muted">Online</div>
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setShowServer(true)}
            className="rounded p-1 text-sidebar-muted hover:bg-sidebar hover:text-sidebar-text"
            title="Server Settings"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
              />
            </svg>
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          className="rounded p-1 text-sidebar-muted hover:bg-sidebar hover:text-sidebar-text"
          title="Settings"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M11.983 5.333a1 1 0 011.934 0l.28 1.06a1 1 0 00.95.73h1.1a1 1 0 01.866 1.5l-.55.953a1 1 0 000 1l.55.953a1 1 0 01-.866 1.5h-1.1a1 1 0 00-.95.73l-.28 1.06a1 1 0 01-1.934 0l-.28-1.06a1 1 0 00-.95-.73h-1.1a1 1 0 01-.866-1.5l.55-.953a1 1 0 000-1l-.55-.953a1 1 0 01.866-1.5h1.1a1 1 0 00.95-.73l.28-1.06z"
            />
            <circle cx="12" cy="12" r="2.25" strokeWidth={2} />
          </svg>
        </button>
        <button
          onClick={logout}
          className="rounded p-1 text-sidebar-muted hover:bg-sidebar hover:text-sidebar-text"
          title="Sign out"
        >
          <svg
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
            />
          </svg>
        </button>
      </div>

      {/* Create channel modal */}
      {showCreateModal && isAdmin && (
        <CreateChannelModal onClose={() => setShowCreateModal(false)} />
      )}

      {showCreateDmModal && (
        <CreateDmModal onClose={() => setShowCreateDmModal(false)} />
      )}

      {showSettings && (
        <SettingsModal onClose={() => setShowSettings(false)} />
      )}

      {showServer && isAdmin && (
        <ServerModal onClose={() => setShowServer(false)} />
      )}
    </div>
  );
}
