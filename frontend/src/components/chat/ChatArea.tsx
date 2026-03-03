import { useEffect, useState } from 'react';
import { useChannelStore } from '../../store/channelStore';
import { useMessageStore } from '../../store/messageStore';
import { useWebSocket } from '../../hooks/useWebSocket';
import { usePresenceStore } from '../../store/presenceStore';
import { MessageList } from './MessageList';
import { MessageInput } from './MessageInput';
import { PinnedMessagesPanel } from './PinnedMessagesPanel';
import { ThreadPanel } from './ThreadPanel';

export function ChatArea() {
  const [showPins, setShowPins] = useState(false);
  const [mountedTextChannelIds, setMountedTextChannelIds] = useState<string[]>([]);
  const selectedChannelId = useChannelStore((s) => s.selectedChannelId);
  const channels = useChannelStore((s) => s.channels);
  const selectedChannel = channels.find((c) => c.id === selectedChannelId);
  const myVoiceState = usePresenceStore((s) => s.myVoiceState);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const fetchMessages = useMessageStore((s) => s.fetchMessages);
  const activeThread = useMessageStore((s) => s.activeThread);
  const closeThread = useMessageStore((s) => s.closeThread);
  const { subscribeChannel, unsubscribeChannel } = useWebSocket();
  const showThread = activeThread?.channelId === selectedChannelId;

  useEffect(() => {
    if (selectedChannelId) {
      subscribeChannel(selectedChannelId);
      if (selectedChannel?.type === 'text' || selectedChannel?.type === 'dm') {
        fetchMessages(selectedChannelId);
      }

      return () => {
        unsubscribeChannel(selectedChannelId);
      };
    }
  }, [selectedChannelId, selectedChannel?.type, fetchMessages, subscribeChannel, unsubscribeChannel]);

  useEffect(() => {
    if (!selectedChannel || (selectedChannel.type !== 'text' && selectedChannel.type !== 'dm')) {
      return;
    }

    setMountedTextChannelIds((prev) =>
      prev.includes(selectedChannel.id) ? prev : [...prev, selectedChannel.id]
    );
  }, [selectedChannel]);

  if (!selectedChannel) {
    return (
      <div className="flex flex-1 items-center justify-center bg-chat-bg">
        <div className="text-center text-gray-500">
          <svg
            className="mx-auto h-12 w-12 text-gray-400"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
            />
          </svg>
          <p className="mt-2">Select a channel to start chatting</p>
        </div>
      </div>
    );
  }

  // Voice and whiteboard channel UIs are rendered from AppLayout
  if (selectedChannel.type === 'voice' || selectedChannel.type === 'whiteboard') {
    return null;
  }

  // Text channel
  const isDm = selectedChannel.type === 'dm';
  const inDmCall = isDm && myVoiceState.channelId === selectedChannel.id;

  return (
    <div className="flex min-h-0 flex-1 bg-chat-bg">
      <div className="flex min-h-0 flex-1 flex-col">
      {/* Mobile quick actions */}
      <div className="flex h-10 items-center justify-end gap-2 border-b border-channel-border px-3 md:hidden">
        {isDm && (
          <button
            type="button"
            onClick={() => {
              if (inDmCall) return;
              setMyVoiceState({ channelId: selectedChannel.id });
            }}
            className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover"
            title="Start private call"
          >
            {inDmCall ? 'In call' : 'Call'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowPins((v) => !v)}
          className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover"
        >
          {showPins ? 'Hide pins' : 'Pins'}
        </button>
      </div>

      {/* Channel header */}
      {/* Hidden on mobile where AppLayout provides the header */}
      <div className="hidden h-12 items-center border-b border-channel-border px-4 md:flex">
        {selectedChannel.type === 'dm' ? (
          <svg className="mr-2 h-5 w-5 text-gray-500" fill="currentColor" viewBox="0 0 20 20">
            <path d="M10 2a4 4 0 100 8 4 4 0 000-8zM4 14a6 6 0 1112 0v1a1 1 0 01-1 1H5a1 1 0 01-1-1v-1z" />
          </svg>
        ) : (
          <svg className="mr-2 h-5 w-5 text-gray-500" fill="currentColor" viewBox="0 0 20 20">
            <path
              fillRule="evenodd"
              d="M9.243 3.03a1 1 0 01.727 1.213L9.53 6h2.94l.56-2.243a1 1 0 111.94.486L14.53 6H17a1 1 0 110 2h-2.97l-1 4H15a1 1 0 110 2h-2.47l-.56 2.242a1 1 0 11-1.94-.485L10.47 14H7.53l-.56 2.242a1 1 0 11-1.94-.485L5.47 14H3a1 1 0 110-2h2.97l1-4H5a1 1 0 110-2h2.47l.56-2.243a1 1 0 011.213-.727zM9.03 8l-1 4h2.94l1-4H9.03z"
              clipRule="evenodd"
            />
          </svg>
        )}
        <h2 className="font-semibold text-sidebar-text">
          {selectedChannel.type === 'dm'
            ? (selectedChannel.dm_user?.display_name || selectedChannel.name)
            : selectedChannel.name}
        </h2>
        {selectedChannel.description && (
          <span className="ml-2 text-sm text-gray-500">
            | {selectedChannel.description}
          </span>
        )}

        {isDm && (
          <button
            type="button"
            onClick={() => {
              if (inDmCall) return;
              setMyVoiceState({ channelId: selectedChannel.id });
            }}
            className="ml-auto mr-2 rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover"
            title="Start private call"
          >
            {inDmCall ? 'In call' : 'Call'}
          </button>
        )}

        <button
          type="button"
          onClick={() => setShowPins((v) => !v)}
          className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover"
        >
          {showPins ? 'Hide pins' : 'Pins'}
        </button>
      </div>

      {/* Messages */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {mountedTextChannelIds
          .filter((id) => {
            const ch = channels.find((c) => c.id === id);
            return !!ch && (ch.type === 'text' || ch.type === 'dm');
          })
          .map((id) => (
            <div key={id} className={id === selectedChannel.id ? 'absolute inset-0 block' : 'absolute inset-0 hidden'}>
              <MessageList channelId={id} isActive={id === selectedChannel.id} />
            </div>
          ))}
      </div>

      {/* Input */}
      <MessageInput channelId={selectedChannel.id} />
      </div>

      {showThread && (
        <div className="fixed inset-0 z-[75] lg:hidden">
          <button
            type="button"
            onClick={closeThread}
            className="absolute inset-0 bg-black/40"
            aria-label="Close thread"
          />
          <div className="relative h-full w-full">
            <ThreadPanel
              channelId={selectedChannel.id}
              mobileFullscreen
              onClose={closeThread}
            />
          </div>
        </div>
      )}

      {showPins && (
        <div className="fixed inset-0 z-[75] lg:hidden">
          <button
            type="button"
            onClick={() => setShowPins(false)}
            className="absolute inset-0 bg-black/40"
            aria-label="Close pinned messages"
          />
          <div className="relative h-full w-full">
            <PinnedMessagesPanel
              channelId={selectedChannel.id}
              mobileFullscreen
              onClose={() => setShowPins(false)}
              onJumpToMessage={(messageId) => {
                document.getElementById(`msg-${messageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                setShowPins(false);
              }}
            />
          </div>
        </div>
      )}

      {showThread && (
        <div className="hidden lg:block">
          <ThreadPanel
            channelId={selectedChannel.id}
            onClose={closeThread}
          />
        </div>
      )}

      {showPins && (
        <div className="hidden lg:block">
          <PinnedMessagesPanel
            channelId={selectedChannel.id}
            onClose={() => setShowPins(false)}
            onJumpToMessage={(messageId) => {
              document.getElementById(`msg-${messageId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              setShowPins(false);
            }}
          />
        </div>
      )}
    </div>
  );
}
