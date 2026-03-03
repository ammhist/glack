import { useEffect, useRef, useCallback } from 'react';
import { useCallStore } from '../../store/callStore';
import { usePresenceStore } from '../../store/presenceStore';
import { useChannelStore } from '../../store/channelStore';
import { useAuthStore } from '../../store/authStore';
import { useWebSocket } from '../../hooks/useWebSocket';

/** Generate a classic double-ring phone tone using Web Audio API. */
function startRingtone(): () => void {
  let stopped = false;
  let ctx: AudioContext | null = null;

  try {
    ctx = new AudioContext();
  } catch {
    return () => {};
  }

  const ac = ctx;

  const playRing = () => {
    if (stopped || ac.state === 'closed') return;

    const frequencies = [440, 480];
    const gain = ac.createGain();
    gain.gain.value = 0.25;
    gain.connect(ac.destination);

    const oscillators = frequencies.map((freq) => {
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain);
      return osc;
    });

    const now = ac.currentTime;
    // Two short bursts like a UK double-ring: ring-ring ... pause
    oscillators.forEach((osc) => {
      osc.start(now);
      osc.stop(now + 0.4);
    });

    const oscillators2 = frequencies.map((freq) => {
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      osc.connect(gain);
      return osc;
    });
    oscillators2.forEach((osc) => {
      osc.start(now + 0.6);
      osc.stop(now + 1.0);
    });

    setTimeout(() => {
      if (!stopped) playRing();
    }, 3200);
  };

  playRing();

  return () => {
    stopped = true;
    try { ac.close(); } catch { /* ignore */ }
  };
}

export function IncomingCallModal() {
  const incomingCall = useCallStore((s) => s.incomingCall);
  const clearIncomingCall = useCallStore((s) => s.clearIncomingCall);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const leaveVoiceStore = usePresenceStore((s) => s.leaveVoice);
  const removeVoiceParticipant = usePresenceStore((s) => s.removeVoiceParticipant);
  const selectChannel = useChannelStore((s) => s.selectChannel);
  const user = useAuthStore((s) => s.user);
  const { send, leaveVoice: wsLeaveVoice } = useWebSocket();
  const stopRingRef = useRef<(() => void) | null>(null);
  const timeoutRef = useRef<number | null>(null);

  // Start / stop ringtone when a call arrives / ends
  useEffect(() => {
    if (!incomingCall) {
      stopRingRef.current?.();
      stopRingRef.current = null;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      return;
    }

    // Start ringing
    stopRingRef.current = startRingtone();

    // Vibrate on mobile (if supported)
    if ('vibrate' in navigator) {
      navigator.vibrate([400, 200, 400, 600, 400, 200, 400]);
    }

    // Auto-dismiss after 30 seconds
    timeoutRef.current = window.setTimeout(() => {
      handleDecline();
    }, 30_000);

    return () => {
      stopRingRef.current?.();
      stopRingRef.current = null;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    };
  }, [incomingCall?.channelId]);

  const handleAccept = useCallback(() => {
    if (!incomingCall) return;
    stopRingRef.current?.();
    stopRingRef.current = null;

    // If already in a voice channel, leave it first before joining the incoming call
    if (myVoiceState.channelId) {
      if (user) {
        removeVoiceParticipant(myVoiceState.channelId, user.id);
      }
      leaveVoiceStore();
      wsLeaveVoice();
    }

    // Join the DM voice channel
    setMyVoiceState({ channelId: incomingCall.channelId });
    selectChannel(incomingCall.channelId);
    clearIncomingCall();
  }, [incomingCall, myVoiceState.channelId, user, removeVoiceParticipant, leaveVoiceStore, wsLeaveVoice, setMyVoiceState, selectChannel, clearIncomingCall]);

  const handleDecline = useCallback(() => {
    if (!incomingCall) return;
    stopRingRef.current?.();
    stopRingRef.current = null;

    // Tell the caller
    send({ type: 'call_decline', channel_id: incomingCall.channelId });
    clearIncomingCall();
  }, [incomingCall, send, clearIncomingCall]);

  if (!incomingCall) return null;

  const { caller } = incomingCall;
  const initials = (caller.display_name || caller.username || '?')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="relative mx-4 w-full max-w-sm overflow-hidden rounded-2xl bg-sidebar shadow-2xl">
        {/* Top purple gradient bar */}
        <div className="h-1 w-full bg-gradient-to-r from-purple-500 via-purple-400 to-purple-600" />

        <div className="flex flex-col items-center gap-5 px-6 py-8">
          {/* Pulsing avatar */}
          <div className="relative flex items-center justify-center">
            <span className="absolute h-28 w-28 animate-ping rounded-full bg-purple-500/30" />
            <span className="absolute h-24 w-24 animate-ping rounded-full bg-purple-400/20 [animation-delay:0.3s]" />

            {caller.avatar_url ? (
              <img
                src={caller.avatar_url}
                alt={caller.display_name}
                className="relative h-20 w-20 rounded-full object-cover ring-4 ring-purple-500/60"
              />
            ) : (
              <div className="relative flex h-20 w-20 items-center justify-center rounded-full bg-purple-600 ring-4 ring-purple-500/60">
                <span className="text-2xl font-bold text-white">{initials}</span>
              </div>
            )}
          </div>

          {/* Caller info */}
          <div className="text-center">
            <p className="text-xs uppercase tracking-widest text-purple-400">Incoming call</p>
            <h2 className="mt-1 text-xl font-bold text-white">
              {caller.display_name || caller.username}
            </h2>
          </div>

          {/* Action buttons */}
          <div className="flex w-full justify-center gap-8 pt-2">
            {/* Decline */}
            <div className="flex flex-col items-center gap-2">
              <button
                onClick={handleDecline}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-red-500 shadow-lg transition active:scale-90 hover:bg-red-400"
                aria-label="Decline call"
              >
                <svg className="h-7 w-7 rotate-[135deg] text-white" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
                </svg>
              </button>
              <span className="text-xs text-gray-400">Decline</span>
            </div>

            {/* Accept */}
            <div className="flex flex-col items-center gap-2">
              <button
                onClick={handleAccept}
                className="flex h-16 w-16 items-center justify-center rounded-full bg-green-500 shadow-lg transition active:scale-90 hover:bg-green-400"
                aria-label="Accept call"
              >
                <svg className="h-7 w-7 text-white" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
                </svg>
              </button>
              <span className="text-xs text-gray-400">Accept</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
