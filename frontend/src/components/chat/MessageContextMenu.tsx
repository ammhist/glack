import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Message } from '../../types';

interface MessageContextMenuProps {
  x: number;
  y: number;
  message: Message;
  isOwnMessage: boolean;
  canDelete: boolean;
  canCreateEmojiFromImage?: boolean;
  onClose: () => void;
  onReply: () => void;
  onMessageUser: () => void;
  onCallUser: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onPin: () => void;
  onReact: () => void;
  onCopyText: () => void;
  onCopyImage?: () => void;
  onCreateEmojiFromImage?: () => void;
  onReport: () => void;
  onBlockUser: () => void;
}

function Item({ label, onClick, danger = false }: { label: string; onClick: () => void; danger?: boolean }) {
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full text-left text-sm active:bg-message-hover hover:bg-message-hover ${
        danger ? 'text-red-400' : 'text-sidebar-text'
      } ${isMobile ? 'px-4 py-3' : 'px-3 py-1.5'}`}
    >
      {label}
    </button>
  );
}

export function MessageContextMenu({
  x,
  y,
  isOwnMessage,
  canDelete,
  canCreateEmojiFromImage = false,
  onClose,
  onReply,
  onMessageUser,
  onCallUser,
  onEdit,
  onDelete,
  onPin,
  onReact,
  onCopyText,
  onCopyImage,
  onCreateEmojiFromImage,
  onReport,
  onBlockUser,
}: MessageContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [onClose]);

  const items = (
    <>
      <Item label="Reply" onClick={onReply} />
      {!isOwnMessage && <Item label="Message User" onClick={onMessageUser} />}
      {!isOwnMessage && <Item label="Call User" onClick={onCallUser} />}
      <Item label="Add Reaction" onClick={onReact} />
      {canCreateEmojiFromImage && onCreateEmojiFromImage && (
        <Item label="Add Emoji" onClick={onCreateEmojiFromImage} />
      )}
      <Item label="Pin Message" onClick={onPin} />
      {isOwnMessage && <Item label="Edit" onClick={onEdit} />}
      {canDelete && <Item label="Delete" onClick={onDelete} danger />}
      {onCopyImage ? (
        <Item label="Copy Image" onClick={onCopyImage} />
      ) : (
        <Item label="Copy Text" onClick={onCopyText} />
      )}
      <Item label="Report Message" onClick={onReport} />
      {!isOwnMessage && <Item label="Block User" onClick={onBlockUser} danger />}
    </>
  );

  // Mobile: bottom sheet with backdrop
  if (isMobile) {
    return createPortal(
      <>
        <button
          type="button"
          className="fixed inset-0 z-[70] bg-black/40 animate-fade-in"
          onClick={onClose}
          aria-label="Close menu"
        />
        <div
          ref={ref}
          className="fixed inset-x-0 bottom-0 z-[71] max-h-[70dvh] overflow-hidden rounded-t-2xl bg-menu-bg shadow-2xl animate-slide-up"
        >
          <div className="flex justify-center pt-3 pb-1">
            <div className="h-1 w-10 rounded-full bg-sidebar-hover" />
          </div>
          <div className="overflow-y-auto overscroll-contain pb-safe">
            {items}
            <div className="border-t border-channel-border mt-1">
              <button
                type="button"
                onClick={onClose}
                className="w-full px-4 py-3 text-center text-sm font-medium text-sidebar-muted active:bg-message-hover"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </>,
      document.body
    );
  }

  // Desktop: positioned dropdown
  return (
    <div
      ref={ref}
      className="fixed z-50 min-w-44 overflow-hidden rounded-md border border-channel-border bg-menu-bg shadow-xl"
      style={{ left: x, top: y }}
    >
      {items}
    </div>
  );
}
