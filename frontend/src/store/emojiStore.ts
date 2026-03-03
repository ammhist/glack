import { create } from 'zustand';
import type { CustomEmoji } from '../types';
import { emojiApi } from '../api/emoji';

interface EmojiState {
  customEmoji: CustomEmoji[];
  isLoading: boolean;
  fetchEmoji: () => Promise<void>;
  addEmoji: (emoji: CustomEmoji) => void;
  removeEmoji: (id: string) => void;
}

export const useEmojiStore = create<EmojiState>((set) => ({
  customEmoji: [],
  isLoading: false,

  fetchEmoji: async () => {
    set({ isLoading: true });
    try {
      const response = await emojiApi.list();
      set({ customEmoji: response.emoji });
    } finally {
      set({ isLoading: false });
    }
  },

  addEmoji: (emoji) =>
    set((s) => ({
      customEmoji: s.customEmoji.some((e) => e.id === emoji.id)
        ? s.customEmoji
        : [...s.customEmoji, emoji],
    })),

  removeEmoji: (id) =>
    set((s) => ({ customEmoji: s.customEmoji.filter((e) => e.id !== id) })),
}));
