import { useEffect } from 'react';
import { usePresenceStore } from '../../store/presenceStore';
import { useAuthStore } from '../../store/authStore';

interface TypingIndicatorProps {
  channelId: string;
}

export function TypingIndicator({ channelId }: TypingIndicatorProps) {
  const typingUsers = usePresenceStore(
    (s) => s.typingUsers.get(channelId),
    (a, b) => {
      if (!a && !b) return true;
      if (!a || !b) return false;
      if (a.length !== b.length) return false;
      return a.every((user, i) => user.user_id === b[i]?.user_id);
    }
  ) || [];
  const currentUserId = useAuthStore((s) => s.user?.id);
  const removeTypingUser = usePresenceStore((s) => s.removeTypingUser);

  // Filter out current user and expired typing indicators
  const activeTypers = typingUsers.filter(
    (t) => t.user_id !== currentUserId && Date.now() - t.timestamp < 5000
  );

  // Clean up stale typing indicators
  useEffect(() => {
    const interval = setInterval(() => {
      typingUsers.forEach((t) => {
        if (Date.now() - t.timestamp > 5000) {
          removeTypingUser(channelId, t.user_id);
        }
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [channelId, typingUsers, removeTypingUser]);

  if (activeTypers.length === 0) {
    return null;
  }

  const names = activeTypers.map((t) => t.user.display_name);
  let text: string;

  if (names.length === 1) {
    text = `${names[0]} is typing...`;
  } else if (names.length === 2) {
    text = `${names[0]} and ${names[1]} are typing...`;
  } else {
    text = `${names.length} people are typing...`;
  }

  return (
    <div className="flex items-center gap-2 px-2 py-1 text-sm text-gray-500">
      <div className="flex gap-0.5">
        <span className="animate-bounce" style={{ animationDelay: '0ms' }}>
          .
        </span>
        <span className="animate-bounce" style={{ animationDelay: '150ms' }}>
          .
        </span>
        <span className="animate-bounce" style={{ animationDelay: '300ms' }}>
          .
        </span>
      </div>
      <span>{text}</span>
    </div>
  );
}
