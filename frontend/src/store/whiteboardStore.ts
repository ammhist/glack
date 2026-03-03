import { create } from 'zustand';
import type { Editor } from 'tldraw';

interface WhiteboardState {
  /** Map of channel IDs to their tldraw editor instances */
  editors: Map<string, Editor>;
  /** The currently active channel ID */
  activeChannelId: string | null;
  /** Flag to prevent echo when applying remote changes */
  isRemote: boolean;
  setEditor: (channelId: string, editor: Editor) => void;
  getEditor: (channelId: string) => Editor | undefined;
  clearEditor: (channelId: string) => void;
  setActiveChannel: (channelId: string | null) => void;
}

export const useWhiteboardStore = create<WhiteboardState>((set, get) => ({
  editors: new Map(),
  activeChannelId: null,
  isRemote: false,
  setEditor: (channelId, editor) => {
    const editors = new Map(get().editors);
    editors.set(channelId, editor);
    set({ editors, activeChannelId: channelId });
  },
  getEditor: (channelId) => {
    return get().editors.get(channelId);
  },
  clearEditor: (channelId) => {
    const editors = new Map(get().editors);
    editors.delete(channelId);
    set({ 
      editors, 
      activeChannelId: get().activeChannelId === channelId ? null : get().activeChannelId 
    });
  },
  setActiveChannel: (channelId) => set({ activeChannelId: channelId }),
}));
