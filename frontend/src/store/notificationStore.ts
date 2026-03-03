import { create } from 'zustand';
import type { ChannelAlertLevel, UnreadInfo } from '../types';
import { readStatusApi } from '../api/readStatus';
import { blocksApi } from '../api/blocks';
import { settingsApi } from '../api/settings';
import { pushApi } from '../api/push';

/** Convert a base64url string to a Uint8Array (needed for VAPID applicationServerKey). */
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; ++i) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

interface NotificationState {
  unreadCounts: Record<string, UnreadInfo>;
  alertCounts: Record<string, number>;
  channelAlertLevels: Record<string, ChannelAlertLevel>;
  mutedChannels: Set<string>;
  blockedUsers: Set<string>;
  notificationKeywords: string[];
  browserNotificationsEnabled: boolean;

  fetchUnreadCounts: () => Promise<void>;
  setUnreadCounts: (counts: UnreadInfo[]) => void;
  incrementUnread: (channelId: string) => void;
  clearUnread: (channelId: string) => void;

  incrementAlert: (channelId: string) => void;
  clearAlert: (channelId: string) => void;
  getEffectiveAlertLevel: (channelId: string, channelType?: 'text' | 'voice' | 'whiteboard' | 'dm') => ChannelAlertLevel;
  shouldAlertForMessage: (args: {
    channelId: string;
    channelType?: 'text' | 'voice' | 'whiteboard' | 'dm';
    content: string;
    myUsername?: string;
  }) => boolean;
  fetchChannelAlertLevels: () => Promise<void>;
  setChannelAlertLevel: (channelId: string, level: ChannelAlertLevel) => void;

  fetchMutedChannels: () => Promise<void>;
  setMutedChannels: (channelIds: string[]) => void;
  muteChannel: (channelId: string) => void;
  unmuteChannel: (channelId: string) => void;

  fetchBlockedUsers: () => Promise<void>;
  setBlockedUsers: (userIds: string[]) => void;
  blockUser: (userId: string) => void;
  unblockUser: (userId: string) => void;

  setNotificationKeywords: (keywords: string[]) => void;

  requestBrowserNotificationPermission: () => void;
  showNotification: (title: string, body: string) => void;

  // Web Push
  pushSubscription: PushSubscription | null;
  registerPushSubscription: () => Promise<void>;
  unregisterPushSubscription: () => Promise<void>;
}

export const useNotificationStore = create<NotificationState>((set, get) => ({
  unreadCounts: {},
  alertCounts: {},
  channelAlertLevels: {},
  mutedChannels: new Set(),
  blockedUsers: new Set(),
  notificationKeywords: [],
  browserNotificationsEnabled: typeof Notification !== 'undefined' && Notification.permission === 'granted',
  pushSubscription: null,

  fetchUnreadCounts: async () => {
    try {
      const response = await readStatusApi.getUnreadCounts();
      const counts: Record<string, UnreadInfo> = {};
      response.unread.forEach((u) => {
        counts[u.channel_id] = u;
      });
      set({ unreadCounts: counts });
    } catch {
      // ignore
    }
  },

  setUnreadCounts: (counts) => {
    const map: Record<string, UnreadInfo> = {};
    counts.forEach((u) => {
      map[u.channel_id] = u;
    });
    set({ unreadCounts: map });
  },

  incrementUnread: (channelId) =>
    set((state) => {
      const existing = state.unreadCounts[channelId] || { channel_id: channelId, count: 0 };
      return {
        unreadCounts: {
          ...state.unreadCounts,
          [channelId]: { ...existing, count: existing.count + 1 },
        },
      };
    }),

  clearUnread: (channelId) =>
    set((state) => {
      const { [channelId]: _, ...rest } = state.unreadCounts;
      return { unreadCounts: rest };
    }),

  incrementAlert: (channelId) =>
    set((state) => ({
      alertCounts: {
        ...state.alertCounts,
        [channelId]: (state.alertCounts[channelId] || 0) + 1,
      },
    })),

  clearAlert: (channelId) =>
    set((state) => {
      const { [channelId]: _, ...rest } = state.alertCounts;
      return { alertCounts: rest };
    }),

  getEffectiveAlertLevel: (channelId, channelType) => {
    if (channelType === 'dm') return 'all';
    const custom = get().channelAlertLevels[channelId];
    return custom || 'mentions';
  },

  shouldAlertForMessage: ({ channelId, channelType, content, myUsername }) => {
    const level = get().getEffectiveAlertLevel(channelId, channelType);
    if (level === 'none') return false;
    if (level === 'all') return true;

    const body = (content || '').toLowerCase();
    const username = (myUsername || '').toLowerCase();
    const mentionedMe = !!username && body.includes(`@${username}`);
    const mentionedEveryone = body.includes('@everyone');

    if (level === 'mentions') {
      return mentionedMe;
    }

    return mentionedMe || mentionedEveryone;
  },

  fetchChannelAlertLevels: async () => {
    try {
      const response = await settingsApi.get();
      const raw = response.settings?.channel_alert_levels;
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<string, ChannelAlertLevel>;
      set({ channelAlertLevels: parsed || {} });
    } catch {
      // ignore
    }
  },

  setChannelAlertLevel: (channelId, level) =>
    set((state) => {
      const updated = {
        ...state.channelAlertLevels,
        [channelId]: level,
      };
      settingsApi.update({ channel_alert_levels: JSON.stringify(updated) }).catch(() => {});
      return { channelAlertLevels: updated };
    }),

  fetchMutedChannels: async () => {
    try {
      const response = await settingsApi.get();
      const muted = response.settings?.muted_channels;
      if (muted) {
        set({ mutedChannels: new Set(JSON.parse(muted)) });
      }
    } catch {
      // ignore
    }
  },

  setMutedChannels: (channelIds) => set({ mutedChannels: new Set(channelIds) }),

  muteChannel: (channelId) =>
    set((state) => {
      const updated = new Set(state.mutedChannels);
      updated.add(channelId);
      settingsApi.muteChannel(channelId).catch(() => {});
      return { mutedChannels: updated };
    }),

  unmuteChannel: (channelId) =>
    set((state) => {
      const updated = new Set(state.mutedChannels);
      updated.delete(channelId);
      settingsApi.unmuteChannel(channelId).catch(() => {});
      return { mutedChannels: updated };
    }),

  fetchBlockedUsers: async () => {
    try {
      const response = await blocksApi.list();
      set({ blockedUsers: new Set(response.blocks.map((b) => b.blocked_id)) });
    } catch {
      // ignore
    }
  },

  setBlockedUsers: (userIds) => set({ blockedUsers: new Set(userIds) }),

  blockUser: (userId) =>
    set((state) => {
      const updated = new Set(state.blockedUsers);
      updated.add(userId);
      blocksApi.block(userId).catch(() => {});
      return { blockedUsers: updated };
    }),

  unblockUser: (userId) =>
    set((state) => {
      const updated = new Set(state.blockedUsers);
      updated.delete(userId);
      blocksApi.unblock(userId).catch(() => {});
      return { blockedUsers: updated };
    }),

  setNotificationKeywords: (keywords) => set({ notificationKeywords: keywords }),

  requestBrowserNotificationPermission: () => {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      Notification.requestPermission().then((permission) => {
        set({ browserNotificationsEnabled: permission === 'granted' });
      });
    }
  },

  showNotification: (title, body) => {
    const state = get();
    if (state.browserNotificationsEnabled && document.hidden) {
      new Notification(title, { body, icon: '/favicon.ico' });
    }
  },

  registerPushSubscription: async () => {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

      // Ask for notification permission if not yet granted
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') return;
      set({ browserNotificationsEnabled: true });

      const reg = await navigator.serviceWorker.ready;

      // Check if already subscribed
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        // Always re-sync with the server in case the DB was reset or
        // the subscription was never persisted successfully.
        const json = existing.toJSON();
        const keys = json.keys as Record<string, string> | undefined;
        await pushApi.subscribe({
          endpoint: existing.endpoint,
          p256dh: keys?.p256dh ?? '',
          auth: keys?.auth ?? '',
        }).catch(() => {});
        set({ pushSubscription: existing });
        return;
      }

      // Fetch VAPID public key from server
      const { vapid_public_key } = await pushApi.getVapidPublicKey();
      const applicationServerKey = urlBase64ToUint8Array(vapid_public_key);

      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey,
      });

      const json = sub.toJSON();
      const keys = json.keys as Record<string, string> | undefined;
      await pushApi.subscribe({
        endpoint: sub.endpoint,
        p256dh: keys?.p256dh ?? '',
        auth: keys?.auth ?? '',
      });

      set({ pushSubscription: sub });
    } catch (e) {
      console.error('[push] registration failed', e);
    }
  },

  unregisterPushSubscription: async () => {
    const { pushSubscription } = get();
    if (!pushSubscription) return;
    try {
      await pushApi.unsubscribe(pushSubscription.endpoint);
      await pushSubscription.unsubscribe();
      set({ pushSubscription: null });
    } catch (e) {
      console.error('[push] unregister failed', e);
    }
  },
}));
