import {
  useParticipants,
  useIsSpeaking,
  useTracks,
  VideoTrack,
  TrackToggle,
  DisconnectButton,
  useRoomContext,
} from '@livekit/components-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Track, type Participant, type TrackPublication } from 'livekit-client';
import { usePresenceStore } from '../../store/presenceStore';
import { useSettingsStore } from '../../store/settingsStore';
import { normalizeMediaUrl } from '../../utils/mediaUrl';

type TileMode = 'camera' | 'screen' | 'avatar';

interface ParticipantTileProps {
  participant: Participant;
  cameraTrack?: TrackPublication;
  screenTrack?: TrackPublication;
  displayName?: string;
  avatarUrl?: string;
  mode?: TileMode;
  fullScreen?: boolean;
  onClick?: () => void;
  canFlipCamera?: boolean;
  onFlipCamera?: () => void;
  isFlippingCamera?: boolean;
}

function ParticipantTile({
  participant,
  cameraTrack,
  screenTrack,
  displayName,
  avatarUrl,
  mode,
  fullScreen = false,
  onClick,
  canFlipCamera = false,
  onFlipCamera,
  isFlippingCamera = false,
}: ParticipantTileProps) {
  const isSpeaking = useIsSpeaking(participant);
  const name = displayName || participant.name || participant.identity || '?';

  const resolvedMode: TileMode = useMemo(() => {
    if (mode) return mode;
    if (screenTrack?.track && !screenTrack.isMuted) return 'screen';
    if (cameraTrack?.track && !cameraTrack.isMuted) return 'camera';
    return 'avatar';
  }, [mode, screenTrack, cameraTrack]);

  const publication = resolvedMode === 'screen' ? screenTrack : cameraTrack;
  const hasVideo = !!publication?.track && !publication.isMuted;
  const trackSource = resolvedMode === 'screen' ? Track.Source.ScreenShare : Track.Source.Camera;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex flex-col items-center justify-center overflow-hidden rounded-2xl bg-gray-800 ${
        hasVideo ? '' : 'p-4'
      } ${isSpeaking ? 'ring-2 ring-green-500' : ''} ${
        fullScreen ? 'h-full w-full' : ''
      } ${onClick ? 'cursor-pointer active:opacity-95' : 'cursor-default'}`}
    >
      {hasVideo ? (
        <>
          <VideoTrack
            trackRef={{
              participant,
              publication,
              source: trackSource,
            }}
            className="h-full w-full object-cover"
            style={fullScreen ? undefined : { aspectRatio: '1' }}
          />
          {/* Name overlay on video */}
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-2 pb-2 pt-6">
            <span className="truncate text-xs font-medium text-white">
              {resolvedMode === 'screen' ? `${name} (Screen)` : name}
            </span>
          </div>

          {participant.isLocal && resolvedMode === 'camera' && canFlipCamera && onFlipCamera && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFlipCamera();
              }}
              disabled={isFlippingCamera}
              className="absolute right-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white backdrop-blur active:scale-95 disabled:opacity-60"
              title="Flip camera"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7h10l-2-2m2 2l-2 2M20 17H10l2 2m-2-2l2-2" />
              </svg>
            </button>
          )}
        </>
      ) : (
        <>
          {avatarUrl ? (
            <img
              src={avatarUrl}
              alt={name}
              className="h-16 w-16 rounded-full object-cover"
              loading="eager"
            />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-sidebar-active text-2xl font-bold text-white">
              {name[0]?.toUpperCase() || '?'}
            </div>
          )}
          <span className="mt-2 max-w-full truncate px-2 text-sm font-medium text-white">
            {name}
          </span>
          {isSpeaking && (
            <div className="mt-1.5 h-1.5 w-8 animate-pulse rounded-full bg-green-500" />
          )}
        </>
      )}
    </button>
  );
}

export function MobileVoiceLayout({ onShowChat }: { onShowChat?: () => void } = {}) {
  const room = useRoomContext();
  const participants = useParticipants();
  const cameraTracks = useTracks([Track.Source.Camera]);
  const screenTracks = useTracks([Track.Source.ScreenShare]);
  const currentVoiceChannelId = usePresenceStore((s) => s.myVoiceState.channelId);
  const isMuted = usePresenceStore((s) => s.myVoiceState.isMuted);
  const isDeafened = usePresenceStore((s) => s.myVoiceState.isDeafened);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const voiceParticipants = usePresenceStore((s) =>
    currentVoiceChannelId ? (s.voiceParticipants.get(currentVoiceChannelId) || []) : []
  );
  const [focused, setFocused] = useState<{ identity: string; mode: TileMode } | null>(null);
  const [activeVideoDeviceId, setActiveVideoDeviceId] = useState<string | null>(null);
  const [isFlippingCamera, setIsFlippingCamera] = useState(false);
  const [videoInputCount, setVideoInputCount] = useState(0);
  const [showAudioSettings, setShowAudioSettings] = useState(false);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [isLoadingDevices, setIsLoadingDevices] = useState(false);
  const audioInputDeviceId = useSettingsStore((s) => s.audioInputDeviceId);
  const audioOutputDeviceId = useSettingsStore((s) => s.audioOutputDeviceId);
  const setAudioInputDeviceId = useSettingsStore((s) => s.setAudioInputDeviceId);
  const setAudioOutputDeviceId = useSettingsStore((s) => s.setAudioOutputDeviceId);

  const loadAudioDevices = useCallback(async () => {
    setIsLoadingDevices(true);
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
        setAudioDevices(list.filter((d) => d.kind === 'audioinput' || d.kind === 'audiooutput'));
      }
    } catch {
      setAudioDevices([]);
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
      setIsLoadingDevices(false);
    }
  }, []);

  const handleOpenAudioSettings = () => {
    setShowAudioSettings(true);
    loadAudioDevices().catch(() => {});
  };

  const nameByIdentity = useMemo(() => {
    const map = new Map<string, string>();
    voiceParticipants.forEach((u) => {
      map.set(u.id, u.display_name || u.username || u.id);
    });
    return map;
  }, [voiceParticipants]);

  const avatarByIdentity = useMemo(() => {
    const map = new Map<string, string>();
    voiceParticipants.forEach((u) => {
      if (u.avatar_url) {
        map.set(u.id, normalizeMediaUrl(u.avatar_url));
      }
    });
    return map;
  }, [voiceParticipants]);

  // Build a map of participant identity -> camera track publication
  const cameraByIdentity = new Map<string, TrackPublication>();
  for (const trackRef of cameraTracks) {
    if (trackRef.participant && trackRef.publication) {
      cameraByIdentity.set(trackRef.participant.identity, trackRef.publication);
    }
  }

  // Build a map of participant identity -> screenshare track publication
  const screenByIdentity = new Map<string, TrackPublication>();
  for (const trackRef of screenTracks) {
    if (trackRef.participant && trackRef.publication) {
      screenByIdentity.set(trackRef.participant.identity, trackRef.publication);
    }
  }

  useEffect(() => {
    if (!focused) return;
    const exists = participants.some((p) => p.identity === focused.identity);
    if (!exists) {
      setFocused(null);
    }
  }, [focused, participants]);

  useEffect(() => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        const videos = devices.filter((d) => d.kind === 'videoinput');
        setVideoInputCount(videos.length);
        if (videos.length > 0) {
          setActiveVideoDeviceId((prev) => prev || videos[0].deviceId);
        }
      })
      .catch(() => {});
  }, []);

  const handleFlipCamera = async () => {
    if (isFlippingCamera || !navigator.mediaDevices?.enumerateDevices) return;
    setIsFlippingCamera(true);
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videos = devices.filter((d) => d.kind === 'videoinput');
      setVideoInputCount(videos.length);
      if (videos.length < 2) return;

      const currentIndex = activeVideoDeviceId
        ? videos.findIndex((d) => d.deviceId === activeVideoDeviceId)
        : 0;
      const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % videos.length : 1;
      const nextDevice = videos[nextIndex];
      if (!nextDevice?.deviceId) return;

      await room.switchActiveDevice('videoinput', nextDevice.deviceId);
      setActiveVideoDeviceId(nextDevice.deviceId);
    } catch {
      // ignore device switch errors on unsupported browsers/devices
    } finally {
      setIsFlippingCamera(false);
    }
  };

  const focusedParticipant = focused
    ? participants.find((p) => p.identity === focused.identity)
    : undefined;

  const localCameraOn = useMemo(() => {
    const local = cameraTracks.find((t) => t.participant?.isLocal);
    if (!local?.publication) return false;
    return !!local.publication.track && !local.publication.isMuted;
  }, [cameraTracks]);

  const canFlipCamera = localCameraOn && videoInputCount > 1;

  const focusedCameraTrack = focusedParticipant
    ? cameraByIdentity.get(focusedParticipant.identity)
    : undefined;

  const focusedScreenTrack = focusedParticipant
    ? screenByIdentity.get(focusedParticipant.identity)
    : undefined;

  const handleToggleMute = () => {
    const nextMuted = !isMuted;
    if (!nextMuted && isDeafened) {
      setMyVoiceState({ isMuted: false, isDeafened: false });
      return;
    }
    setMyVoiceState({ isMuted: nextMuted });
  };

  const handleToggleDeafen = () => {
    const nextDeafened = !isDeafened;
    setMyVoiceState(nextDeafened ? { isDeafened: true, isMuted: true } : { isDeafened: false });
  };

  return (
    <div className="flex flex-1 flex-col">
      {focused && focusedParticipant ? (
        <div className="relative flex-1 p-2">
          <ParticipantTile
            participant={focusedParticipant}
            cameraTrack={focusedCameraTrack}
            screenTrack={focusedScreenTrack}
            displayName={nameByIdentity.get(focusedParticipant.identity)}
            avatarUrl={avatarByIdentity.get(focusedParticipant.identity)}
            mode={focused.mode}
            fullScreen
            canFlipCamera={canFlipCamera}
            onFlipCamera={handleFlipCamera}
            isFlippingCamera={isFlippingCamera}
          />

          <button
            type="button"
            onClick={() => setFocused(null)}
            className="absolute left-4 top-4 rounded-full bg-black/60 px-4 py-2 text-sm font-medium text-white backdrop-blur"
          >
            ← Back
          </button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-4">
          <div className="grid grid-cols-2 gap-3">
            {participants.map((participant) => {
              const hasScreen = !!screenByIdentity.get(participant.identity)?.track;
              const hasCamera = !!cameraByIdentity.get(participant.identity)?.track;

              if (hasScreen) {
                return (
                  <ParticipantTile
                    key={`${participant.identity}-screen`}
                    participant={participant}
                    cameraTrack={cameraByIdentity.get(participant.identity)}
                    screenTrack={screenByIdentity.get(participant.identity)}
                    displayName={nameByIdentity.get(participant.identity)}
                    avatarUrl={avatarByIdentity.get(participant.identity)}
                    mode="screen"
                    onClick={() => setFocused({ identity: participant.identity, mode: 'screen' })}
                    canFlipCamera={canFlipCamera}
                    onFlipCamera={handleFlipCamera}
                    isFlippingCamera={isFlippingCamera}
                  />
                );
              }

              return (
                <ParticipantTile
                  key={participant.identity}
                  participant={participant}
                  cameraTrack={cameraByIdentity.get(participant.identity)}
                  displayName={nameByIdentity.get(participant.identity)}
                  avatarUrl={avatarByIdentity.get(participant.identity)}
                  mode={hasCamera ? 'camera' : 'avatar'}
                  onClick={() =>
                    setFocused({
                      identity: participant.identity,
                      mode: hasCamera ? 'camera' : 'avatar',
                    })
                  }
                  canFlipCamera={canFlipCamera}
                  onFlipCamera={handleFlipCamera}
                  isFlippingCamera={isFlippingCamera}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* Audio device settings bottom sheet */}
      {showAudioSettings && (
        <div
          className="fixed inset-0 z-50 flex flex-col justify-end"
          onClick={() => setShowAudioSettings(false)}
        >
          <div
            className="rounded-t-2xl border-t border-gray-700 bg-gray-900 px-4 pb-8 pt-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <span className="text-base font-semibold text-white">Audio Devices</span>
              <button
                type="button"
                onClick={() => setShowAudioSettings(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-700 text-gray-300 active:bg-gray-600"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            {isLoadingDevices ? (
              <p className="py-4 text-center text-sm text-gray-400">Loading devices…</p>
            ) : (
              <div className="flex flex-col gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-gray-400">Microphone</label>
                  <select
                    value={audioInputDeviceId}
                    onChange={(e) => {
                      const value = e.target.value;
                      setAudioInputDeviceId(value);
                      room?.switchActiveDevice('audioinput', value || 'default').catch(() => {});
                    }}
                    className="w-full rounded-lg border border-gray-600 bg-gray-800 px-3 py-3 text-sm text-white"
                  >
                    <option value="">Default microphone</option>
                    {audioDevices
                      .filter((d) => d.kind === 'audioinput')
                      .map((d, i) => (
                        <option key={`in-${d.deviceId || i}`} value={d.deviceId || ''}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-gray-400">Speaker / Output</label>
                  <select
                    value={audioOutputDeviceId}
                    onChange={(e) => {
                      const value = e.target.value;
                      setAudioOutputDeviceId(value);
                      room?.switchActiveDevice('audiooutput', value || 'default').catch(() => {});
                      // Fallback: apply setSinkId directly on all audio/video elements
                      const mediaEls = Array.from(
                        document.querySelectorAll('audio,video')
                      ) as Array<HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }>;
                      mediaEls.forEach((el) => {
                        if (typeof el.setSinkId === 'function') {
                          el.setSinkId(value || 'default').catch(() => {});
                        }
                      });
                    }}
                    className="w-full rounded-lg border border-gray-600 bg-gray-800 px-3 py-3 text-sm text-white"
                  >
                    <option value="">Default speaker</option>
                    {audioDevices
                      .filter((d) => d.kind === 'audiooutput')
                      .map((d, i) => (
                        <option key={`out-${d.deviceId || i}`} value={d.deviceId || ''}>
                          {d.label || `Speaker ${i + 1}`}
                        </option>
                      ))}
                  </select>
                  {audioDevices.filter((d) => d.kind === 'audiooutput').length === 0 && (
                    <p className="mt-1.5 text-xs text-gray-500">
                      Output selection is not supported by your browser or no devices were found.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Control bar with large touch targets */}
      <div className="flex items-center justify-center gap-6 border-t border-gray-700 bg-channel-hover px-4 py-5">
        <button
          type="button"
          onClick={handleToggleMute}
          className={`flex h-14 w-14 items-center justify-center rounded-full text-white transition active:scale-95 ${
            isMuted ? 'bg-red-600 active:bg-red-700' : 'bg-gray-700 active:bg-gray-600'
          }`}
          title={isMuted ? 'Unmute' : 'Mute'}
        >
          {isMuted ? (
            <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
              <path d="M9 4a1 1 0 00-2 0v4.586L5.707 7.293A1 1 0 104.293 8.707l9 9a1 1 0 001.414-1.414l-1.29-1.29A5 5 0 0015 10a1 1 0 10-2 0 3.001 3.001 0 01-.81 2.067L9 8.879V4z" />
              <path d="M5 10a1 1 0 10-2 0 7 7 0 005.999 6.928V19H7a1 1 0 100 2h6a1 1 0 100-2h-2v-2.072a6.95 6.95 0 002.24-.829l-1.52-1.52A4.973 4.973 0 0110 15a5 5 0 01-5-5z" />
            </svg>
          ) : (
            <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10 2a3 3 0 00-3 3v5a3 3 0 006 0V5a3 3 0 00-3-3z" />
              <path d="M5 9a1 1 0 112 0 3 3 0 006 0 1 1 0 112 0 5 5 0 01-4 4.9V16h2a1 1 0 110 2H7a1 1 0 010-2h2v-2.1A5 5 0 015 9z" />
            </svg>
          )}
        </button>
        <button
          type="button"
          onClick={handleToggleDeafen}
          className={`flex h-14 w-14 items-center justify-center rounded-full text-white transition active:scale-95 ${
            isDeafened ? 'bg-red-600 active:bg-red-700' : 'bg-gray-700 active:bg-gray-600'
          }`}
          title={isDeafened ? 'Undeafen' : 'Deafen'}
        >
          <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
            <path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z" />
          </svg>
        </button>
        <TrackToggle
          source={Track.Source.Camera}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-700 text-white transition active:scale-95 active:bg-gray-600"
        />
        <button
          type="button"
          onClick={handleOpenAudioSettings}
          className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-700 text-white transition active:scale-95 active:bg-gray-600"
          title="Audio settings"
        >
          <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
        </button>
        {onShowChat && (
          <button
            type="button"
            onClick={onShowChat}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-700 text-white transition active:scale-95 active:bg-gray-600"
            title="View chat"
          >
            <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
            </svg>
          </button>
        )}
        <DisconnectButton className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white transition active:scale-95 active:bg-red-700">
          <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M3 5a2 2 0 012-2h10a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V5zm11 1H6v8h8V6z"
              clipRule="evenodd"
            />
          </svg>
        </DisconnectButton>
      </div>
    </div>
  );
}
