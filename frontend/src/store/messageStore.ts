import { create } from 'zustand';
import type { Message, User, Reaction } from '../types';
import { messagesApi } from '../api/messages';
import { searchApi } from '../api/search';

interface MessageState {
  messagesByChannel: Record<string, Message[]>;
  isLoading: boolean;
  hasMore: Record<string, boolean>;
  replyingTo: Message | null;
  editingMessage: Message | null;
  searchResults: Message[];
  isSearching: boolean;

  // Thread state
  activeThread: { channelId: string; rootMessageId: string } | null;
  threadRootMessage: Message | null;
  threadMessages: Message[];
  isLoadingThread: boolean;

  fetchMessages: (channelId: string) => Promise<void>;
  fetchOlderMessages: (channelId: string) => Promise<boolean>;
  addMessage: (message: Message) => void;
  updateMessage: (message: Message) => void;
  removeMessage: (channelId: string, messageId: string) => void;
  clearMessages: (channelId: string) => void;
  getMessages: (channelId: string) => Message[];
  setReplyingTo: (message: Message | null) => void;
  setEditingMessage: (message: Message | null) => void;
  searchMessages: (query: string, channelId?: string) => Promise<void>;
  clearSearch: () => void;
  addReaction: (messageId: string, channelId: string, reaction: Reaction, user: User) => void;
  removeReaction: (messageId: string, channelId: string, emoji: string, userId: string) => void;

  // Thread actions
  openThread: (channelId: string, rootMessageId: string) => Promise<void>;
  closeThread: () => void;
  addThreadMessage: (message: Message) => void;
  updateThreadMessage: (message: Message) => void;
  removeThreadMessage: (messageId: string) => void;
}

export const useMessageStore = create<MessageState>((set, get) => ({
  messagesByChannel: {},
  isLoading: false,
  hasMore: {},
  replyingTo: null,
  editingMessage: null,
  searchResults: [],
  isSearching: false,
  activeThread: null,
  threadRootMessage: null,
  threadMessages: [],
  isLoadingThread: false,

  fetchMessages: async (channelId) => {
    set({ isLoading: true });
    try {
      const response = await messagesApi.list(channelId);
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: response.messages,
        },
        hasMore: {
          ...state.hasMore,
          [channelId]: response.messages.length >= 50,
        },
      }));
    } finally {
      set({ isLoading: false });
    }
  },

  fetchOlderMessages: async (channelId) => {
    const messages = get().messagesByChannel[channelId] || [];
    if (messages.length === 0) return false;
    const oldestId = messages[0].id;
    try {
      const response = await messagesApi.list(channelId, 50, oldestId);
      const hasMore = response.messages.length >= 50;
      set((state) => ({
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: [...response.messages, ...(state.messagesByChannel[channelId] || [])],
        },
        hasMore: {
          ...state.hasMore,
          [channelId]: hasMore,
        },
      }));
      return hasMore;
    } catch {
      return false;
    }
  },

  addMessage: (message) =>
    set((state) => {
      const channelMessages = state.messagesByChannel[message.channel_id] || [];

      // Check if message already exists (to avoid duplicates from optimistic + WebSocket).
      // Thread replies never appear in channelMessages, so also check threadMessages to
      // prevent reply_count being incremented twice (once from the HTTP response in
      // MessageInput and again from the WS message_create event).
      const messageExists =
        channelMessages.some((m) => m.id === message.id) ||
        state.threadMessages.some((m) => m.id === message.id);
      
      // If this is a thread reply without also_send_to_channel, don't add to main channel
      const isThreadReply = !!message.thread_id;
      const showInChannel = !isThreadReply || message.also_send_to_channel;

      let nextChannelMessages = channelMessages;
      if (showInChannel && !messageExists) {
        nextChannelMessages = [...channelMessages, message];
      }

      // Update reply_count on the root message in the channel list (only if this is a new message)
      if (isThreadReply && !messageExists) {
        nextChannelMessages = nextChannelMessages.map((m) =>
          m.id === message.thread_id
            ? { ...m, reply_count: (m.reply_count || 0) + 1, latest_reply_at: message.created_at }
            : m
        );
      }

      // If this message belongs to the currently open thread, add it there too
      let nextThreadMessages = state.threadMessages;
      let nextThreadRoot = state.threadRootMessage;
      if (state.activeThread && message.thread_id === state.activeThread.rootMessageId) {
        const threadMessageExists = nextThreadMessages.some((m) => m.id === message.id);
        if (!threadMessageExists) {
          nextThreadMessages = [...nextThreadMessages, message];
        }
        if (nextThreadRoot && !threadMessageExists) {
          nextThreadRoot = { ...nextThreadRoot, reply_count: (nextThreadRoot.reply_count || 0) + 1, latest_reply_at: message.created_at };
        }
      }

      return {
        messagesByChannel: {
          ...state.messagesByChannel,
          [message.channel_id]: nextChannelMessages,
        },
        threadMessages: nextThreadMessages,
        threadRootMessage: nextThreadRoot,
      };
    }),

  updateMessage: (message) =>
    set((state) => {
      const channelMessages = state.messagesByChannel[message.channel_id] || [];
      const nextState: Partial<MessageState> = {
        messagesByChannel: {
          ...state.messagesByChannel,
          [message.channel_id]: channelMessages.map((m) =>
            m.id === message.id ? { ...m, ...message } : m
          ),
        },
      };
      // Also update in thread view if applicable
      if (state.activeThread) {
        if (message.id === state.threadRootMessage?.id) {
          nextState.threadRootMessage = { ...state.threadRootMessage, ...message };
        }
        nextState.threadMessages = state.threadMessages.map((m) =>
          m.id === message.id ? { ...m, ...message } : m
        );
      }
      return nextState;
    }),

  removeMessage: (channelId, messageId) =>
    set((state) => {
      const channelMessages = state.messagesByChannel[channelId] || [];
      const nextState: Partial<MessageState> = {
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: channelMessages.map((m) =>
            m.id === messageId ? { ...m, deleted: true, content: '' } : m
          ),
        },
      };
      // Also update in thread view if applicable
      if (state.activeThread) {
        if (messageId === state.threadRootMessage?.id) {
          nextState.threadRootMessage = { ...state.threadRootMessage, deleted: true, content: '' };
        }
        nextState.threadMessages = state.threadMessages.map((m) =>
          m.id === messageId ? { ...m, deleted: true, content: '' } : m
        );
      }
      return nextState;
    }),

  clearMessages: (channelId) =>
    set((state) => ({
      messagesByChannel: {
        ...state.messagesByChannel,
        [channelId]: [],
      },
    })),

  getMessages: (channelId) => get().messagesByChannel[channelId] || [],

  setReplyingTo: (message) => set({ replyingTo: message, editingMessage: null }),

  setEditingMessage: (message) => set({ editingMessage: message, replyingTo: null }),

  searchMessages: async (query, channelId) => {
    set({ isSearching: true });
    try {
      const response = await searchApi.messages(query, channelId);
      set({ searchResults: response.messages });
    } finally {
      set({ isSearching: false });
    }
  },

  clearSearch: () => set({ searchResults: [], isSearching: false }),

  addReaction: (messageId, channelId, reaction, _user) =>
    set((state) => {
      const messages = state.messagesByChannel[channelId] || [];
      return {
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: messages.map((m) => {
            if (m.id !== messageId) return m;
            const reactions = m.reactions || [];
            // Avoid duplicate reactions
            if (reactions.some((r) => r.user_id === reaction.user_id && r.emoji === reaction.emoji)) {
              return m;
            }
            return { ...m, reactions: [...reactions, reaction] };
          }),
        },
      };
    }),

  removeReaction: (messageId, channelId, emoji, userId) =>
    set((state) => {
      const messages = state.messagesByChannel[channelId] || [];
      return {
        messagesByChannel: {
          ...state.messagesByChannel,
          [channelId]: messages.map((m) => {
            if (m.id !== messageId) return m;
            const reactions = m.reactions || [];
            return {
              ...m,
              reactions: reactions.filter(
                (r) => !(r.user_id === userId && r.emoji === emoji)
              ),
            };
          }),
        },
      };
    }),

  // Thread actions
  openThread: async (channelId, rootMessageId) => {
    set({ activeThread: { channelId, rootMessageId }, isLoadingThread: true, threadMessages: [], threadRootMessage: null });
    try {
      const response = await messagesApi.thread(channelId, rootMessageId);
      set({ threadRootMessage: response.root_message, threadMessages: response.messages, isLoadingThread: false });
    } catch {
      set({ isLoadingThread: false });
    }
  },

  closeThread: () => set({ activeThread: null, threadRootMessage: null, threadMessages: [], isLoadingThread: false }),

  addThreadMessage: (message) =>
    set((state) => {
      if (!state.activeThread || message.thread_id !== state.activeThread.rootMessageId) return state;
      if (state.threadMessages.some((m) => m.id === message.id)) return state;
      return { threadMessages: [...state.threadMessages, message] };
    }),

  updateThreadMessage: (message) =>
    set((state) => ({
      threadMessages: state.threadMessages.map((m) =>
        m.id === message.id ? { ...m, ...message } : m
      ),
    })),

  removeThreadMessage: (messageId) =>
    set((state) => ({
      threadMessages: state.threadMessages.map((m) =>
        m.id === messageId ? { ...m, deleted: true, content: '' } : m
      ),
    })),
}));
