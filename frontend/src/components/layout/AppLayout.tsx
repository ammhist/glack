import { useCallback, useEffect, useRef, useState } from 'react';
import { Sidebar } from './Sidebar';
import { ChatArea } from '../chat/ChatArea';
import { useChannelStore } from '../../store/channelStore';
import { useWebSocket } from '../../hooks/useWebSocket';
import { VoiceConnectionBar } from '../voice/VoiceConnectionBar';
import { VoiceRoom } from '../voice/VoiceRoom';
import { WhiteboardRoom } from '../whiteboard/WhiteboardRoom';
import { MemberListPanel } from './MemberListPanel';
import { usePresenceStore } from '../../store/presenceStore';
import { useNotificationStore } from '../../store/notificationStore';
import { useEmojiStore } from '../../store/emojiStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useRolesStore } from '../../store/rolesStore';
import { useCallStore } from '../../store/callStore';
import { IncomingCallModal } from '../voice/IncomingCallModal';
import { usersApi } from '../../api/users';

export function AppLayout() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileMembersOpen, setMobileMembersOpen] = useState(false);
  const didInitFetchRef = useRef(false);
  const channels = useChannelStore((s) => s.channels);
  const selectedChannelId = useChannelStore((s) => s.selectedChannelId);
  const selectedChannel = channels.find((c) => c.id === selectedChannelId);
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const fetchUnreadCounts = useNotificationStore((s) => s.fetchUnreadCounts);
  const fetchMutedChannels = useNotificationStore((s) => s.fetchMutedChannels);
  const fetchBlockedUsers = useNotificationStore((s) => s.fetchBlockedUsers);
  const fetchChannelAlertLevels = useNotificationStore((s) => s.fetchChannelAlertLevels);
  const fetchEmoji = useEmojiStore((s) => s.fetchEmoji);
  const fetchSettings = useSettingsStore((s) => s.fetchSettings);
  const setUserRoles = useRolesStore((s) => s.setUserRoles);
  const audioInputDeviceId = useSettingsStore((s) => s.audioInputDeviceId);
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId);
  const clearUnread = useNotificationStore((s) => s.clearUnread);
  const clearAlert = useNotificationStore((s) => s.clearAlert);
  const callDeclined = useCallStore((s) => s.callDeclined);
  const setCallDeclined = useCallStore((s) => s.setCallDeclined);

  // Auto-hide "call declined" toast after 4 s
  useEffect(() => {
    if (!callDeclined) return;
    const id = window.setTimeout(() => setCallDeclined(false), 4000);
    return () => clearTimeout(id);
  }, [callDeclined, setCallDeclined]);

  // Initialize WebSocket connection
  useWebSocket();

  useEffect(() => {
    if (didInitFetchRef.current) return;
    didInitFetchRef.current = true;

    useChannelStore.getState().fetchChannels().catch((error) => {
      console.error('Initial channel fetch failed:', error);
    });

    fetchUnreadCounts().catch(() => {});
    fetchMutedChannels().catch(() => {});
    fetchBlockedUsers().catch(() => {});
    fetchChannelAlertLevels().catch(() => {});
    fetchEmoji().catch(() => {});
    fetchSettings().catch(() => {});

    // Seed userRolesMap from the users list (roles embedded per user)
    usersApi.list().then((r) => {
      (r.users || []).forEach((u) => {
        if (u.roles) {
          setUserRoles(u.id, u.roles);
        }
      });
    }).catch(() => {});
  }, [setUserRoles]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      fetchUnreadCounts().catch(() => {});
    }, 3000);

    return () => {
      clearInterval(timer);
    };
  }, [fetchUnreadCounts]);

  useEffect(() => {
    if (selectedChannelId) {
      setMobileSidebarOpen(false);
      setMobileMembersOpen(false);
      clearUnread(selectedChannelId);
      clearAlert(selectedChannelId);
    }
  }, [selectedChannelId]);

  const connectedVoiceChannel =
    myVoiceState.channelId
      ? channels.find(
          (c) => c.id === myVoiceState.channelId && (c.type === 'voice' || c.type === 'dm')
        )
      : undefined;

  const selectedVoiceChannel =
    selectedChannel?.type === 'voice' ? selectedChannel : undefined;

  const selectedDmCallChannel =
    selectedChannel?.type === 'dm' && myVoiceState.channelId === selectedChannel.id
      ? selectedChannel
      : undefined;

  // Swipe gesture to open/close sidebar on mobile
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, []);

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    const start = touchStartRef.current;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;
    touchStartRef.current = null;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    // Only trigger if horizontal swipe is dominant and long enough
    if (Math.abs(dx) < 60 || Math.abs(dy) > Math.abs(dx)) return;

    if (dx > 0) {
      // Swipe right: close members OR open sidebar
      if (mobileMembersOpen) {
        setMobileMembersOpen(false);
      } else if (!mobileSidebarOpen) {
        const active = document.activeElement;
        if (active instanceof HTMLElement) {
          active.blur();
        }
        setMobileSidebarOpen(true);
      }
    } else {
      // Swipe left: close sidebar OR open members
      if (mobileSidebarOpen) {
        setMobileSidebarOpen(false);
      } else if (!mobileMembersOpen) {
        setMobileMembersOpen(true);
      }
    }
  }, [mobileSidebarOpen, mobileMembersOpen]);

  const openMobileSidebar = useCallback(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) {
      active.blur();
    }
    setMobileMembersOpen(false);
    setMobileSidebarOpen(true);
  }, []);

  const openMobileMembers = useCallback(() => {
    setMobileSidebarOpen(false);
    setMobileMembersOpen(true);
  }, []);

  const [dmCallShowChat, setDmCallShowChat] = useState(false);

  // Reset to call view whenever the active DM call changes
  useEffect(() => {
    setDmCallShowChat(false);
  }, [myVoiceState.channelId]);

  const hostedVoiceChannel = selectedVoiceChannel || selectedDmCallChannel || connectedVoiceChannel;
  const inDmCallView =
    !!hostedVoiceChannel &&
    selectedChannel?.type === 'dm' &&
    myVoiceState.channelId === selectedChannelId &&
    !dmCallShowChat;
  const showVoiceRoom =
    !!hostedVoiceChannel &&
    (selectedChannel?.type === 'voice' || inDmCallView) &&
    selectedChannelId === hostedVoiceChannel.id;
  const showWhiteboard = selectedChannel?.type === 'whiteboard';


  return (
    <div
      className="flex h-[100dvh] w-full overflow-hidden"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Incoming call modal (portal-like, always on top) */}
      <IncomingCallModal />

      {/* Call declined toast */}
      {callDeclined && (
        <div className="fixed bottom-6 left-1/2 z-[9998] -translate-x-1/2 rounded-xl bg-gray-800 px-5 py-3 text-sm text-white shadow-xl animate-fade-in">
          📵 Call declined
        </div>
      )}
      {/* Desktop sidebar */}
      <div className="hidden md:flex">
        <Sidebar />
      </div>

      {/* Mobile sidebar backdrop */}
      {mobileSidebarOpen && (
        <button
          className="fixed inset-0 z-30 bg-black/50 animate-fade-in xl:hidden"
          onClick={() => setMobileSidebarOpen(false)}
          aria-label="Close sidebar"
        />
      )}

      {/* Mobile members backdrop */}
      {mobileMembersOpen && (
        <button
          className="fixed inset-0 z-30 bg-black/50 animate-fade-in xl:hidden"
          onClick={() => setMobileMembersOpen(false)}
          aria-label="Close members"
        />
      )}

      {/* Mobile sidebar drawer */}
      <div
        className={`fixed inset-y-0 left-0 z-40 h-[100dvh] transform transition-transform duration-200 md:hidden ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Sidebar />
      </div>

      {/* Main content */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden pt-12 md:pt-0">
          <div
            className="fixed left-0 right-0 top-0 z-20 flex h-12 shrink-0 items-center justify-between border-b border-channel-border bg-sidebar px-2 md:hidden"
          >
            <button
              onClick={openMobileSidebar}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-sidebar-text active:bg-sidebar-hover"
              aria-label="Open sidebar"
            >
              <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M4 6h16M4 12h16M4 18h16"
                />
              </svg>
            </button>
            <div className="truncate text-sm font-semibold text-sidebar-text">
              {selectedChannel
                ? selectedChannel.type === 'dm'
                  ? `@ ${selectedChannel.dm_user?.display_name || selectedChannel.name}`
                  : selectedChannel.type === 'whiteboard'
                    ? selectedChannel.name
                    : `# ${selectedChannel.name}`
                : 'Glack'}
            </div>
            <div className="flex items-center">
              {selectedChannel?.type === 'dm' && (
                <button
                  type="button"
                  onClick={() => {
                    if (myVoiceState.channelId === selectedChannel.id) return;
                    setMyVoiceState({ channelId: selectedChannel.id });
                  }}
                  className="flex h-11 min-w-[44px] items-center justify-center rounded-lg px-2 text-xs text-sidebar-text active:bg-sidebar-hover"
                  title="Start private call"
                >
                  {myVoiceState.channelId === selectedChannel.id ? 'In call' : 'Call'}
                </button>
              )}
              <button
                type="button"
                onClick={openMobileMembers}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-sidebar-text active:bg-sidebar-hover xl:hidden"
                aria-label="Show members"
              >
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                </svg>
              </button>
            </div>
          </div>

          {!showVoiceRoom && !showWhiteboard && <ChatArea />}

          {showWhiteboard && selectedChannel && (
            <WhiteboardRoom key={selectedChannel.id} channel={selectedChannel} />
          )}

          {hostedVoiceChannel && (
            <div className={showVoiceRoom ? 'flex flex-1 flex-col' : 'hidden'}>
              <VoiceRoom
                key={hostedVoiceChannel.id}
                channel={hostedVoiceChannel}
                audioInputDeviceId={audioInputDeviceId}
                audioOutputDeviceId={audioOutputDeviceId}
                onShowChat={hostedVoiceChannel.type === 'dm' ? () => setDmCallShowChat(true) : undefined}
              />
            </div>
          )}

          {/* Voice connection bar */}
          {myVoiceState.channelId && !showVoiceRoom && (
            <VoiceConnectionBar
              onReturnToCall={
                selectedChannel?.type === 'dm' &&
                myVoiceState.channelId === selectedChannelId &&
                dmCallShowChat
                  ? () => setDmCallShowChat(false)
                  : undefined
              }
            />
          )}
        </div>

        <MemberListPanel mobileOpen={mobileMembersOpen} onClose={() => setMobileMembersOpen(false)} />
      </div>
    </div>
  );
}
