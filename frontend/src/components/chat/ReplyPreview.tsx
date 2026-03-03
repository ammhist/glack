import type { Message } from '../../types';

interface ReplyPreviewProps {
  replyToMessage: Message;
  onJumpToMessage: (messageId: string) => void;
}

export function ReplyPreview({ replyToMessage, onJumpToMessage }: ReplyPreviewProps) {
  const author = replyToMessage.user?.display_name || 'Unknown';
  const snippet = replyToMessage.content?.slice(0, 80) || '(empty)';

  return (
    <button
      type="button"
      onClick={() => onJumpToMessage(replyToMessage.id)}
      className="mb-1 flex max-w-full items-center gap-1 text-left text-xs text-gray-500 hover:text-gray-700"
      title="Jump to original message"
    >
      <span>↪</span>
      <span className="font-medium">{author}:</span>
      <span className="truncate">{snippet}</span>
    </button>
  );
}
