import { normalizeMediaUrl } from '../../utils/mediaUrl';

interface UserAvatarProps {
  avatarUrl?: string | null;
  displayName?: string | null;
  username?: string | null;
  /** xs = 20px, sm = 24px, md = 28px, lg = 32px (default) */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const sizeClasses: Record<string, string> = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-6 w-6 text-xs',
  md: 'h-7 w-7 text-xs',
  lg: 'h-8 w-8 text-xs font-medium',
};

/** A circular user avatar — shows the user's image or their initial fallback. */
export function UserAvatar({
  avatarUrl,
  displayName,
  username,
  size = 'lg',
  className = '',
}: UserAvatarProps) {
  const initial = (displayName?.[0] || username?.[0] || '?').toUpperCase();
  const altText = displayName || username || 'User';

  return (
    <div
      className={`flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-sidebar-active text-white ${sizeClasses[size]} ${className}`.trim()}
    >
      {avatarUrl ? (
        <img
          src={normalizeMediaUrl(avatarUrl)}
          alt={altText}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        initial
      )}
    </div>
  );
}
