import { useEffect } from 'react';
import { useMessageStore } from '../../store/messageStore';
import { MessageItem } from './MessageItem';
import { MessageInput } from './MessageInput';

interface ThreadPanelProps {
  channelId: string;
  mobileFullscreen?: boolean;
  onClose: () => void;
}

export function ThreadPanel({ channelId, mobileFullscreen = false, onClose }: ThreadPanelProps) {
  const activeThread = useMessageStore((s) => s.activeThread);
  const threadRootMessage = useMessageStore((s) => s.threadRootMessage);
  const threadMessages = useMessageStore((s) => s.threadMessages);
  const isLoadingThread = useMessageStore((s) => s.isLoadingThread);

  useEffect(() => {
    // Close thread if channel changes
    if (activeThread && activeThread.channelId !== channelId) {
      onClose();
    }
  }, [channelId, activeThread, onClose]);

  if (!activeThread || !threadRootMessage) {
    return null;
  }

  return (
    <aside className={mobileFullscreen ? 'h-[100dvh] w-full bg-chat-bg' : 'w-96 border-l border-channel-border bg-chat-bg'}>
      <div className="flex h-12 items-center justify-between border-b border-channel-border px-4">
        <h3 className="font-semibold text-sidebar-text">Thread</h3>
        <button
          onClick={onClose}
          className="rounded p-1 text-sidebar-muted hover:bg-message-hover hover:text-sidebar-text"
          aria-label="Close thread"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className={mobileFullscreen ? 'flex h-[calc(100dvh-3rem)] flex-col' : 'flex h-[calc(100%-3rem)] flex-col'}>
        <div className="flex-1 overflow-y-auto px-4 py-2">
          {isLoadingThread ? (
            <div className="flex items-center justify-center py-8">
              <div className="text-sm text-gray-500">Loading thread...</div>
            </div>
          ) : (
            <>
              {/* Root message */}
              <div className="mb-4 border-b border-gray-200 pb-4">
                <MessageItem
                  message={threadRootMessage}
                  showAvatar={true}
                  allMessages={[threadRootMessage, ...threadMessages]}
                />
              </div>

              {/* Thread replies */}
              {threadMessages.length === 0 ? (
                <div className="py-8 text-center text-sm text-gray-500">
                  No replies yet. Start the conversation!
                </div>
              ) : (
                <div className="space-y-1">
                  {threadMessages.map((message, index) => {
                    const prevMessage = threadMessages[index - 1];
                    const showAvatar = !prevMessage || prevMessage.user_id !== message.user_id;
                    return (
                      <MessageItem
                        key={message.id}
                        message={message}
                        showAvatar={showAvatar}
                        allMessages={[threadRootMessage, ...threadMessages]}
                      />
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Thread input */}
        <div className="border-t border-gray-200">
          <MessageInput channelId={channelId} threadMode />
        </div>
      </div>
    </aside>
  );
}
