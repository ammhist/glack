import { useEffect, useRef } from 'react';

interface ChannelContextMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  canEdit?: boolean;
  onEdit?: () => void;
  onAlertSettings?: () => void;
  onCallUser?: () => void;
}

export function ChannelContextMenu({ x, y, onClose, canEdit = false, onEdit, onAlertSettings, onCallUser }: ChannelContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);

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

  return (
    <div
      ref={ref}
      className="fixed z-50 min-w-44 overflow-hidden rounded-md border border-channel-border bg-menu-bg shadow-xl"
      style={{ left: x, top: y }}
    >
      {onCallUser && (
        <button
          type="button"
          onClick={onCallUser}
          className="w-full px-3 py-1.5 text-left text-sm text-sidebar-text hover:bg-message-hover"
        >
          Call User
        </button>
      )}
      {onAlertSettings && (
        <button
          type="button"
          onClick={onAlertSettings}
          className="w-full px-3 py-1.5 text-left text-sm text-sidebar-text hover:bg-message-hover"
        >
          Alert Settings
        </button>
      )}
      {canEdit && onEdit && (
      <button
        type="button"
        onClick={onEdit}
        className="w-full px-3 py-1.5 text-left text-sm text-sidebar-text hover:bg-message-hover"
      >
        Edit Channel
      </button>
      )}
    </div>
  );
}
