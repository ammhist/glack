import { useEffect, useMemo, useRef } from 'react';
import EmojiPickerLib, { Theme, type EmojiClickData } from 'emoji-picker-react';
import { useEmojiStore } from '../../store/emojiStore';
import { useSettingsStore } from '../../store/settingsStore';

interface EmojiPickerProps {
  x: number;
  y: number;
  onSelect: (emoji: string) => void;
  onClose: () => void;
}

export function EmojiPicker({ x, y, onSelect, onClose }: EmojiPickerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const customEmoji = useEmojiStore((s) => s.customEmoji);
  const fetchEmoji = useEmojiStore((s) => s.fetchEmoji);
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
  
  // Get active theme from localStorage
  const activeTheme = typeof window !== 'undefined' ? localStorage.getItem('activeTheme') || 'light' : 'light';
  const emojiTheme = activeTheme === 'light' ? Theme.LIGHT : Theme.DARK;

  useEffect(() => {
    if (customEmoji.length === 0) {
      fetchEmoji().catch(() => {});
    }
  }, [customEmoji.length, fetchEmoji]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);

    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [onClose]);

  const desktopStyle = useMemo(() => {
    const width = 360;
    const height = 620;
    const padding = 12;
    const left = Math.min(Math.max(x, padding), window.innerWidth - width - padding);
    const top = Math.min(Math.max(y, padding), window.innerHeight - height - padding);
    return { left, top };
  }, [x, y]);

  const handleUnicodeSelect = (emojiData: EmojiClickData) => {
    onSelect(emojiData.emoji);
  };

  const resolveEmojiImageUrl = (url: string) => {
    if (!url) return url;

    // Prefer same-origin for uploaded assets so mobile HTTPS sessions
    // do not fail on mixed-content/CORS when stored URLs are absolute http://...
    if (url.startsWith('/uploads/')) {
      return url;
    }

    try {
      const parsed = new URL(url, window.location.origin);
      if (parsed.pathname.startsWith('/uploads/')) {
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
      }
      return parsed.toString();
    } catch {
      return url;
    }
  };

  const pickerContent = (
    <>
      <div className="p-2">
        <EmojiPickerLib
          onEmojiClick={handleUnicodeSelect}
          width="100%"
          height={isMobile ? Math.min(window.innerHeight * 0.45, 340) : 460}
          searchPlaceholder="Search emoji"
          autoFocusSearch={!isMobile}
          theme={emojiTheme}
          lazyLoadEmojis
          skinTonesDisabled
        />
      </div>

      {customEmoji.length > 0 && (
        <div className="border-t border-channel-border p-3">
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-sidebar-muted">Custom</div>
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 sm:gap-1.5">
            {customEmoji.map((emoji) => (
              <button
                key={emoji.id}
                type="button"
                onClick={() => onSelect(`:${emoji.name}:`)}
                className="flex flex-col items-center gap-1 rounded-lg p-2 hover:bg-message-hover sm:p-1.5"
                title={`:${emoji.name}:`}
              >
                <img
                  src={resolveEmojiImageUrl(emoji.image_url)}
                  alt={emoji.name}
                  className="h-8 w-8 object-contain sm:h-7 sm:w-7"
                  loading={isMobile ? 'eager' : 'lazy'}
                />
                <span className="max-w-full truncate text-[10px] text-sidebar-text">{emoji.name}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );

  // Mobile: full-width bottom sheet with backdrop
  if (isMobile) {
    return (
      <>
        {/* Backdrop */}
        <button
          type="button"
          className="fixed inset-0 z-[59] bg-black/40 animate-fade-in"
          onClick={onClose}
          aria-label="Close emoji picker"
        />

        {/* Bottom sheet */}
        <div
          ref={ref}
          className="fixed inset-x-0 bottom-0 z-[60] max-h-[80dvh] overflow-hidden rounded-t-2xl bg-menu-bg shadow-2xl animate-slide-up"
        >
          {/* Drag handle + close */}
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <div className="h-1 w-10 rounded-full bg-sidebar-hover" />
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full text-sidebar-text hover:bg-message-hover"
              aria-label="Close"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="overflow-y-auto overscroll-contain" style={{ maxHeight: 'calc(80dvh - 44px)' }}>
            {pickerContent}
          </div>
        </div>
      </>
    );
  }

  // Desktop: positioned popover
  return (
    <div
      ref={ref}
      className="fixed z-[60] w-[360px] overflow-hidden rounded-lg border border-channel-border bg-menu-bg shadow-2xl"
      style={desktopStyle}
    >
      <div className="border-b border-channel-border px-3 py-2 text-sm font-semibold text-sidebar-text">
        Add Reaction
      </div>

      <div className="max-h-[600px] overflow-y-auto">
        {pickerContent}
      </div>
    </div>
  );
}
