import type React from 'react';
import type { Reaction } from '../../types';
import { useEmojiStore } from '../../store/emojiStore';
import { usePresenceStore } from '../../store/presenceStore';

interface ReactionBarProps {
  reactions: Reaction[];
  currentUserId: string;
  onToggleReaction: (emoji: string) => void;
  onAddReaction: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

function parseCustomEmojiToken(token: string) {
  const match = token.match(/^:([^:\s]+):$/);
  return match?.[1] || null;
}

export function ReactionBar({
  reactions,
  currentUserId,
  onToggleReaction,
  onAddReaction,
}: ReactionBarProps) {
  const customEmoji = useEmojiStore((s) => s.customEmoji);
  const getUserFromCache = usePresenceStore((s) => s.getUserFromCache);

  const grouped = reactions.reduce<Map<string, Reaction[]>>((acc, reaction) => {
    const list = acc.get(reaction.emoji) || [];
    list.push(reaction);
    acc.set(reaction.emoji, list);
    return acc;
  }, new Map());

  return (
    <div className="mt-1 flex flex-wrap items-center gap-1">
      {[...grouped.entries()].map(([emoji, list]) => {
        const me = list.some((r) => r.user_id === currentUserId);
        const title = `Reacted by: ${list
          .map((r) => {
            const user = getUserFromCache(r.user_id);
            return user ? (user.display_name || user.username) : r.user_id;
          })
          .join(', ')}`;

        return (
          <button
            key={emoji}
            type="button"
            onClick={() => onToggleReaction(emoji)}
            title={title}
            className={`reaction-pill inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition ${
              me
                ? 'reaction-pill--mine border-sidebar-active bg-sidebar-active/20 text-sidebar-active'
                : 'reaction-pill--other border-channel-border bg-message-bg text-sidebar-text hover:bg-message-hover'
            }`}
          >
            <span>
              {(() => {
                const name = parseCustomEmojiToken(emoji);
                if (!name) return emoji;

                const found = customEmoji.find((e) => e.name === name);
                if (!found) return emoji;

                return (
                  <img
                    src={found.image_url}
                    alt={name}
                    className="inline-block h-4 w-4 object-contain align-middle"
                  />
                );
              })()}
            </span>
            <span>{list.length}</span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={onAddReaction}
        className="reaction-pill-add rounded-full border border-channel-border bg-message-bg px-2 py-0.5 text-xs text-sidebar-muted hover:bg-message-hover"
        title="Add reaction"
      >
        +
      </button>
    </div>
  );
}
