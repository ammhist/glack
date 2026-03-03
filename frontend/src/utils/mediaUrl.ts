/**
 * Normalize a media URL to a relative path so the browser resolves it
 * against the current origin. This ensures avatars and uploads work
 * regardless of which network the viewer is on.
 */
export function normalizeMediaUrl(rawUrl: string | undefined): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('/uploads/')) return rawUrl;

  try {
    const parsed = new URL(rawUrl, window.location.origin);
    if (parsed.pathname.startsWith('/uploads/')) {
      return parsed.pathname;
    }
  } catch {
    // not a valid URL, return as-is
  }

  return rawUrl;
}
