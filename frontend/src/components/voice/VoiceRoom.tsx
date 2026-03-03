import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  LiveKitRoom,
  VideoConference,
  useRoomContext,
  useTracks,
} from '@livekit/components-react';
import { MobileVoiceLayout } from './MobileVoiceLayout';
import '@livekit/components-styles';
import { ConnectionState, RoomEvent, Track, type Participant } from 'livekit-client';
import { voiceApi } from '../../api/voice';
import { usePresenceStore } from '../../store/presenceStore';
import { useAuthStore } from '../../store/authStore';
import { useWebSocket } from '../../hooks/useWebSocket';
import { VoiceActivityTracker } from './VoiceActivityTracker';
import { useVoiceAudioStore } from '../../store/voiceAudioStore';
import { useSettingsStore } from '../../store/settingsStore';
import type { Channel } from '../../types';

interface VoiceRoomProps {
  channel: Channel;
  onShowChat?: () => void;
}

function VoiceDeviceApplier() {
  const room = useRoomContext();
  const audioInputDeviceId = useSettingsStore((s) => s.audioInputDeviceId);
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId);

  useEffect(() => {
    if (!room) return;

    const desiredInput = audioInputDeviceId?.trim() ? audioInputDeviceId : 'default';
    const desiredOutput = audioOutputDeviceId?.trim() ? audioOutputDeviceId : 'default';

    const applyInput = () => {
      room.switchActiveDevice('audioinput', desiredInput).catch(() => {});
    };

    const applyOutput = () => {
      room.switchActiveDevice('audiooutput', desiredOutput).catch(() => {});

      // Fallback for browsers that require direct sink assignment on media elements.
      const mediaEls = Array.from(document.querySelectorAll('audio,video')) as Array<HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }>;
      mediaEls.forEach((el) => {
        if (typeof el.setSinkId === 'function') {
          el.setSinkId(desiredOutput).catch(() => {});
        }
      });
    };

    applyInput();
    applyOutput();

    const retry1 = window.setTimeout(() => {
      applyInput();
      applyOutput();
    }, 120);
    const retry2 = window.setTimeout(() => {
      applyInput();
      applyOutput();
    }, 300);

    if (navigator.mediaDevices?.addEventListener) {
      const handleDeviceChange = () => {
        applyInput();
        applyOutput();
      };

      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
      return () => {
        window.clearTimeout(retry1);
        window.clearTimeout(retry2);
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      };
    }

    return () => {
      window.clearTimeout(retry1);
      window.clearTimeout(retry2);
    };
  }, [room, audioInputDeviceId, audioOutputDeviceId]);

  return null;
}

function VoiceAudioProcessingApplier() {
  const room = useRoomContext();
  const echoCancellation = useSettingsStore((s) => s.echoCancellation);
  const noiseSuppression = useSettingsStore((s) => s.noiseSuppression);
  const autoGainControl = useSettingsStore((s) => s.autoGainControl);

  useEffect(() => {
    if (!room?.localParticipant) return;

    const lp = room.localParticipant as unknown as {
      getTrackPublication?: (source: Track.Source) => { track?: unknown } | undefined;
    };

    const publication = lp.getTrackPublication?.(Track.Source.Microphone);
    const localTrack = publication?.track as unknown as { mediaStreamTrack?: MediaStreamTrack } | undefined;
    const mediaTrack = localTrack?.mediaStreamTrack;
    if (!mediaTrack?.applyConstraints) return;

    mediaTrack
      .applyConstraints({
        autoGainControl,
        echoCancellation,
        noiseSuppression,
      })
      .catch(() => {});
  }, [room, echoCancellation, noiseSuppression, autoGainControl]);

  return null;
}

function RoomAudioStarter() {
  const room = useRoomContext();

  useEffect(() => {
    if (!room) return;

    const startAudio = () => {
      // Resume the LiveKit audio playback context so remote participants can be heard.
      // This is needed because the context may be suspended due to browser autoplay policy
      // after the async token fetch delays the connection past the original user gesture.
      (room as unknown as { startAudio?: () => Promise<void> }).startAudio?.().catch(() => {});
    };

    if (room.state === ConnectionState.Connected) {
      startAudio();
    }

    room.on(RoomEvent.Connected, startAudio);
    return () => {
      room.off(RoomEvent.Connected, startAudio);
    };
  }, [room]);

  return null;
}

function VoiceStateApplier() {
  const room = useRoomContext();
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const voiceInputSensitivity = useSettingsStore((s) => s.voiceInputSensitivity);

  useEffect(() => {
    if (!room) return;

    const gateActive = !myVoiceState.isMuted && !myVoiceState.isDeafened && voiceInputSensitivity > 0;

    const applyMicState = () => {
      const shouldMuteMic = myVoiceState.isMuted || myVoiceState.isDeafened;
      if (shouldMuteMic) {
        room.localParticipant.setMicrophoneEnabled(false).catch(() => {});
      } else if (!gateActive) {
        // Gate is not active: manage mic state directly.
        // When the gate IS active, VoiceInputThresholdGate owns the mic enabled state.
        room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
      }
    };

    // Retry a few times after connect to ensure the track is actually published
    // before trying to unmute it. LiveKit publishes audio tracks slightly after
    // the Connected event and setMicrophoneEnabled is a no-op if no track exists yet.
    const applyMicStateWithRetry = () => {
      applyMicState();
      const t1 = window.setTimeout(applyMicState, 300);
      const t2 = window.setTimeout(applyMicState, 800);
      const t3 = window.setTimeout(applyMicState, 1500);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
        window.clearTimeout(t3);
      };
    };

    let retryCleanup: (() => void) | undefined;

    if (room.state === ConnectionState.Connected) {
      retryCleanup = applyMicStateWithRetry();
    }

    const onConnected = () => {
      retryCleanup?.();
      retryCleanup = applyMicStateWithRetry();
    };

    // Also apply when a local track is published — the mic track starts muted
    // by default and needs to be explicitly enabled after it's negotiated.
    const onLocalTrackPublished = () => {
      applyMicState();
    };

    room.on(RoomEvent.Connected, onConnected);
    room.on(RoomEvent.LocalTrackPublished, onLocalTrackPublished);
    return () => {
      retryCleanup?.();
      room.off(RoomEvent.Connected, onConnected);
      room.off(RoomEvent.LocalTrackPublished, onLocalTrackPublished);
    };
  }, [room, myVoiceState.isMuted, myVoiceState.isDeafened, voiceInputSensitivity]);

  return null;
}

// Replaces RoomAudioRenderer. Routes each remote audio track through a Web
// Audio graph that copies the primary channel to both left and right outputs,
// so mono microphones (which WebRTC delivers as a left-channel-only stereo
// stream) are heard equally in both ears.
function VoiceAudioRenderer() {
  const tracks = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio]);
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const nodesRef = useRef<Map<string, {
    el: HTMLAudioElement;
    source: MediaElementAudioSourceNode;
    splitter: ChannelSplitterNode;
    merger: ChannelMergerNode;
  }>>(new Map());

  // Create AudioContext and a hidden DOM container for audio elements on mount.
  useEffect(() => {
    const div = document.createElement('div');
    div.style.display = 'none';
    document.body.appendChild(div);
    containerRef.current = div;

    const ctx = new AudioContext();
    audioContextRef.current = ctx;

    return () => {
      nodesRef.current.forEach(({ el, source, splitter, merger }) => {
        source.disconnect();
        splitter.disconnect();
        merger.disconnect();
        el.pause();
        el.srcObject = null;
      });
      nodesRef.current.clear();
      ctx.close().catch(() => {});
      div.remove();
      containerRef.current = null;
      audioContextRef.current = null;
    };
  }, []);

  // Route audio to the selected output device.
  useEffect(() => {
    const ctx = audioContextRef.current;
    if (!ctx) return;
    const deviceId = audioOutputDeviceId?.trim() || 'default';
    (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId?.(deviceId).catch(() => {});
  }, [audioOutputDeviceId]);

  // Add/remove audio nodes as participants join or leave.
  useEffect(() => {
    const ctx = audioContextRef.current;
    const container = containerRef.current;
    if (!ctx || !container) return;

    const remoteTracks = tracks.filter(
      ({ participant, publication }) => !participant.isLocal && !!publication.track,
    );
    const activeSids = new Set(remoteTracks.map(({ publication }) => publication.trackSid));

    // Remove nodes for tracks that are no longer present.
    nodesRef.current.forEach(({ el, source, splitter, merger }, sid) => {
      if (activeSids.has(sid)) return;
      source.disconnect();
      splitter.disconnect();
      merger.disconnect();
      el.pause();
      el.srcObject = null;
      el.remove();
      nodesRef.current.delete(sid);
    });

    // Add nodes for newly arrived tracks.
    for (const { publication } of remoteTracks) {
      const sid = publication.trackSid;
      if (!sid || nodesRef.current.has(sid) || !publication.track) continue;

      ctx.resume().catch(() => {});

      const el = document.createElement('audio');
      el.autoplay = true;
      container.appendChild(el);

      // Attach the LiveKit track so that audioTrack.setVolume() in
      // VoiceAudioControls continues to work (it sets el.volume, which is
      // respected by createMediaElementSource).
      (publication.track as unknown as { attach: (el: HTMLMediaElement) => void }).attach(el);

      const source = ctx.createMediaElementSource(el);

      // Split into individual channels and merge back, routing the primary
      // (left / mono) channel to both output channels.  A ChannelSplitter
      // with 2 outputs produces silence on output 1 when the source is truly
      // mono, so connecting output 0 to both merger inputs is correct for:
      //   • mono sources transmitted as 1-channel streams, and
      //   • mono sources transmitted as stereo with silence on the right.
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      source.connect(splitter);
      splitter.connect(merger, 0, 0); // primary → left out
      splitter.connect(merger, 0, 1); // primary → right out
      merger.connect(ctx.destination);

      nodesRef.current.set(sid, { el, source, splitter, merger });
    }
  }, [tracks]);

  return null;
}

function VoiceInputThresholdGate() {
  const room = useRoomContext();
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const voiceInputSensitivity = useSettingsStore((s) => s.voiceInputSensitivity);
  const audioInputDeviceId = useSettingsStore((s) => s.audioInputDeviceId);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    if (!room) return;

    const shouldBypassGate = myVoiceState.isMuted || myVoiceState.isDeafened || voiceInputSensitivity <= 0;
    if (shouldBypassGate) {
      if (!myVoiceState.isMuted && !myVoiceState.isDeafened) {
        room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
      }
      return;
    }

    let cancelled = false;
    const lp = room.localParticipant as unknown as { isMicrophoneEnabled?: boolean };
    let isTransmitting = lp.isMicrophoneEnabled !== false;
    let consecutiveLoudFrames = 0;
    let consecutiveQuietFrames = 0;

    const openThreshold = Math.max(0, Math.min(100, voiceInputSensitivity));
    const closeThreshold = Math.max(0, openThreshold - 8);

    const setTransmit = (enabled: boolean) => {
      if (cancelled) return;
      if (isTransmitting === enabled) return;
      isTransmitting = enabled;
      room.localParticipant.setMicrophoneEnabled(enabled).catch(() => {});
    };

    const start = async () => {
      const constraints: MediaTrackConstraints = {
        deviceId: audioInputDeviceId ? { exact: audioInputDeviceId } : undefined,
      };

      const stream = await navigator.mediaDevices.getUserMedia({ audio: constraints });
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const audioContext = new window.AudioContext();

      // Browsers suspend AudioContexts not created from a direct user gesture.
      // Try to resume so the analyser returns real data instead of silence.
      if (audioContext.state !== 'running') {
        await audioContext.resume().catch(() => {});
      }

      // If still suspended, VAD cannot measure audio levels.
      // Fall back to always-on mic so the user can actually speak.
      if (audioContext.state !== 'running') {
        stream.getTracks().forEach((t) => t.stop());
        audioContext.close().catch(() => {});
        if (!cancelled && !myVoiceState.isMuted && !myVoiceState.isDeafened) {
          room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
        }
        return;
      }

      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.2;
      source.connect(analyser);

      streamRef.current = stream;
      audioContextRef.current = audioContext;

      const buffer = new Uint8Array(analyser.fftSize);

      const tick = () => {
        if (cancelled) return;

        analyser.getByteTimeDomainData(buffer);

        let sum = 0;
        for (let i = 0; i < buffer.length; i += 1) {
          const normalized = (buffer[i] - 128) / 128;
          sum += normalized * normalized;
        }

        const rms = Math.sqrt(sum / buffer.length);
        const level = Math.min(
          100,
          Math.max(0, Math.round((Math.log10(1 + rms * 500) / Math.log10(501)) * 100))
        );

        if (level >= openThreshold) {
          consecutiveLoudFrames += 1;
          consecutiveQuietFrames = 0;
        } else if (level < closeThreshold) {
          consecutiveQuietFrames += 1;
          consecutiveLoudFrames = 0;
        }

        if (!isTransmitting && consecutiveLoudFrames >= 2) {
          setTransmit(true);
        } else if (isTransmitting && consecutiveQuietFrames >= 8) {
          setTransmit(false);
        }

        rafRef.current = window.requestAnimationFrame(tick);
      };

      rafRef.current = window.requestAnimationFrame(tick);
    };

    start().catch(() => {});

    return () => {
      cancelled = true;
      if (!myVoiceState.isMuted && !myVoiceState.isDeafened) {
        room.localParticipant.setMicrophoneEnabled(true).catch(() => {});
      }
      if (rafRef.current != null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      if (audioContextRef.current) {
        audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
    };
  }, [room, myVoiceState.isMuted, myVoiceState.isDeafened, voiceInputSensitivity, audioInputDeviceId]);

  return null;
}

function VoiceAudioControls({ isMobile }: { isMobile: boolean }) {
  const tracks = useTracks([Track.Source.Microphone]);
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; identity?: string } | null>(null);
  const userVolumes = useVoiceAudioStore((s) => s.userVolumes);
  const mutedUsers = useVoiceAudioStore((s) => s.mutedUsers);
  const setUserVolume = useVoiceAudioStore((s) => s.setUserVolume);
  const toggleUserMuted = useVoiceAudioStore((s) => s.toggleUserMuted);

  const participants = useMemo(() => {
    const map = new Map<string, Participant>();
    tracks.forEach(({ participant }) => {
      if (!participant || participant.isLocal) return;
      if (!map.has(participant.identity)) {
        map.set(participant.identity, participant);
      }
    });
    return [...map.values()];
  }, [tracks]);

  useEffect(() => {
    tracks.forEach(({ publication, participant }) => {
      if (!publication?.track || !participant || participant.isLocal) return;
      if (publication.track.kind !== Track.Kind.Audio) return;

      const identity = participant.identity;
      const muted = myVoiceState.isDeafened || !!mutedUsers[identity];
      const volume = muted ? 0 : (userVolumes[identity] ?? 100) / 100;
      const audioTrack = publication.track as unknown as { setVolume?: (v: number) => void };
      audioTrack.setVolume?.(volume);
    });
  }, [tracks, userVolumes, mutedUsers, myVoiceState.isDeafened]);

  useEffect(() => {
    if (isMobile) return;

    const findIdentityFromTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return null;

      const tile = target.closest('.lk-participant-tile') as HTMLElement | null;
      if (!tile) return null;

      const direct =
        tile.getAttribute('data-lk-participant-identity') ||
        tile.getAttribute('data-participant-identity') ||
        tile.dataset.lkParticipantIdentity ||
        tile.dataset.participantIdentity ||
        tile.dataset.identity;

      if (direct) return direct;

      const nested = tile.querySelector('[data-lk-participant-identity]') as HTMLElement | null;
      if (nested) {
        return nested.getAttribute('data-lk-participant-identity');
      }

      // Fallback: try participant name text within tile and map to known participants.
      const possibleNameEl = tile.querySelector(
        '.lk-participant-name,[class*="participant-name"],[data-lk-participant-name]'
      ) as HTMLElement | null;
      const possibleName = possibleNameEl?.textContent?.trim();
      if (possibleName) {
        const matched = participants.find(
          (p) => (p.name || p.identity).trim().toLowerCase() === possibleName.toLowerCase()
        );
        if (matched) return matched.identity;
      }

      return null;
    };

    const onContextMenu = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const inVoiceUi = !!target.closest('.lk-participant-tile, .lk-video-conference, [data-lk-theme], .lk-focus-layout');
      if (!inVoiceUi) return;

      const identity = findIdentityFromTarget(event.target);
      event.preventDefault();

      if (identity) {
        const participant = participants.find((p) => p.identity === identity);
        if (participant && !participant.isLocal) {
          setContextMenu({ x: event.clientX, y: event.clientY, identity });
          return;
        }
      }

      // Fallback when tile identity is not discoverable: show participant picker.
      if (participants.some((p) => !p.isLocal)) {
        setContextMenu({ x: event.clientX, y: event.clientY });
      }
    };

    const onClose = () => setContextMenu(null);
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('mousedown', onClose);
    document.addEventListener('keydown', onEsc);

    return () => {
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('mousedown', onClose);
      document.removeEventListener('keydown', onEsc);
    };
  }, [isMobile, participants]);

  const renderParticipantControls = (identity: string) => {
    const participant = participants.find((p) => p.identity === identity);
    if (!participant) return null;

    const name = participant.name || participant.identity;
    const volume = userVolumes[identity] ?? 100;
    const muted = !!mutedUsers[identity];

    return (
      <div className="rounded border border-gray-700 bg-gray-800/70 px-2 py-2">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="truncate text-sm text-gray-100">{name}</span>
          <button
            type="button"
            onClick={() => toggleUserMuted(identity)}
            className={`rounded px-2 py-1 text-xs ${
              muted ? 'bg-red-600 text-white' : 'bg-gray-700 text-gray-100 hover:bg-gray-600'
            }`}
          >
            {muted ? 'Muted' : 'Mute'}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={volume}
            onChange={(e) => {
              const next = Number(e.target.value);
              setUserVolume(identity, next);
            }}
            className="w-full"
          />
          <span className="w-10 text-right text-xs text-gray-300">{volume}%</span>
        </div>
      </div>
    );
  };

  return (
    <>
      {!isMobile && contextMenu && (
        <div
          className="fixed z-[80] w-72 rounded-lg border border-gray-700 bg-gray-900/95 p-2 text-white shadow-2xl"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {contextMenu.identity ? (
            renderParticipantControls(contextMenu.identity)
          ) : (
            <div>
              <div className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-400">Select user</div>
              <div className="space-y-1">
                {participants.filter((p) => !p.isLocal).map((p) => (
                  <button
                    key={p.identity}
                    type="button"
                    onClick={() => setContextMenu((prev) => (prev ? { ...prev, identity: p.identity } : prev))}
                    className="w-full rounded px-2 py-1.5 text-left text-sm text-gray-100 hover:bg-gray-800"
                  >
                    {p.name || p.identity}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function VoiceParticipantMuteDecorator() {
  const room = useRoomContext();
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const userVoiceStates = usePresenceStore((s) => s.userVoiceStates);
  const speakingUntilRef = useRef(new Map<string, number>());

  const getVoiceTiles = useCallback(
    () => Array.from(document.querySelectorAll('.glack-desktop-voice .lk-participant-tile')) as HTMLElement[],
    []
  );

  const resolveIdentity = useCallback((tile: HTMLElement): string | null => {
    const direct =
      tile.getAttribute('data-lk-participant-identity') ||
      tile.getAttribute('data-participant-identity') ||
      tile.dataset.lkParticipantIdentity ||
      tile.dataset.participantIdentity ||
      tile.dataset.identity;

    if (direct) return direct;

    const nested = tile.querySelector('[data-lk-participant-identity]') as HTMLElement | null;
    const nestedIdentity = nested?.getAttribute('data-lk-participant-identity');
    if (nestedIdentity) return nestedIdentity;

    const nameEl = tile.querySelector('.lk-participant-name') as HTMLElement | null;
    const nameText = (nameEl?.textContent || '').replace('🔇', '').trim().toLowerCase();
    if (!nameText || !room) return null;

    const participants = [room.localParticipant, ...Array.from(room.remoteParticipants.values())];
    const match = participants.find((p) => {
      const candidateName = (p.name || p.identity || '').trim().toLowerCase();
      return candidateName === nameText;
    });

    return match?.identity || null;
  }, [room]);

  useEffect(() => {
    if (!room) return;

    let rafId: number | null = null;
    const THRESHOLD = 0.0005;
    const HOLD_MS = 60;

    const tick = () => {
      const now = performance.now();
      const speakingUntil = speakingUntilRef.current;

      const participants = [
        room.localParticipant,
        ...Array.from(room.remoteParticipants.values()),
      ];

      participants.forEach((p) => {
        if (!p?.identity) return;
        const level = typeof p.audioLevel === 'number' ? p.audioLevel : 0;
        if (p.isSpeaking || level > THRESHOLD) {
          speakingUntil.set(p.identity, now + HOLD_MS);
        }
      });

      const tiles = getVoiceTiles();

      tiles.forEach((tile) => {
        const identity = resolveIdentity(tile);
        if (!identity) {
          tile.removeAttribute('data-glack-muted');
          tile.removeAttribute('data-glack-speaking');
          return;
        }

        const isLocal =
          identity === room.localParticipant.identity ||
          tile.classList.contains('lk-local-participant') ||
          tile.getAttribute('data-lk-local-participant') === 'true';

        const muted = isLocal
          ? myVoiceState.isMuted || myVoiceState.isDeafened
          : !!(userVoiceStates.get(identity)?.isMuted || userVoiceStates.get(identity)?.isDeafened);
        tile.setAttribute('data-glack-muted', muted ? 'true' : 'false');

        const active = (speakingUntil.get(identity) || 0) > now;
        tile.setAttribute('data-glack-speaking', active ? 'true' : 'false');
      });

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId != null) {
        window.cancelAnimationFrame(rafId);
      }
      speakingUntilRef.current.clear();
      const tiles = getVoiceTiles();
      tiles.forEach((tile) => {
        tile.removeAttribute('data-glack-speaking');
        tile.removeAttribute('data-glack-muted');
      });
    };
  }, [room, resolveIdentity, userVoiceStates, myVoiceState.isMuted, myVoiceState.isDeafened, getVoiceTiles]);

  return null;
}

function DiscordDesktopControlBar({ onLeave, onShowChat }: { onLeave: () => void; onShowChat?: () => void }) {
  const room = useRoomContext();
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const audioInputDeviceId = useSettingsStore((s) => s.audioInputDeviceId);
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId);
  const setAudioInputDeviceId = useSettingsStore((s) => s.setAudioInputDeviceId);
  const setAudioOutputDeviceId = useSettingsStore((s) => s.setAudioOutputDeviceId);
  const [cameraOn, setCameraOn] = useState(false);
  const [screenOn, setScreenOn] = useState(false);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);

  const syncFromRoom = useCallback(() => {
    if (!room?.localParticipant) return;
    const lp = room.localParticipant as unknown as {
      getTrackPublication?: (source: Track.Source) => { track?: unknown; isMuted?: boolean } | undefined;
    };

    const isSourceEnabled = (source: Track.Source) => {
      const pub = lp.getTrackPublication?.(source);
      return !!pub?.track && !pub?.isMuted;
    };

    setCameraOn(isSourceEnabled(Track.Source.Camera));
    setScreenOn(isSourceEnabled(Track.Source.ScreenShare));
  }, [room]);

  useEffect(() => {
    syncFromRoom();
    const timer = window.setInterval(syncFromRoom, 500);
    return () => window.clearInterval(timer);
  }, [syncFromRoom]);

  useEffect(() => {
    const loadDevices = async () => {
      let stream: MediaStream | null = null;
      try {
        // Keep the stream open during enumeration so Bluetooth devices appear in the list.
        if (navigator.mediaDevices?.getUserMedia) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          } catch {
            // ignore permission errors
          }
        }
        if (navigator.mediaDevices?.enumerateDevices) {
          const list = await navigator.mediaDevices.enumerateDevices();
          setDevices(list);
        }
      } catch {
        setDevices([]);
      } finally {
        stream?.getTracks().forEach((t) => t.stop());
      }
    };

    loadDevices().catch(() => {});
    const onChange = () => loadDevices().catch(() => {});
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
    };
  }, []);

  const audioInputs = useMemo(() => devices.filter((d) => d.kind === 'audioinput'), [devices]);
  const audioOutputs = useMemo(() => devices.filter((d) => d.kind === 'audiooutput'), [devices]);

  const toggleMute = () => {
    const nextMuted = !myVoiceState.isMuted;
    if (!nextMuted && myVoiceState.isDeafened) {
      setMyVoiceState({ isMuted: false, isDeafened: false });
      return;
    }
    setMyVoiceState({ isMuted: nextMuted });
  };

  const toggleDeafen = () => {
    const nextDeafened = !myVoiceState.isDeafened;
    setMyVoiceState(nextDeafened ? { isDeafened: true, isMuted: true } : { isDeafened: false });
  };

  const toggleCamera = async () => {
    if (!room?.localParticipant) return;
    const next = !cameraOn;
    await room.localParticipant.setCameraEnabled(next).catch(() => {});
    setCameraOn(next);
  };

  const toggleScreenShare = async () => {
    if (!room?.localParticipant) return;
    const next = !screenOn;
    await room.localParticipant.setScreenShareEnabled(next).catch(() => {});
    setScreenOn(next);
  };

  const commonBtn = 'rounded-lg border border-gray-700 bg-[#2b2d31] px-4 py-2 text-sm text-white transition hover:bg-[#3a3d44]';

  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-[80] flex justify-center px-4 pb-3">
      <div className="pointer-events-auto flex max-w-full items-center gap-2 overflow-x-auto rounded-xl border border-gray-800 bg-[#1e1f22]/95 p-2 shadow-2xl backdrop-blur">
        <button
          type="button"
          onClick={toggleMute}
          className={`${commonBtn} ${myVoiceState.isMuted ? 'border-red-500 bg-red-600/30 text-red-200' : ''}`}
        >
          {myVoiceState.isMuted ? 'Unmute' : 'Mute'}
        </button>
        <button
          type="button"
          onClick={toggleDeafen}
          className={`${commonBtn} ${myVoiceState.isDeafened ? 'border-red-500 bg-red-600/30 text-red-200' : ''}`}
        >
          {myVoiceState.isDeafened ? 'Undeafen' : 'Deafen'}
        </button>
        <button
          type="button"
          onClick={toggleCamera}
          className={`${commonBtn} ${cameraOn ? 'border-green-500 bg-green-600/20 text-green-200' : ''}`}
        >
          {cameraOn ? 'Camera On' : 'Camera'}
        </button>
        <button
          type="button"
          onClick={toggleScreenShare}
          className={`${commonBtn} ${screenOn ? 'border-green-500 bg-green-600/20 text-green-200' : ''}`}
        >
          {screenOn ? 'Stop Share' : 'Share Screen'}
        </button>
        <select
          value={audioInputDeviceId}
          onChange={(e) => {
            const value = e.target.value;
            setAudioInputDeviceId(value);
            room?.switchActiveDevice('audioinput', value || 'default').catch(() => {});
          }}
          className="max-w-44 rounded-lg border border-gray-700 bg-[#2b2d31] px-2 py-2 text-xs text-white"
          title="Audio input"
        >
          <option value="">Mic: Default</option>
          {audioInputs.map((d, i) => (
            <option key={`in-${d.deviceId || i}`} value={d.deviceId || ''}>
              {d.label || `Mic ${i + 1}`}
            </option>
          ))}
        </select>
        <select
          value={audioOutputDeviceId}
          onChange={(e) => {
            const value = e.target.value;
            setAudioOutputDeviceId(value);
            room?.switchActiveDevice('audiooutput', value || 'default').catch(() => {});
          }}
          className="max-w-44 rounded-lg border border-gray-700 bg-[#2b2d31] px-2 py-2 text-xs text-white"
          title="Audio output"
        >
          <option value="">Output: Default</option>
          {audioOutputs.map((d, i) => (
            <option key={`out-${d.deviceId || i}`} value={d.deviceId || ''}>
              {d.label || `Output ${i + 1}`}
            </option>
          ))}
        </select>
        {onShowChat && (
          <button
            type="button"
            onClick={onShowChat}
            className={`${commonBtn}`}
          >
            💬 Chat
          </button>
        )}
        <button
          type="button"
          onClick={onLeave}
          className="rounded-lg border border-red-500 bg-red-600/20 px-4 py-2 text-sm font-semibold text-red-200 transition hover:bg-red-600/35"
        >
          Leave
        </button>
      </div>
    </div>
  );
}

export function VoiceRoom({ channel, onShowChat }: VoiceRoomProps) {
  const [token, setToken] = useState<string | null>(null);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 768px)').matches : false
  );

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 768px)');
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const leaveVoice = usePresenceStore((s) => s.leaveVoice);
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const addVoiceParticipant = usePresenceStore((s) => s.addVoiceParticipant);
  const removeVoiceParticipant = usePresenceStore((s) => s.removeVoiceParticipant);
  const echoCancellation = useSettingsStore((s) => s.echoCancellation);
  const noiseSuppression = useSettingsStore((s) => s.noiseSuppression);
  const autoGainControl = useSettingsStore((s) => s.autoGainControl);
  const user = useAuthStore((s) => s.user);
  const { joinVoice, leaveVoice: wsLeaveVoice, sendVoiceStateUpdate } = useWebSocket();

  const roomOptions = useMemo(
    () => ({
      audioCaptureDefaults: {
        autoGainControl,
        echoCancellation,
        noiseSuppression,
      },
    }),
    [echoCancellation, noiseSuppression, autoGainControl]
  );

  const desktopControlBarReservedHeightPx = 88;

  const connect = useCallback(async () => {
    setIsConnecting(true);
    setError(null);

    try {
      const response = await voiceApi.getToken(channel.id);
      setToken(response.token);
      setServerUrl(response.server_url);
      setMyVoiceState({ channelId: channel.id });
      // Add self to voice participants immediately
      if (user) {
        addVoiceParticipant(channel.id, user);
      }
      joinVoice(channel.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect');
    } finally {
      setIsConnecting(false);
    }
  }, [channel.id, setMyVoiceState, joinVoice, addVoiceParticipant, user]);

  const disconnect = useCallback(() => {
    setToken(null);
    setServerUrl(null);
    // Remove self from voice participants
    if (user) {
      removeVoiceParticipant(channel.id, user.id);
    }
    leaveVoice();
    wsLeaveVoice();
  }, [leaveVoice, wsLeaveVoice, removeVoiceParticipant, channel.id, user]);

  // Auto-connect if already in this voice channel
  useEffect(() => {
    if (myVoiceState.channelId === channel.id && !token) {
      connect();
    }
  }, [channel.id, myVoiceState.channelId, token, connect]);

  useEffect(() => {
    if (!myVoiceState.channelId) return;
    sendVoiceStateUpdate({
      isMuted: myVoiceState.isMuted,
      isDeafened: myVoiceState.isDeafened,
      isScreenSharing: myVoiceState.isScreenSharing,
    });
  }, [
    myVoiceState.channelId,
    myVoiceState.isMuted,
    myVoiceState.isDeafened,
    myVoiceState.isScreenSharing,
    sendVoiceStateUpdate,
  ]);

  if (!token || !serverUrl) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center bg-channel text-white">
        <div className="text-center">
          <svg
            className="mx-auto h-16 w-16 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
            />
          </svg>
          <h2 className="mt-4 text-xl font-semibold">
            {channel.type === 'dm'
              ? `Private Call: ${channel.dm_user?.display_name || channel.name}`
              : `Voice Channel: ${channel.name}`}
          </h2>
          {channel.description && (
            <p className="mt-1 text-gray-400">{channel.description}</p>
          )}

          {error && (
            <div className="mt-4 rounded border border-red-500 bg-red-500/10 px-4 py-2 text-red-400">
              {error}
            </div>
          )}

          <button
            onClick={connect}
            disabled={isConnecting}
            className="mt-6 w-full max-w-xs rounded-xl bg-green-600 px-6 py-4 text-lg font-semibold text-white transition active:bg-green-700 hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
          >
            {isConnecting ? 'Connecting...' : 'Join Voice'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 min-h-0 flex-col overflow-hidden bg-channel">
      <LiveKitRoom
        token={token}
        serverUrl={serverUrl}
        connect={true}
        options={roomOptions}
        onDisconnected={disconnect}
        className="flex flex-1 min-h-0 flex-col overflow-hidden"
        data-lk-theme="default"
      >
        <RoomAudioStarter />
        <VoiceDeviceApplier />
        <VoiceAudioProcessingApplier />
        <VoiceInputThresholdGate />
        <VoiceAudioControls isMobile={isMobile} />
        <VoiceStateApplier />
        <VoiceActivityTracker />
        {isMobile ? (
          <MobileVoiceLayout onShowChat={onShowChat} />
        ) : (
          <>
            <style>{`
              .glack-desktop-voice {
                position: relative;
                height: 100%;
                min-height: 0;
                overflow: hidden;
              }
              .glack-desktop-voice .lk-video-conference {
                height: 100% !important;
                min-height: 0 !important;
                box-sizing: border-box !important;
                padding: 0 0 ${desktopControlBarReservedHeightPx}px 0 !important;
                overflow: hidden !important;
              }
              .glack-desktop-voice .lk-grid-layout {
                height: 100% !important;
                min-height: 0 !important;
              }
              .glack-desktop-voice .lk-focus-layout {
                height: 100% !important;
                min-height: 0 !important;
              }
              .glack-desktop-voice .lk-focus-layout,
              .glack-desktop-voice .lk-carousel,
              .glack-desktop-voice .lk-grid-layout {
                max-height: 100% !important;
              }
              .glack-desktop-voice .lk-control-bar { display: none !important; }
              .glack-desktop-voice .lk-participant-tile {
                transition: box-shadow 0ms linear, border-color 0ms linear, outline-color 0ms linear !important;
              }
              .glack-desktop-voice .lk-participant-tile[data-lk-speaking="true"],
              .glack-desktop-voice .lk-participant-tile.lk-speaking,
              .glack-desktop-voice .lk-participant-tile.lk-active-speaker {
                transition-duration: 0ms !important;
                animation-duration: 0ms !important;
                animation-timing-function: linear !important;
              }
              .glack-desktop-voice .lk-participant-tile[data-glack-speaking="true"] {
                box-shadow: 0 0 0 2px rgba(96, 165, 250, 0.95) !important;
                border-color: rgba(96, 165, 250, 0.95) !important;
              }
              .glack-desktop-voice .lk-participant-metadata .lk-audio-status { display: none !important; }
              .glack-desktop-voice .lk-participant-metadata [data-lk-muted="true"] { display: none !important; }
              .glack-desktop-voice[data-local-muted="true"] .lk-participant-tile.lk-local-participant .lk-participant-name::before,
              .glack-desktop-voice[data-local-muted="true"] .lk-participant-tile[data-lk-local-participant="true"] .lk-participant-name::before {
                content: "🔇 ";
                color: #fca5a5;
                font-weight: 700;
              }
              .glack-desktop-voice .lk-participant-tile[data-glack-muted="true"] .lk-participant-name::before {
                content: "🔇 ";
                color: #fca5a5;
                font-weight: 700;
              }
            `}</style>
            <div
              className="glack-desktop-voice relative flex-1 min-h-0 h-full overflow-hidden"
              data-local-muted={myVoiceState.isMuted || myVoiceState.isDeafened ? 'true' : 'false'}
            >
              <VideoConference />
              <VoiceParticipantMuteDecorator />
              <DiscordDesktopControlBar onLeave={disconnect} onShowChat={onShowChat} />
            </div>
          </>
        )}
        <VoiceAudioRenderer />
      </LiveKitRoom>
    </div>
  );
}
