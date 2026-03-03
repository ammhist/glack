import { create } from 'zustand';
import type { Channel } from '../types';
import { channelsApi } from '../api/channels';

let fetchInFlight: Promise<void> | null = null;
let lastFetchAt = 0;

interface ChannelState {
  channels: Channel[];
  selectedChannelId: string | null;
  isLoading: boolean;
  hasFetched: boolean;

  fetchChannels: () => Promise<void>;
  selectChannel: (id: string) => void;
  addChannel: (channel: Channel) => void;
  updateChannel: (channel: Channel) => void;
  removeChannel: (id: string) => void;
  getSelectedChannel: () => Channel | undefined;
}

export const useChannelStore = create<ChannelState>((set, get) => ({
  channels: [],
  selectedChannelId: null,
  isLoading: false,
  hasFetched: false,

  fetchChannels: async () => {
    const now = Date.now();
    if (now - lastFetchAt < 300) {
      console.warn('fetchChannels throttled (rapid re-entry)');
      console.trace('fetchChannels caller trace');
      return;
    }
    lastFetchAt = now;

    if (fetchInFlight) return fetchInFlight;

    const { isLoading } = get();
    if (isLoading) return;

    fetchInFlight = (async () => {
      set({ isLoading: true });
      try {
        const response = await channelsApi.list();

        set((state) => {
          let nextSelected = state.selectedChannelId;

          // Auto-select first text channel if none selected
          if (!nextSelected && response.channels.length > 0) {
            const firstChatChannel = response.channels.find(
              (c) => c.type === 'text' || c.type === 'dm'
            );
            nextSelected = firstChatChannel?.id || response.channels[0]?.id || null;
          }

          const sameLength = state.channels.length === response.channels.length;
          const sameChannels =
            sameLength &&
            state.channels.every(
              (c, i) =>
                c.id === response.channels[i]?.id &&
                c.name === response.channels[i]?.name &&
                c.type === response.channels[i]?.type &&
                c.position === response.channels[i]?.position &&
                c.description === response.channels[i]?.description
            );

          if (sameChannels && state.selectedChannelId === nextSelected && state.hasFetched) {
            return { isLoading: false, hasFetched: true };
          }

          return {
            channels: response.channels,
            selectedChannelId: nextSelected,
            isLoading: false,
            hasFetched: true,
          };
        });
      } catch (error) {
        set({ isLoading: false, hasFetched: true });
        throw error;
      } finally {
        fetchInFlight = null;
      }
    })();

    return fetchInFlight;
  },

  selectChannel: (id) => set({ selectedChannelId: id }),

  addChannel: (channel) =>
    set((state) => {
      const existingIdx = state.channels.findIndex((c) => c.id === channel.id);

      if (existingIdx >= 0) {
        const next = [...state.channels];
        next[existingIdx] = { ...next[existingIdx], ...channel };
        return {
          channels: next.sort((a, b) => a.position - b.position),
        };
      }

      return {
        channels: [...state.channels, channel].sort((a, b) => a.position - b.position),
      };
    }),

  updateChannel: (channel) =>
    set((state) => ({
      channels: state.channels.map((c) => (c.id === channel.id ? channel : c)),
    })),

  removeChannel: (id) =>
    set((state) => ({
      channels: state.channels.filter((c) => c.id !== id),
      selectedChannelId:
        state.selectedChannelId === id ? null : state.selectedChannelId,
    })),

  getSelectedChannel: () => {
    const state = get();
    return state.channels.find((c) => c.id === state.selectedChannelId);
  },
}));
