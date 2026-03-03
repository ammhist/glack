import { create } from 'zustand';
import type { User } from '../types';

export interface IncomingCall {
  channelId: string;
  caller: User;
}

interface CallState {
  incomingCall: IncomingCall | null;
  /** Set to true briefly after a call is declined (to show the caller) */
  callDeclined: boolean;

  setIncomingCall: (call: IncomingCall | null) => void;
  clearIncomingCall: () => void;
  setCallDeclined: (v: boolean) => void;
}

export const useCallStore = create<CallState>((set) => ({
  incomingCall: null,
  callDeclined: false,

  setIncomingCall: (call) => set({ incomingCall: call }),
  clearIncomingCall: () => set({ incomingCall: null }),
  setCallDeclined: (v) => set({ callDeclined: v }),
}));
