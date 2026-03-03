import { create } from 'zustand';

const STORAGE_KEY = 'glack.voice.audio.v1';

interface VoiceAudioPrefs {
  userVolumes: Record<string, number>;
  mutedUsers: Record<string, boolean>;
}

interface VoiceAudioState extends VoiceAudioPrefs {
  setUserVolume: (userId: string, volume: number) => void;
  toggleUserMuted: (userId: string) => void;
  setUserMuted: (userId: string, muted: boolean) => void;
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function loadInitialState(): VoiceAudioPrefs {
  if (typeof localStorage === 'undefined') {
    return { userVolumes: {}, mutedUsers: {} };
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { userVolumes: {}, mutedUsers: {} };

    const parsed = JSON.parse(raw) as Partial<VoiceAudioPrefs>;
    const userVolumes: Record<string, number> = {};
    const mutedUsers: Record<string, boolean> = {};

    Object.entries(parsed.userVolumes || {}).forEach(([userId, volume]) => {
      userVolumes[userId] = clampVolume(Number(volume));
    });

    Object.entries(parsed.mutedUsers || {}).forEach(([userId, muted]) => {
      mutedUsers[userId] = !!muted;
    });

    return { userVolumes, mutedUsers };
  } catch {
    return { userVolumes: {}, mutedUsers: {} };
  }
}

function persistState(state: VoiceAudioPrefs) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore persistence errors
  }
}

const initialState = loadInitialState();

export const useVoiceAudioStore = create<VoiceAudioState>((set) => ({
  userVolumes: initialState.userVolumes,
  mutedUsers: initialState.mutedUsers,

  setUserVolume: (userId, volume) => {
    const nextVolume = clampVolume(volume);
    set((state) => {
      const next = {
        ...state,
        userVolumes: { ...state.userVolumes, [userId]: nextVolume },
      };
      persistState({ userVolumes: next.userVolumes, mutedUsers: next.mutedUsers });
      return next;
    });
  },

  toggleUserMuted: (userId) => {
    set((state) => {
      const next = {
        ...state,
        mutedUsers: { ...state.mutedUsers, [userId]: !state.mutedUsers[userId] },
      };
      persistState({ userVolumes: next.userVolumes, mutedUsers: next.mutedUsers });
      return next;
    });
  },

  setUserMuted: (userId, muted) => {
    set((state) => {
      const next = {
        ...state,
        mutedUsers: { ...state.mutedUsers, [userId]: muted },
      };
      persistState({ userVolumes: next.userVolumes, mutedUsers: next.mutedUsers });
      return next;
    });
  },
}));
