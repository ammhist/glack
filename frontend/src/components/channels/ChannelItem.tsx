import { useCallback, useState } from 'react';
import { useChannelStore } from '../../store/channelStore';
import { usePresenceStore } from '../../store/presenceStore';
import { useAuthStore } from '../../store/authStore';
import { useNotificationStore } from '../../store/notificationStore';
import { dmsApi } from '../../api/dms';
import { UserAvatar } from '../common/UserAvatar';
import type { Channel } from '../../types';
import clsx from 'clsx';
import { ChannelContextMenu } from './ChannelContextMenu';
import { EditChannelModal } from './EditChannelModal';
import { ChannelAlertSettingsModal } from './ChannelAlertSettingsModal';
import { UserActionMenu } from '../common/UserActionMenu';

interface ChannelItemProps {
  channel: Channel;
}

export function ChannelItem({ channel }: ChannelItemProps) {
  const selectedChannelId = useChannelStore((s) => s.selectedChannelId);
  const selectChannel = useChannelStore((s) => s.selectChannel);
  const addChannel = useChannelStore((s) => s.addChannel);
  const currentUser = useAuthStore((s) => s.user);
  const isAdmin = !!currentUser?.is_admin;
  const isDm = channel.type === 'dm';
  const voiceParticipants = usePresenceStore(
    (s) => s.voiceParticipants.get(channel.id),
    (a, b) => {
      if (!a && !b) return true;
      if (!a || !b) return false;
      if (a.length !== b.length) return false;
      return a.every((user, i) => user.id === b[i]?.id);
    }
  ) || [];
  const speakingUsers = usePresenceStore((s) => s.speakingUsers);
  const userVoiceStates = usePresenceStore((s) => s.userVoiceStates);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const isSelected = selectedChannelId === channel.id;
  const unreadCount = useNotificationStore((s) => s.unreadCounts[channel.id]?.count || 0);
  const alertCount = useNotificationStore((s) => s.alertCounts[channel.id] || 0);
  const badgeCount = alertCount > 0 ? alertCount : unreadCount;
  const clearUnread = useNotificationStore((s) => s.clearUnread);
  const clearAlert = useNotificationStore((s) => s.clearAlert);
  const blockUser = useNotificationStore((s) => s.blockUser);
  const hasUnread = unreadCount > 0;
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [participantMenu, setParticipantMenu] = useState<{ x: number; y: number; userId: string } | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAlertSettings, setShowAlertSettings] = useState(false);

  const openDmWithUser = useCallback(async (userId: string) => {
    if (!userId || userId === currentUser?.id) return undefined;

    const existingDm = useChannelStore
      .getState()
      .channels.find((c) => c.type === 'dm' && c.dm_user?.id === userId);

    if (existingDm) {
      selectChannel(existingDm.id);
      return existingDm.id;
    }

    try {
      const response = await dmsApi.create(userId);
      addChannel(response.channel);
      selectChannel(response.channel.id);
      return response.channel.id;
    } catch (error) {
      console.error('Failed to open DM:', error);
      return undefined;
    }
  }, [currentUser?.id, addChannel, selectChannel]);

  const handleCallUser = useCallback(async (userId: string) => {
    const dmId = await openDmWithUser(userId);
    if (dmId) {
      setMyVoiceState({ channelId: dmId });
    }
  }, [openDmWithUser, setMyVoiceState]);

  const handleClick = () => {
    selectChannel(channel.id);
    clearUnread(channel.id);
    clearAlert(channel.id);
  };

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setMenuPos({ x: e.clientX, y: e.clientY });
    },
    []
  );

  const displayName = isDm
    ? (channel.dm_user?.display_name || channel.name)
    : channel.name;

  return (
    <div>
      <button
        onClick={handleClick}
        onContextMenu={handleContextMenu}
        className={clsx(
          'flex w-full items-center gap-2 rounded px-2 py-1 text-left transition',
          isSelected
            ? 'bg-sidebar-active text-white'
            : hasUnread
              ? 'text-white hover:bg-sidebar-hover'
              : 'text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-text'
        )}
      >
        {channel.type === 'text' ? (
          <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M9.243 3.03a1 1 0 01.727 1.213L9.53 6h2.94l.56-2.243a1 1 0 111.94.486L14.53 6H17a1 1 0 110 2h-2.97l-1 4H15a1 1 0 110 2h-2.47l-.56 2.242a1 1 0 11-1.94-.485L10.47 14H7.53l-.56 2.242a1 1 0 11-1.94-.485L5.47 14H3a1 1 0 110-2h2.97l1-4H5a1 1 0 110-2h2.47l.56-2.243a1 1 0 011.213-.727zM9.03 8l-1 4h2.94l1-4H9.03z"
              clipRule="evenodd"
            />
          </svg>
        ) : channel.type === 'voice' ? (
          <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
            <path d="M15 8a3 3 0 00-3-3H6a3 3 0 000 6h1v1.5a.5.5 0 00.8.4L10.667 11H12a3 3 0 003-3z" />
            <path d="M16 6.2a.8.8 0 011.094.294A5.972 5.972 0 0118 10a5.97 5.97 0 01-.906 3.506.8.8 0 11-1.388-.794A4.37 4.37 0 0016.4 10c0-.97-.252-1.881-.694-2.712A.8.8 0 0116 6.2z" />
          </svg>
        ) : channel.type === 'whiteboard' ? (
          <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 20 20">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.586 3.586a2 2 0 112.828 2.828l-8.793 8.793-3.536.707.707-3.536 8.793-8.793z" />
          </svg>
        ) : (
          <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
            <path d="M10 2a4 4 0 100 8 4 4 0 000-8zM4 14a6 6 0 1112 0v1a1 1 0 01-1 1H5a1 1 0 01-1-1v-1z" />
          </svg>
        )}
        <span className="truncate">{displayName}</span>
        {badgeCount > 0 && (
          <span className="ml-auto rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>

      {menuPos && (
        <ChannelContextMenu
          x={menuPos.x}
          y={menuPos.y}
          onClose={() => setMenuPos(null)}
          onCallUser={isDm && channel.dm_user?.id ? async () => {
            setMenuPos(null);
            await handleCallUser(channel.dm_user.id);
          } : undefined}
          onAlertSettings={() => {
            setMenuPos(null);
            setShowAlertSettings(true);
          }}
          canEdit={isAdmin && !isDm}
          onEdit={() => {
            setMenuPos(null);
            setShowEditModal(true);
          }}
        />
      )}

      {showEditModal && (
        <EditChannelModal
          channel={channel}
          onClose={() => setShowEditModal(false)}
        />
      )}

      {showAlertSettings && (
        <ChannelAlertSettingsModal
          channel={channel}
          onClose={() => setShowAlertSettings(false)}
        />
      )}

      {participantMenu && (
        <UserActionMenu
          x={participantMenu.x}
          y={participantMenu.y}
          onClose={() => setParticipantMenu(null)}
          onMessageUser={async () => {
            const userId = participantMenu.userId;
            setParticipantMenu(null);
            await openDmWithUser(userId);
          }}
          onCallUser={async () => {
            const userId = participantMenu.userId;
            setParticipantMenu(null);
            await handleCallUser(userId);
          }}
          onBlockUser={() => {
            const userId = participantMenu.userId;
            setParticipantMenu(null);
            blockUser(userId);
          }}
        />
      )}

      {/* Voice channel participants */}
      {channel.type === 'voice' && voiceParticipants.length > 0 && (
        <div className="ml-6 mt-0.5 space-y-0.5">
          {voiceParticipants.map((user) => {
            const isSpeaking = speakingUsers.has(user.id);
            const voiceState = userVoiceStates.get(user.id);
            const isMuted = !!voiceState?.isMuted;
            const isDeafened = !!voiceState?.isDeafened;
            return (
              <div
                key={user.id}
                className={clsx(
                  'flex items-center gap-2 rounded px-2 py-0.5 text-sm transition-colors',
                  (isMuted || isDeafened) && 'bg-red-500/10 text-red-200',
                  isSpeaking
                    ? 'bg-blue-500/15 text-blue-200'
                    : 'text-sidebar-muted hover:bg-sidebar-hover/40'
                )}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setParticipantMenu({ x: e.clientX, y: e.clientY, userId: user.id });
                }}
              >
                <svg
                  className={clsx(
                    'h-3.5 w-3.5 shrink-0 transition-colors',
                    isMuted || isDeafened
                      ? 'text-red-300'
                      : isSpeaking
                        ? 'text-blue-300'
                        : 'text-sidebar-muted'
                  )}
                  fill="currentColor"
                  viewBox="0 0 20 20"
                >
                  {isMuted || isDeafened ? (
                    <>
                      <path d="M10 2a3 3 0 00-3 3v5a3 3 0 106 0V5a3 3 0 00-3-3z" />
                      <path d="M5 9a1 1 0 112 0 3 3 0 006 0 1 1 0 112 0 5 5 0 01-4 4.9V16h2a1 1 0 110 2H7a1 1 0 010-2h2v-2.1A5 5 0 015 9z" />
                      <path d="M4.293 4.293a1 1 0 011.414 0L16 14.586a1 1 0 01-1.414 1.414L4.293 5.707a1 1 0 010-1.414z" />
                    </>
                  ) : (
                    <>
                      <path d="M10 2a3 3 0 00-3 3v5a3 3 0 106 0V5a3 3 0 00-3-3z" />
                      <path d="M5 9a1 1 0 112 0 3 3 0 006 0 1 1 0 112 0 5 5 0 01-4 4.9V16h2a1 1 0 110 2H7a1 1 0 010-2h2v-2.1A5 5 0 015 9z" />
                    </>
                  )}
                </svg>
                <div className="relative">
                  {isSpeaking && (
                    <div className="absolute inset-0 rounded-full border-2 border-blue-400 animate-pulse" />
                  )}
                  <UserAvatar avatarUrl={user.avatar_url} displayName={user.display_name} size="xs" />
                </div>
                <span className="truncate">{user.display_name}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
