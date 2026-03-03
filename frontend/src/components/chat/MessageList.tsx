import { useEffect, useRef, useState } from 'react';
import { useMessageStore } from '../../store/messageStore';
import type { Message } from '../../types';
import { MessageItem } from './MessageItem';
import { TypingIndicator } from './TypingIndicator';
import { readStatusApi } from '../../api/readStatus';
import { useWebSocket } from '../../hooks/useWebSocket';

interface MessageListProps {
  channelId: string;
  isActive?: boolean;
}

export function MessageList({ channelId, isActive = true }: MessageListProps) {
  const messages = (useMessageStore((s) => s.messagesByChannel[channelId]) || []) as Message[];
  const isLoading = useMessageStore((s) => s.isLoading);
  const hasMore = useMessageStore((s) => s.hasMore[channelId]);
  const fetchOlderMessages = useMessageStore((s) => s.fetchOlderMessages);
  const { sendMarkRead } = useWebSocket();
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const pendingScrollRestoreRef = useRef<{ prevScrollTop: number; prevScrollHeight: number } | null>(null);

  const loadOlder = async () => {
    const container = scrollContainerRef.current;
    if (!container || isLoadingOlder || isLoading || !hasMore) return;

    pendingScrollRestoreRef.current = {
      prevScrollTop: container.scrollTop,
      prevScrollHeight: container.scrollHeight,
    };

    setIsLoadingOlder(true);
    try {
      await fetchOlderMessages(channelId);
    } finally {
      setIsLoadingOlder(false);
    }
  };

  useEffect(() => {
    if (!isActive) return;

    const latest = messages[messages.length - 1];
    if (!latest) return;

    readStatusApi.markRead(channelId, latest.id).catch(() => {});
    sendMarkRead(channelId, latest.id);
  }, [channelId, messages, sendMarkRead, isActive]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    if (!isActive) {
      return;
    }

    if (pendingScrollRestoreRef.current) {
      const { prevScrollTop, prevScrollHeight } = pendingScrollRestoreRef.current;
      const delta = container.scrollHeight - prevScrollHeight;
      container.scrollTop = Math.max(0, prevScrollTop + delta);
      pendingScrollRestoreRef.current = null;
    }
  }, [channelId, messages, isActive]);

  useEffect(() => {
    pendingScrollRestoreRef.current = null;
  }, [channelId]);

  useEffect(() => {
    if (!isActive) return;

    const container = scrollContainerRef.current;
    if (!container) return;

    const onScroll = () => {
      // Load older when scrolling up (toward visually older messages at top)
      // In column-reverse, this means large positive scrollTop values
      const scrollFromTop = Math.abs(container.scrollTop);
      const distanceFromTop = container.scrollHeight - scrollFromTop - container.clientHeight;
      if (distanceFromTop <= 120 && hasMore && !isLoading && !isLoadingOlder) {
        loadOlder().catch(() => {});
      }
    };

    container.addEventListener('scroll', onScroll);
    onScroll();
    return () => container.removeEventListener('scroll', onScroll);
  }, [channelId, hasMore, isLoading, isLoadingOlder, isActive]);

  if (isLoading && messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <div className="text-gray-500">Loading messages...</div>
      </div>
    );
  }

  return (
    <div ref={scrollContainerRef} className="relative flex h-full min-h-0 flex-col-reverse overflow-y-auto px-4 py-2">
      <div>
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="rounded-full bg-message-bg p-4">
              <svg
                className="h-8 w-8 text-sidebar-muted"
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
            </div>
            <p className="mt-4 text-sidebar-text">No messages yet</p>
            <p className="text-sm text-sidebar-muted">
              Be the first to send a message!
            </p>
          </div>
        ) : (
          <div className="flex flex-col space-y-1">
            {messages.map((message: Message, index: number) => {
              const prevMessage = messages[index - 1];
              const showAvatar =
                !prevMessage || prevMessage.user_id !== message.user_id;
              return (
                <MessageItem
                  key={message.id}
                  message={message}
                  showAvatar={showAvatar}
                  allMessages={messages}
                />
              );
            })}
          </div>
        )}

        <TypingIndicator channelId={channelId} />
      </div>

      {isLoadingOlder && (
        <div className="mt-2 text-center text-xs text-gray-500">Loading older messages…</div>
      )}
    </div>
  );
}
