import { useEffect } from 'react';
import { useRoomContext } from '@livekit/components-react';
import { RoomEvent, type Participant } from 'livekit-client';
import { usePresenceStore } from '../../store/presenceStore';
import { useSettingsStore } from '../../store/settingsStore';

export function VoiceActivityTracker() {
  const room = useRoomContext();
  const setUserSpeaking = usePresenceStore((s) => s.setUserSpeaking);
  const voiceInputSensitivity = useSettingsStore((s) => s.voiceInputSensitivity);

  useEffect(() => {
    if (!room) return;

    let previous = new Set<string>();
    const normalizedSensitivity = Math.max(0, Math.min(1, voiceInputSensitivity / 100));
    const threshold = 0.003 + Math.pow(normalizedSensitivity, 2) * 0.12;

    const applySpeakers = (speakers: Participant[]) => {
      const next = new Set<string>();
      speakers.forEach((participant) => {
        if (!participant?.identity) return;
        const level = typeof participant.audioLevel === 'number' ? participant.audioLevel : 1;
        if (level >= threshold) {
          next.add(participant.identity);
        }
      });

      previous.forEach((userId) => {
        if (!next.has(userId)) {
          setUserSpeaking(userId, false);
        }
      });

      next.forEach((userId) => {
        setUserSpeaking(userId, true);
      });

      previous = next;
    };

    applySpeakers(room.activeSpeakers);
    room.on(RoomEvent.ActiveSpeakersChanged, applySpeakers);

    return () => {
      room.off(RoomEvent.ActiveSpeakersChanged, applySpeakers);
      previous.forEach((userId) => setUserSpeaking(userId, false));
    };
  }, [room, setUserSpeaking, voiceInputSensitivity]);

  return null;
}
