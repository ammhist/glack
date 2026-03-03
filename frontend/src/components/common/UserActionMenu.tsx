import { useEffect, useRef } from 'react';

interface UserActionMenuProps {
  x: number;
  y: number;
  onClose: () => void;
  onMessageUser?: () => void;
  onCallUser?: () => void;
  onBlockUser?: () => void;
}

function MenuItem({ label, onClick, danger = false }: { label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full px-3 py-1.5 text-left text-sm hover:bg-message-hover ${danger ? 'text-red-400' : 'text-sidebar-text'}`}
    >
      {label}
    </button>
  );
}

export function UserActionMenu({
  x,
  y,
  onClose,
  onMessageUser,
  onCallUser,
  onBlockUser,
}: UserActionMenuProps) {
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
      {onMessageUser && <MenuItem label="Message User" onClick={onMessageUser} />}
      {onCallUser && <MenuItem label="Call User" onClick={onCallUser} />}
      {onBlockUser && <MenuItem label="Block User" onClick={onBlockUser} danger />}
    </div>
  );
}
