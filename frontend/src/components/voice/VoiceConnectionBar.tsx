import { usePresenceStore } from '../../store/presenceStore';
import { useChannelStore } from '../../store/channelStore';
import { useWebSocket } from '../../hooks/useWebSocket';

export function VoiceConnectionBar({ onReturnToCall }: { onReturnToCall?: () => void } = {}) {
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const leaveVoice = usePresenceStore((s) => s.leaveVoice);
  const channels = useChannelStore((s) => s.channels);
  const { leaveVoice: wsLeaveVoice } = useWebSocket();

  const channel = channels.find((c) => c.id === myVoiceState.channelId);

  if (!channel) return null;

  const handleDisconnect = () => {
    leaveVoice();
    wsLeaveVoice();
  };

  const handleToggleMute = () => {
    const nextMuted = !myVoiceState.isMuted;
    if (!nextMuted && myVoiceState.isDeafened) {
      usePresenceStore.getState().setMyVoiceState({ isMuted: false, isDeafened: false });
      return;
    }
    usePresenceStore.getState().setMyVoiceState({ isMuted: nextMuted });
  };

  const handleToggleDeafen = () => {
    const nextDeafened = !myVoiceState.isDeafened;
    usePresenceStore
      .getState()
      .setMyVoiceState(nextDeafened ? { isDeafened: true, isMuted: true } : { isDeafened: false });
  };

  return (
    <div className="flex items-center justify-between border-t border-gray-700 bg-channel-hover px-4 py-2 text-white">
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
          <span className="text-sm font-medium text-green-400">
            Voice Connected
          </span>
        </div>
        <span className="text-sm text-gray-400">
          {channel.type === 'dm'
            ? `@${channel.dm_user?.display_name || channel.name}`
            : `#${channel.name}`}
        </span>
      </div>

      <div className="flex items-center gap-2">
        {/* Return to call button */}
        {onReturnToCall && (
          <button
            onClick={onReturnToCall}
            className="rounded-lg px-3 py-2 text-sm font-medium text-green-400 transition hover:bg-gray-700 hover:text-green-300 active:scale-95"
            title="Return to call"
          >
            📹 Return to Call
          </button>
        )}
        {/* Mute button */}
        <button
          onClick={handleToggleMute}
          className={`rounded-lg p-3 transition active:scale-95 ${
            myVoiceState.isMuted
              ? 'bg-red-500/20 text-red-400'
              : 'text-gray-400 hover:bg-gray-700 hover:text-white'
          }`}
          title={myVoiceState.isMuted ? 'Unmute' : 'Mute'}
        >
          {myVoiceState.isMuted ? (
            <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM12.293 7.293a1 1 0 011.414 0L15 8.586l1.293-1.293a1 1 0 111.414 1.414L16.414 10l1.293 1.293a1 1 0 01-1.414 1.414L15 11.414l-1.293 1.293a1 1 0 01-1.414-1.414L13.586 10l-1.293-1.293a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          ) : (
            <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM14.657 2.929a1 1 0 011.414 0A9.972 9.972 0 0119 10a9.972 9.972 0 01-2.929 7.071 1 1 0 01-1.414-1.414A7.971 7.971 0 0017 10c0-2.21-.894-4.208-2.343-5.657a1 1 0 010-1.414zm-2.829 2.828a1 1 0 011.415 0A5.983 5.983 0 0115 10a5.984 5.984 0 01-1.757 4.243 1 1 0 01-1.415-1.415A3.984 3.984 0 0013 10a3.983 3.983 0 00-1.172-2.828 1 1 0 010-1.415z"
                clipRule="evenodd"
              />
            </svg>
          )}
        </button>

        {/* Deafen button */}
        <button
          onClick={handleToggleDeafen}
          className={`rounded-lg p-3 transition active:scale-95 ${
            myVoiceState.isDeafened
              ? 'bg-red-500/20 text-red-400'
              : 'text-gray-400 hover:bg-gray-700 hover:text-white'
          }`}
          title={myVoiceState.isDeafened ? 'Undeafen' : 'Deafen'}
        >
          {myVoiceState.isDeafened ? (
            <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M9.383 3.076A1 1 0 0110 4v12a1 1 0 01-1.707.707L4.586 13H2a1 1 0 01-1-1V8a1 1 0 011-1h2.586l3.707-3.707a1 1 0 011.09-.217zM12.293 7.293a1 1 0 011.414 0L15 8.586l1.293-1.293a1 1 0 111.414 1.414L16.414 10l1.293 1.293a1 1 0 01-1.414 1.414L15 11.414l-1.293 1.293a1 1 0 01-1.414-1.414L13.586 10l-1.293-1.293a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          ) : (
            <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z" />
            </svg>
          )}
        </button>

        {/* Disconnect button */}
        <button
          onClick={handleDisconnect}
          className="rounded-lg bg-red-600 p-3 text-white transition active:scale-95 hover:bg-red-700"
          title="Disconnect"
        >
          <svg className="h-6 w-6" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M3 5a2 2 0 012-2h10a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V5zm11 1H6v8h8V6z"
              clipRule="evenodd"
            />
          </svg>
        </button>
      </div>
    </div>
  );
}
