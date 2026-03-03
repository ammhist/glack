import { useEffect, useState } from 'react';
import { pinsApi } from '../../api/pins';
import { MessageItem } from './MessageItem';
import type { Message } from '../../types';

interface PinnedMessagesPanelProps {
  channelId: string;
  mobileFullscreen?: boolean;
  onClose: () => void;
  onJumpToMessage?: (messageId: string) => void;
}

export function PinnedMessagesPanel({ channelId, mobileFullscreen = false, onClose, onJumpToMessage }: PinnedMessagesPanelProps) {
  const [pinnedMessages, setPinnedMessages] = useState<Message[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchPins = async () => {
      setIsLoading(true);
      try {
        const response = await pinsApi.list(channelId);
        const messages = response.pins.map(pin => pin.message).filter((msg): msg is Message => !!msg);
        setPinnedMessages(messages);
      } catch (error) {
        console.error('Failed to fetch pinned messages:', error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchPins();
  }, [channelId]);

  return (
    <aside className={mobileFullscreen ? 'h-[100dvh] w-full bg-chat-bg' : 'w-96 border-l border-channel-border bg-chat-bg'}>
      <div className="flex h-12 items-center justify-between border-b border-gray-200 px-4">
        <h3 className="font-semibold text-gray-900">Pinned Messages</h3>
        <button
          onClick={onClose}
          className="rounded p-1 text-sidebar-muted hover:bg-message-hover hover:text-sidebar-text"
          aria-label="Close pinned messages"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className={mobileFullscreen ? 'h-[calc(100dvh-3rem)] overflow-y-auto' : 'h-[calc(100%-3rem)] overflow-y-auto'}>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <div className="text-sm text-gray-500">Loading pinned messages...</div>
          </div>
        ) : pinnedMessages.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-gray-500">
            No pinned messages yet
          </div>
        ) : (
          <div className="space-y-1 px-4 py-2">
            {pinnedMessages.map((message) => (
              <div key={message.id} className="border-b border-gray-100 pb-2 last:border-b-0">
                <MessageItem
                  message={message}
                  showAvatar={true}
                  allMessages={pinnedMessages}
                />
                {onJumpToMessage && (
                  <button
                    onClick={() => onJumpToMessage(message.id)}
                    className="mt-1 text-xs text-blue-600 hover:underline"
                  >
                    Jump to message
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
