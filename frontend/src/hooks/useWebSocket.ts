import { useEffect, useRef, useCallback } from 'react';
import { useAuthStore } from '../store/authStore';
import { useMessageStore } from '../store/messageStore';
import { useChannelStore } from '../store/channelStore';
import { usePresenceStore } from '../store/presenceStore';
import { useEmojiStore } from '../store/emojiStore';
import { useNotificationStore } from '../store/notificationStore';
import { useWhiteboardStore } from '../store/whiteboardStore';
import { useRolesStore } from '../store/rolesStore';
import { useCallStore } from '../store/callStore';
import type { WSMessage, Message, Channel, TypingUser, User, CustomEmoji, Reaction, Role } from '../types';

const getWsUrl = () => {
  if (import.meta.env.VITE_WS_URL) {
    return `${import.meta.env.VITE_WS_URL}/ws`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
};

const WS_URL = getWsUrl();

let sharedWs: WebSocket | null = null;
let reconnectTimeout: number | null = null;
let consumerCount = 0;
let intentionalClose = false;
let lastToken: string | null = null;
let lastIsAuthenticated = false;
const subscribedChannels = new Set<string>();
let pendingVoiceAction:
  | { type: 'voice_join'; channel_id: string }
  | { type: 'voice_leave' }
  | null = null;

const flushSubscriptions = () => {
  if (!sharedWs || sharedWs.readyState !== WebSocket.OPEN) return;
  subscribedChannels.forEach((channelId) => {
    sharedWs?.send(
      JSON.stringify({ type: 'channel_subscribe', channel_id: channelId })
    );
  });
};

const flushPendingVoiceAction = () => {
  if (!sharedWs || sharedWs.readyState !== WebSocket.OPEN || !pendingVoiceAction) {
    return;
  }

  sharedWs.send(JSON.stringify(pendingVoiceAction));
  pendingVoiceAction = null;
};

const connectShared = () => {
  if (!lastToken || !lastIsAuthenticated) return;
  if (
    sharedWs &&
    (sharedWs.readyState === WebSocket.OPEN ||
      sharedWs.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  const ws = new WebSocket(`${WS_URL}?token=${lastToken}`);
  sharedWs = ws;

  ws.onopen = () => {
    console.log('WebSocket connected');
    flushSubscriptions();
    flushPendingVoiceAction();
  };

  ws.onmessage = (event) => {
    const data: WSMessage = JSON.parse(event.data);

    switch (data.type) {
      case 'ready': {
        console.log('WebSocket ready');
        const readyPayload = data as unknown as {
          voice_states?: Array<{ channel_id?: string; user?: User }>;
          online_user_ids?: string[];
          roles?: Role[];
        };

        if (Array.isArray(readyPayload.voice_states)) {
          const presence = usePresenceStore.getState();
          presence.clearVoiceParticipants();

          readyPayload.voice_states.forEach((voiceState) => {
            if (voiceState?.channel_id && voiceState?.user) {
              presence.addVoiceParticipant(voiceState.channel_id, voiceState.user);
            }
          });
        }

        if (Array.isArray(readyPayload.online_user_ids)) {
          usePresenceStore.getState().setOnlineUsers(readyPayload.online_user_ids);
        }

        if (Array.isArray(readyPayload.roles)) {
          useRolesStore.getState().setRoles(readyPayload.roles);
        }

        flushSubscriptions();
        flushPendingVoiceAction();

        // Re-fetch messages for channels we were already subscribed to so that
        // any messages that arrived while the WebSocket was disconnected (e.g.
        // app was backgrounded) become visible without a full page refresh.
        if (subscribedChannels.size > 0) {
          subscribedChannels.forEach((channelId) => {
            useMessageStore.getState().fetchMessages(channelId).catch(() => {});
          });
        }
        break;
      }

      case 'message_create': {
        const message = data.message as Message;
        useMessageStore.getState().addMessage(message);

        // Notification logic
        const currentUser = useAuthStore.getState().user;
        const notifStore = useNotificationStore.getState();
        const selectedChannelId = useChannelStore.getState().selectedChannelId;
        const channels = useChannelStore.getState().channels;
        const channelType = channels.find((c) => c.id === message.channel_id)?.type;

        if (message.user_id !== currentUser?.id) {
          const isMuted = notifStore.mutedChannels.has(message.channel_id);
          const isBlocked = notifStore.blockedUsers.has(message.user_id);

          if (!isMuted && !isBlocked) {
            // Only count as unread if not viewing that channel
            if (selectedChannelId !== message.channel_id) {
              notifStore.incrementUnread(message.channel_id);

              const shouldAlert = notifStore.shouldAlertForMessage({
                channelId: message.channel_id,
                channelType,
                content: message.content,
                myUsername: currentUser?.username,
              });
              if (shouldAlert) {
                notifStore.incrementAlert(message.channel_id);
              }
            }

            const isMentioned = notifStore.shouldAlertForMessage({
              channelId: message.channel_id,
              channelType,
              content: message.content,
              myUsername: currentUser?.username,
            });
            const hasKeyword = notifStore.notificationKeywords.some(
              (kw) => message.content.toLowerCase().includes(kw.toLowerCase())
            );

            if ((isMentioned || hasKeyword) && document.hidden) {
              const senderName = message.user?.display_name || 'Someone';
              notifStore.showNotification(
                senderName,
                message.content.substring(0, 100)
              );
            }
          }
        }
        break;
      }

      case 'message_update':
        useMessageStore.getState().updateMessage(data.message as Message);
        break;

      case 'message_delete':
        useMessageStore.getState().removeMessage(
          data.channel_id as string,
          data.message_id as string
        );
        break;

      case 'reaction_add': {
        const reaction: Reaction = {
          id: '',
          message_id: data.message_id as string,
          user_id: data.user_id as string,
          emoji: data.emoji as string,
          created_at: new Date().toISOString(),
        };
        useMessageStore.getState().addReaction(
          data.message_id as string,
          data.channel_id as string,
          reaction,
          data.user as User
        );
        break;
      }

      case 'reaction_remove':
        useMessageStore.getState().removeReaction(
          data.message_id as string,
          data.channel_id as string,
          data.emoji as string,
          data.user_id as string
        );
        break;

      case 'pin_add':
      case 'pin_remove':
        // These are handled by components that listen for pin changes
        break;

      case 'emoji_create':
        useEmojiStore.getState().addEmoji(data.emoji as CustomEmoji);
        break;

      case 'emoji_delete':
        useEmojiStore.getState().removeEmoji(data.emoji_id as string);
        break;

      case 'channel_create':
        useChannelStore.getState().addChannel(data.channel as Channel);
        break;

      case 'channel_update':
        useChannelStore.getState().updateChannel(data.channel as Channel);
        break;

      case 'channel_delete':
        useChannelStore.getState().removeChannel(data.channel_id as string);
        break;

      case 'presence_update':
        if (data.status === 'online') {
          usePresenceStore.getState().setUserOnline(data.user_id as string);
        } else {
          usePresenceStore.getState().setUserOffline(data.user_id as string);
        }
        break;

      case 'typing_start':
        usePresenceStore.getState().addTypingUser(data.channel_id as string, {
          user_id: data.user_id as string,
          user: data.user as TypingUser['user'],
          channel_id: data.channel_id as string,
          timestamp: Date.now(),
        });
        break;

      case 'typing_stop':
        usePresenceStore
          .getState()
          .removeTypingUser(data.channel_id as string, data.user_id as string);
        break;

      case 'voice_state_update':
        if (Object.prototype.hasOwnProperty.call(data, 'is_muted') ||
            Object.prototype.hasOwnProperty.call(data, 'is_deafened') ||
            Object.prototype.hasOwnProperty.call(data, 'is_screen_sharing')) {
          usePresenceStore.getState().setUserVoiceState(data.user_id as string, {
            isMuted: !!data.is_muted,
            isDeafened: !!data.is_deafened,
            isScreenSharing: !!data.is_screen_sharing,
          });
        }

        if (Object.prototype.hasOwnProperty.call(data, 'channel_id')) {
          if (data.channel_id) {
            usePresenceStore
              .getState()
              .removeVoiceParticipant('', data.user_id as string);
            usePresenceStore
              .getState()
              .addVoiceParticipant(data.channel_id as string, data.user as User);
          } else {
            usePresenceStore
              .getState()
              .removeVoiceParticipant('', data.user_id as string);
            usePresenceStore.getState().clearUserVoiceState(data.user_id as string);
          }
        }
        break;

      case 'whiteboard_update': {
        const wbStore = useWhiteboardStore.getState();
        const currentUserId = useAuthStore.getState().user?.id;
        // Ignore our own updates (we already applied them locally)
        if (data.user_id === currentUserId) break;
        
        const channelId = String(data.channel_id);
        // Get the editor for the specific channel
        const editor = wbStore.getEditor(channelId);
        
        if (editor) {
          try {
            // changes is sent as a JSON string to avoid Erlang jiffy mangling
            const changes = typeof data.changes === 'string'
              ? JSON.parse(data.changes)
              : data.changes;
            editor.store.mergeRemoteChanges(() => {
              const toAdd = Object.values(changes.added || {});
              if (toAdd.length > 0) {
                editor.store.put(toAdd as any[]);
              }
              const toUpdate = Object.values(changes.updated || {});
              if (toUpdate.length > 0) {
                editor.store.put(toUpdate as any[]);
              }
              const toRemove = Object.keys(changes.removed || {});
              if (toRemove.length > 0) {
                editor.store.remove(toRemove as any[]);
              }
            });
          } catch (e) {
            console.error('Failed to apply whiteboard update:', e);
          }
        }
        break;
      }

      case 'role_create':
        useRolesStore.getState().addRole(data.role as Role);
        break;

      case 'role_update':
        useRolesStore.getState().updateRole(data.role as Role);
        break;

      case 'role_delete':
        useRolesStore.getState().removeRole(data.role_id as string);
        break;

      case 'role_member_add':
        useRolesStore.getState().addUserRole(data.user_id as string, data.role as Role);
        break;

      case 'role_member_remove':
        useRolesStore.getState().removeUserRole(data.user_id as string, data.role_id as string);
        break;

      case 'call_incoming': {
        const caller = data.caller as User;
        const channelId = data.channel_id as string;
        const myId = useAuthStore.getState().user?.id;
        // Don't ring if we're the caller or already in a call on that channel
        if (caller?.id !== myId) {
          useCallStore.getState().setIncomingCall({ channelId, caller });
          // Browser notification (works even when tab is in background)
          useNotificationStore.getState().showNotification(
            `📞 ${caller?.display_name || 'Someone'} is calling…`,
            'Tap to open Glack and answer'
          );
        }
        break;
      }

      case 'call_ended': {
        // The caller hung up — dismiss the modal if it's for this channel
        const { incomingCall } = useCallStore.getState();
        if (!incomingCall || incomingCall.channelId === (data.channel_id as string)) {
          useCallStore.getState().clearIncomingCall();
        }
        break;
      }

      case 'call_declined': {
        // The callee declined — show the in-app toast
        useCallStore.getState().setCallDeclined(true);
        break;
      }

      case 'kicked':
        alert('You have been kicked from the server.');
        window.location.reload();
        break;

      case 'user_update':
        // No-op: member list components re-fetch on demand
        break;

      case 'pong':
        break;
    }
  };

  ws.onclose = () => {
    console.log('WebSocket disconnected');
    sharedWs = null;

    if (!intentionalClose && consumerCount > 0) {
      reconnectTimeout = window.setTimeout(() => {
        connectShared();
      }, 3000);
    }
  };

  ws.onerror = (error) => {
    console.error('WebSocket error:', error);
  };
};

// Reconnect immediately when the app comes back to the foreground (e.g. mobile browser).
// Background tabs get their timers throttled/killed, so the normal 3 s reconnect
// may never fire while suspended.  visibilitychange always fires on resume.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && consumerCount > 0) {
      if (
        !sharedWs ||
        sharedWs.readyState === WebSocket.CLOSED ||
        sharedWs.readyState === WebSocket.CLOSING
      ) {
        if (reconnectTimeout) {
          clearTimeout(reconnectTimeout);
          reconnectTimeout = null;
        }
        connectShared();
      }
    }
  });
}

export function useWebSocket() {
  const heartbeatRef = useRef<number | null>(null);
  const token = useAuthStore((s) => s.token);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    lastToken = token;
    lastIsAuthenticated = isAuthenticated;

    consumerCount += 1;
    intentionalClose = false;
    connectShared();

    // Heartbeat
    heartbeatRef.current = window.setInterval(() => {
      if (sharedWs?.readyState === WebSocket.OPEN) {
        sharedWs.send(JSON.stringify({ type: 'ping' }));
      }
    }, 30000);

    return () => {
      if (heartbeatRef.current) {
        clearInterval(heartbeatRef.current);
      }

      consumerCount = Math.max(consumerCount - 1, 0);
      if (consumerCount === 0) {
        intentionalClose = true;
        if (reconnectTimeout) {
          clearTimeout(reconnectTimeout);
          reconnectTimeout = null;
        }
        if (sharedWs) {
          sharedWs.close();
          sharedWs = null;
        }
        subscribedChannels.clear();
        pendingVoiceAction = null;
      }
    };
  }, [token, isAuthenticated]);

  const send = useCallback((message: object) => {
    if (sharedWs?.readyState === WebSocket.OPEN) {
      sharedWs.send(JSON.stringify(message));
    }
  }, []);

  const subscribeChannel = useCallback(
    (channelId: string) => {
      subscribedChannels.add(channelId);
      if (sharedWs?.readyState === WebSocket.OPEN) {
        sharedWs.send(
          JSON.stringify({ type: 'channel_subscribe', channel_id: channelId })
        );
      }
    },
    []
  );

  const unsubscribeChannel = useCallback(
    (channelId: string) => {
      subscribedChannels.delete(channelId);
      if (sharedWs?.readyState === WebSocket.OPEN) {
        sharedWs.send(
          JSON.stringify({ type: 'channel_unsubscribe', channel_id: channelId })
        );
      }
    },
    []
  );

  const sendTypingStart = useCallback(
    (channelId: string) => {
      send({ type: 'typing_start', channel_id: channelId });
    },
    [send]
  );

  const sendTypingStop = useCallback(
    (channelId: string) => {
      send({ type: 'typing_stop', channel_id: channelId });
    },
    [send]
  );

  const joinVoice = useCallback(
    (channelId: string) => {
      pendingVoiceAction = { type: 'voice_join', channel_id: channelId };
      if (sharedWs?.readyState === WebSocket.OPEN) {
        flushPendingVoiceAction();
      } else {
        connectShared();
      }
    },
    []
  );

  const leaveVoice = useCallback(() => {
    pendingVoiceAction = { type: 'voice_leave' };
    if (sharedWs?.readyState === WebSocket.OPEN) {
      flushPendingVoiceAction();
    } else {
      connectShared();
    }
  }, []);

  const sendVoiceStateUpdate = useCallback(
    (state: { isMuted: boolean; isDeafened: boolean; isScreenSharing?: boolean }) => {
      send({
        type: 'voice_state_update',
        is_muted: state.isMuted,
        is_deafened: state.isDeafened,
        is_screen_sharing: !!state.isScreenSharing,
      });
    },
    [send]
  );

  const sendReactionAdd = useCallback(
    (messageId: string, emoji: string) => {
      send({ type: 'reaction_add', message_id: messageId, emoji });
    },
    [send]
  );

  const sendReactionRemove = useCallback(
    (messageId: string, emoji: string) => {
      send({ type: 'reaction_remove', message_id: messageId, emoji });
    },
    [send]
  );

  const sendMarkRead = useCallback(
    (channelId: string, messageId: string) => {
      send({ type: 'mark_read', channel_id: channelId, message_id: messageId });
    },
    [send]
  );

  return {
    send,
    subscribeChannel,
    unsubscribeChannel,
    sendTypingStart,
    sendTypingStop,
    joinVoice,
    leaveVoice,
    sendVoiceStateUpdate,
    sendReactionAdd,
    sendReactionRemove,
    sendMarkRead,
  };
}
