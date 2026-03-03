import { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { useAuthStore } from '../../store/authStore';
import { useEmojiStore } from '../../store/emojiStore';
import { normalizeMediaUrl } from '../../utils/mediaUrl';

interface MessageContentProps {
  content: string;
}

type ParsedEmbed =
  | { type: 'youtube'; url: string; videoId: string }
  | { type: 'tenor'; url: string; gifId: string }
  | { type: 'image'; url: string }
  | { type: 'video'; url: string };

const URL_REGEX = /(https?:\/\/[^\s<>()]+|\/uploads\/(?:media|emoji)\/[^\s<>()]+)/gi;

function cleanUrl(url: string) {
  return url.replace(/[),.!?]+$/, '');
}

function extractUrls(text: string) {
  const matches = text.match(URL_REGEX) || [];
  const unique = new Set<string>();

  matches.forEach((raw) => {
    unique.add(cleanUrl(raw));
  });

  return [...unique];
}

function getYouTubeId(url: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id || null;
    }

    if (host.endsWith('youtube.com')) {
      if (parsed.pathname === '/watch') {
        return parsed.searchParams.get('v');
      }

      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0] === 'shorts' || parts[0] === 'embed') {
        return parts[1] || null;
      }
    }

    return null;
  } catch {
    return null;
  }
}

function getTenorGifId(url: string) {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

    if (host !== 'tenor.com') {
      return null;
    }

    const path = parsed.pathname;
    const match = path.match(/(?:-|\/)gif-(\d+)(?:$|[/?#])/i) ?? path.match(/-(\d+)(?:$|[/?#])/);
    return match?.[1] || null;
  } catch {
    return null;
  }
}

function parseEmbeds(text: string): ParsedEmbed[] {
  const urls = extractUrls(text);

  return urls
    .map((url) => {
      const yt = getYouTubeId(url);
      if (yt) {
        return { type: 'youtube', url, videoId: yt } as ParsedEmbed;
      }

      const tenorGifId = getTenorGifId(url);
      if (tenorGifId) {
        return { type: 'tenor', url, gifId: tenorGifId } as ParsedEmbed;
      }

      if (/\.(png|jpe?g|gif|webp|avif)(\?.*)?$/i.test(url)) {
        return { type: 'image', url } as ParsedEmbed;
      }

      if (/\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i.test(url)) {
        return { type: 'video', url } as ParsedEmbed;
      }

      return null;
    })
    .filter((v): v is ParsedEmbed => !!v);
}

function YouTubeEmbedCard({ url, videoId }: { url: string; videoId: string }) {
  const [title, setTitle] = useState('YouTube video');

  useEffect(() => {
    let cancelled = false;

    const loadTitle = async () => {
      try {
        const endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`;
        const response = await fetch(endpoint);
        if (!response.ok) return;
        const data = (await response.json()) as { title?: string };
        if (!cancelled && data.title) {
          setTitle(data.title);
        }
      } catch {
        // Keep fallback title
      }
    };

    loadTitle();
    return () => {
      cancelled = true;
    };
  }, [url]);

  const iframeUrl = `https://www.youtube.com/embed/${videoId}`;

  return (
    <div className="max-w-xl overflow-hidden rounded border border-gray-200 bg-white">
      <div className="border-l-4 border-red-500 p-2">
        <div className="mb-1 text-xs font-medium text-gray-500">YouTube</div>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="line-clamp-2 text-sm font-medium text-blue-600 hover:underline"
          title={title}
        >
          {title}
        </a>
      </div>
      <div className="relative aspect-video w-full bg-black">
        <iframe
          title={`youtube-${videoId}`}
          src={iframeUrl}
          loading="eager"
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
        />
      </div>
    </div>
  );
}

function TenorEmbedCard({ url, gifId }: { url: string; gifId: string }) {
  const iframeUrl = `https://tenor.com/embed/${gifId}`;

  return (
    <div className="max-w-xl overflow-hidden rounded border border-gray-200 bg-white">
      <div className="border-l-4 border-sky-500 p-2">
        <span className="rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-600">
          GIF
        </span>
      </div>
      <a href={url} target="_blank" rel="noreferrer" className="block" title="Open on Tenor">
        <div className="relative h-[260px] w-full overflow-hidden bg-black sm:h-[320px]">
          <iframe
            title={`tenor-${gifId}`}
            src={iframeUrl}
            loading="eager"
            className="absolute left-0 top-[-56px] h-[calc(100%+56px)] w-full"
            allow="autoplay; encrypted-media; picture-in-picture"
          />
        </div>
      </a>
    </div>
  );
}

function withMentionLinks(content: string) {
  // basic @mention parsing for profile links
  return content.replace(/(^|\s)@([a-zA-Z0-9_]+)/g, (_full, prefix: string, name: string) => {
    if (name.toLowerCase() === 'everyone') {
      return `${prefix}[@everyone](#/everyone)`;
    }
    return `${prefix}[@${name}](#/profile/${name})`;
  });
}


function isEmojiConvertibleImageUrl(url: string) {
  return /\.(png|gif)(\?.*)?$/i.test(url);
}

function withCustomEmojiMarkdown(content: string, emojiByName: Map<string, string>) {
  if (!content || emojiByName.size === 0) return content;

  return content.replace(/:([a-z0-9_]+):/gi, (full, name: string) => {
    const imageUrl = emojiByName.get(name.toLowerCase());
    if (!imageUrl) return full;
    return `![emoji:${name}](${imageUrl})`;
  });
}

function isSingleUnicodeEmoji(text: string) {
  const value = text.trim();
  if (!value) return false;

  return /^\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\p{Emoji_Modifier})?)*$/u.test(value);
}

export function MessageContent({ content }: MessageContentProps) {
  const me = useAuthStore((s) => s.user);
  const customEmoji = useEmojiStore((s) => s.customEmoji);
  const [expandedImageUrl, setExpandedImageUrl] = useState<string | null>(null);
  const [expandedImageAlt, setExpandedImageAlt] = useState<string>('Image preview');
  const emojiByName = useMemo(() => {
    return customEmoji.reduce<Map<string, string>>((acc, emoji) => {
      acc.set(emoji.name.toLowerCase(), normalizeMediaUrl(emoji.image_url));
      return acc;
    }, new Map());
  }, [customEmoji]);
  const embeds = useMemo(() => parseEmbeds(content || ''), [content]);

  const markdown = useMemo(() => {
    const base = withMentionLinks(content || '');
    const withEmoji = withCustomEmojiMarkdown(base, emojiByName);
    // Strip image/video URLs that will be shown as embeds to avoid showing the raw URL as text
    const embedUrls = new Set(
      embeds
        .filter((e) => e.type === 'image' || e.type === 'video')
        .map((e) => e.url)
    );
    if (embedUrls.size === 0) return withEmoji;
    return withEmoji.replace(URL_REGEX, (match) => {
      const cleaned = cleanUrl(match);
      return embedUrls.has(cleaned) ? '' : match;
    }).trim();
  }, [content, emojiByName, embeds]);
  const isLargeCustomEmojiMessage = useMemo(() => {
    const trimmed = (content || '').trim();
    const match = trimmed.match(/^:([a-z0-9_]+):$/i);
    if (!match) return false;
    return emojiByName.has(match[1].toLowerCase());
  }, [content, emojiByName]);
  const isLargeUnicodeEmojiMessage = useMemo(() => {
    return isSingleUnicodeEmoji(content || '');
  }, [content]);
  const isLargeEmojiMessage = isLargeCustomEmojiMessage || isLargeUnicodeEmojiMessage;
  const mentionedMe = me?.username ? new RegExp(`(^|\\s)@${me.username}(\\b|$)`, 'i').test(content) : false;
  const mentionedEveryone = /(^|\s)@everyone(\b|$)/i.test(content || '');
  const mentioned = mentionedMe || mentionedEveryone;
  useEffect(() => {
    if (!expandedImageUrl) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpandedImageUrl(null);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [expandedImageUrl]);

  return (
    <div className={mentioned ? 'message-mention-highlight rounded px-1' : ''}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={{
          a: ({ href, children }) => {
            if (href === '#/everyone') {
              return <span className="message-mention-tag">{children}</span>;
            }

            if (href?.startsWith('#/profile/')) {
              const username = href.replace('#/profile/', '');
              return (
                <button
                  type="button"
                  className="message-mention-tag font-medium hover:underline"
                  onClick={() => {
                    window.location.hash = `/profile/${username}`;
                  }}
                >
                  {children}
                </button>
              );
            }

            const safeHref = href ? normalizeMediaUrl(href) : href;
            return (
              <a href={safeHref} className="text-blue-600 hover:underline" target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          code: ({ className, children, ...props }) => {
            const text = String(children);
            const inline = !String(className || '').includes('language-');
            if (inline) {
              return (
                <code className="rounded bg-message-bg px-1 py-0.5 text-sm text-sidebar-text" {...props}>
                  {text}
                </code>
              );
            }
            return (
              <code className="block overflow-x-auto rounded bg-sidebar-bg p-3 text-sm text-sidebar-text" {...props}>
                {text}
              </code>
            );
          },
          p: ({ children }) => (
            <p className={isLargeEmojiMessage ? 'm-0 break-words text-6xl leading-none' : 'm-0 break-words'}>
              {children}
            </p>
          ),
          blockquote: ({ children }) => (
            <blockquote className="border-l-4 border-gray-300 pl-3 text-gray-600">{children}</blockquote>
          ),
          img: ({ src, alt }) => {
            if (!src) return null;

            if (alt?.startsWith('emoji:')) {
              const emojiName = alt.replace(/^emoji:/, '');
              const emojiSrc = normalizeMediaUrl(src);
              return (
                <img
                  src={emojiSrc}
                  alt={emojiName}
                  className={isLargeEmojiMessage
                    ? 'mx-0.5 inline-block h-20 w-20 object-contain align-middle'
                    : 'mx-0.5 inline-block h-5 w-5 object-contain align-text-bottom'}
                  loading="eager"
                />
              );
            }

            const safeSrc = normalizeMediaUrl(src);
            const canCreateEmoji = !!me?.is_admin && isEmojiConvertibleImageUrl(safeSrc);

            return (
              <div className="mt-2 max-w-xl overflow-hidden rounded border border-gray-200 bg-white">
                <button
                  type="button"
                  onClick={() => {
                    setExpandedImageUrl(safeSrc);
                    setExpandedImageAlt(alt || 'Embedded image');
                  }}
                  className="block w-full text-left"
                  title="Open image preview"
                >
                  <img
                    src={safeSrc}
                    alt={alt || 'Embedded image'}
                    className="max-h-[420px] w-full object-cover"
                    loading="eager"
                    data-message-image-url={safeSrc}
                    data-message-image-png={canCreateEmoji ? 'true' : 'false'}
                  />
                </button>
              </div>
            );
          },
        }}
      >
        {markdown}
      </ReactMarkdown>

      {embeds.length > 0 && (
        <div className="mt-2 space-y-2">
          {embeds.map((embed) => {
            if (embed.type === 'youtube') {
              return (
                <YouTubeEmbedCard
                  key={`${embed.type}-${embed.url}`}
                  url={embed.url}
                  videoId={embed.videoId}
                />
              );
            }

            if (embed.type === 'tenor') {
              return (
                <TenorEmbedCard
                  key={`${embed.type}-${embed.url}`}
                  url={embed.url}
                  gifId={embed.gifId}
                />
              );
            }

            if (embed.type === 'image') {
              const imageUrl = normalizeMediaUrl(embed.url);
              const canCreateEmoji = !!me?.is_admin && isEmojiConvertibleImageUrl(imageUrl);
              return (
                <div key={`${embed.type}-${embed.url}`} className="max-w-xl overflow-hidden rounded border border-gray-200 bg-white">
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedImageUrl(imageUrl);
                      setExpandedImageAlt('Embedded media');
                    }}
                    className="block w-full"
                    title="Open image preview"
                  >
                    <img
                      src={imageUrl}
                      alt="Embedded media"
                      className="max-h-[420px] w-full object-cover"
                      loading="eager"
                      data-message-image-url={imageUrl}
                      data-message-image-png={canCreateEmoji ? 'true' : 'false'}
                    />
                  </button>
                </div>
              );
            }

            const videoUrl = normalizeMediaUrl(embed.url);

            return (
              <div key={`${embed.type}-${embed.url}`} className="max-w-xl overflow-hidden rounded border border-gray-200 bg-black">
                <video controls preload="metadata" className="max-h-[420px] w-full">
                  <source src={videoUrl} />
                </video>
              </div>
            );
          })}
        </div>
      )}

      {expandedImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setExpandedImageUrl(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded bg-black/40 px-3 py-1 text-sm font-medium text-white hover:bg-black/60"
            onClick={() => setExpandedImageUrl(null)}
          >
            Close
          </button>
          <img
            src={expandedImageUrl}
            alt={expandedImageAlt}
            className="max-h-[90vh] max-w-[90vw] rounded object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}

    </div>
  );
}
