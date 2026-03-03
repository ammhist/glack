import { create } from 'zustand';
import type { TypingUser, User } from '../types';

interface VoiceState {
  channelId: string | null;
  isMuted: boolean;
  isDeafened: boolean;
  isScreenSharing: boolean;
}

interface PresenceState {
  onlineUsers: Set<string>;
  typingUsers: Map<string, TypingUser[]>; // channelId -> typing users
  voiceParticipants: Map<string, User[]>; // channelId -> participants
  speakingUsers: Set<string>; // user IDs currently speaking
  userVoiceStates: Map<string, VoiceState>; // userId -> voice state flags
  myVoiceState: VoiceState;
  userCache: Map<string, User>; // userId -> User for profiles/mentions

  setUserOnline: (userId: string) => void;
  setUserOffline: (userId: string) => void;
  setOnlineUsers: (userIds: string[]) => void;

  addTypingUser: (channelId: string, user: TypingUser) => void;
  removeTypingUser: (channelId: string, userId: string) => void;
  getTypingUsers: (channelId: string) => TypingUser[];

  setVoiceParticipants: (channelId: string, users: User[]) => void;
  clearVoiceParticipants: () => void;
  addVoiceParticipant: (channelId: string, user: User) => void;
  removeVoiceParticipant: (channelId: string, userId: string) => void;

  setUserSpeaking: (userId: string, isSpeaking: boolean) => void;
  setUserVoiceState: (userId: string, state: Partial<VoiceState>) => void;
  clearUserVoiceState: (userId: string) => void;

  setMyVoiceState: (state: Partial<VoiceState>) => void;
  leaveVoice: () => void;

  setUserCache: (users: User[]) => void;
  getUserFromCache: (userId: string) => User | undefined;
  addUserToCache: (user: User) => void;
}

export const usePresenceStore = create<PresenceState>((set, get) => ({
  onlineUsers: new Set(),
  typingUsers: new Map(),
  voiceParticipants: new Map(),
  speakingUsers: new Set(),
  userVoiceStates: new Map(),
  userCache: new Map(),
  myVoiceState: {
    channelId: null,
    isMuted: false,
    isDeafened: false,
    isScreenSharing: false,
  },

  setUserOnline: (userId) =>
    set((state) => ({
      onlineUsers: new Set([...state.onlineUsers, userId]),
    })),

  setUserOffline: (userId) =>
    set((state) => {
      const newSet = new Set(state.onlineUsers);
      newSet.delete(userId);
      return { onlineUsers: newSet };
    }),

  setOnlineUsers: (userIds) =>
    set({ onlineUsers: new Set(userIds) }),

  addTypingUser: (channelId, user) =>
    set((state) => {
      const map = new Map(state.typingUsers);
      const users = map.get(channelId) || [];
      // Remove existing entry for same user
      const filtered = users.filter((u) => u.user_id !== user.user_id);
      map.set(channelId, [...filtered, user]);
      return { typingUsers: map };
    }),

  removeTypingUser: (channelId, userId) =>
    set((state) => {
      const map = new Map(state.typingUsers);
      const users = map.get(channelId) || [];
      map.set(
        channelId,
        users.filter((u) => u.user_id !== userId)
      );
      return { typingUsers: map };
    }),

  getTypingUsers: (channelId) => get().typingUsers.get(channelId) || [],

  setVoiceParticipants: (channelId, users) =>
    set((state) => {
      const map = new Map(state.voiceParticipants);
      map.set(channelId, users);
      return { voiceParticipants: map };
    }),

  clearVoiceParticipants: () =>
    set({ voiceParticipants: new Map(), userVoiceStates: new Map() }),

  addVoiceParticipant: (channelId, user) =>
    set((state) => {
      if (!user?.id) {
        return state;
      }

      const map = new Map(state.voiceParticipants);
      const users = map.get(channelId) || [];
      if (!users.some((u) => u.id === user.id)) {
        map.set(channelId, [...users, user]);
      }
      return { voiceParticipants: map };
    }),

  removeVoiceParticipant: (channelId, userId) =>
    set((state) => {
      const map = new Map(state.voiceParticipants);
      const voiceStates = new Map(state.userVoiceStates);
      if (channelId) {
        // Remove from specific channel
        const users = map.get(channelId) || [];
        map.set(
          channelId,
          users.filter((u) => u.id !== userId)
        );
        const stillInVoice = [...map.values()].some((arr) => arr.some((u) => u.id === userId));
        if (!stillInVoice) {
          voiceStates.delete(userId);
        }
      } else {
        // Remove from all channels
        map.forEach((users, cid) => {
          map.set(
            cid,
            users.filter((u) => u.id !== userId)
          );
        });
        voiceStates.delete(userId);
      }
      return { voiceParticipants: map, userVoiceStates: voiceStates };
    }),

  setUserSpeaking: (userId, isSpeaking) =>
    set((state) => {
      const newSet = new Set(state.speakingUsers);
      if (isSpeaking) {
        newSet.add(userId);
      } else {
        newSet.delete(userId);
      }
      return { speakingUsers: newSet };
    }),

  setUserVoiceState: (userId, newState) =>
    set((state) => {
      const map = new Map(state.userVoiceStates);
      const prev = map.get(userId) || {
        channelId: null,
        isMuted: false,
        isDeafened: false,
        isScreenSharing: false,
      };
      map.set(userId, { ...prev, ...newState });
      return { userVoiceStates: map };
    }),

  clearUserVoiceState: (userId) =>
    set((state) => {
      const map = new Map(state.userVoiceStates);
      map.delete(userId);
      return { userVoiceStates: map };
    }),

  setMyVoiceState: (newState) =>
    set((state) => ({
      myVoiceState: { ...state.myVoiceState, ...newState },
    })),

  leaveVoice: () =>
    set({
      myVoiceState: {
        channelId: null,
        isMuted: false,
        isDeafened: false,
        isScreenSharing: false,
      },
    }),

  setUserCache: (users) =>
    set(() => {
      const cache = new Map<string, User>();
      users.forEach((u) => cache.set(u.id, u));
      return { userCache: cache };
    }),

  getUserFromCache: (userId) => get().userCache.get(userId),

  addUserToCache: (user) =>
    set((state) => {
      const cache = new Map(state.userCache);
      cache.set(user.id, user);
      return { userCache: cache };
    }),
}));
