import { useState, useRef, useEffect, useMemo, FormEvent, KeyboardEvent, DragEvent, ClipboardEvent } from 'react';
import { messagesApi } from '../../api/messages';
import { usersApi } from '../../api/users';
import { mediaApi } from '../../api/media';
import { useWebSocket } from '../../hooks/useWebSocket';
import { useChannelStore } from '../../store/channelStore';
import { useMessageStore } from '../../store/messageStore';
import { useAuthStore } from '../../store/authStore';
import { useEmojiStore } from '../../store/emojiStore';
import { EmojiPicker } from './EmojiPicker';
import type { User } from '../../types';

const EMPTY_MESSAGES: never[] = [];

interface MessageInputProps {
  channelId: string;
  threadMode?: boolean;
}

type MentionCandidate =
  | { kind: 'everyone'; id: 'everyone'; username: 'everyone'; display_name: 'Everyone' }
  | { kind: 'user'; id: string; username: string; display_name: string };

const EMOJI_SPELL_SHIELD = '\u200B';

function stripEmojiSpellShield(text: string) {
  return text.replace(/[\u200B\u2060]/g, '');
}

function applyEmojiSpellShield(text: string) {
  const plain = stripEmojiSpellShield(text);
  return plain.replace(/:([a-z0-9_]+):/gi, (_full: string, name: string) => {
    const shieldedName = name.split('').join(EMOJI_SPELL_SHIELD);
    return `:${shieldedName}:`;
  });
}

export function MessageInput({ channelId, threadMode = false }: MessageInputProps) {
  const [content, setContent] = useState('');
  const draftsByChannelRef = useRef<Record<string, string>>({});
  const previousChannelIdRef = useRef(channelId);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingMediaFile, setPendingMediaFile] = useState<File | null>(null);
  const [alsoSendToChannel, setAlsoSendToChannel] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const isTypingRef = useRef(false);
  const { sendTypingStart, sendTypingStop } = useWebSocket();
  const addMessage = useMessageStore((s) => s.addMessage);
  const updateMessage = useMessageStore((s) => s.updateMessage);
  const activeThread = useMessageStore((s) => s.activeThread);
  const messages = useMessageStore((s) => s.messagesByChannel[channelId]) || EMPTY_MESSAGES;
  const replyingTo = useMessageStore((s) => s.replyingTo);
  const editingMessage = useMessageStore((s) => s.editingMessage);
  const setReplyingTo = useMessageStore((s) => s.setReplyingTo);
  const setEditingMessage = useMessageStore((s) => s.setEditingMessage);
  const currentUser = useAuthStore((s) => s.user);
  const [mentionOnReply, setMentionOnReply] = useState(true);
  const [composerEmojiPicker, setComposerEmojiPicker] = useState<{ x: number; y: number } | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [isDragOverComposer, setIsDragOverComposer] = useState(false);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [mentionContext, setMentionContext] = useState<{ start: number; cursor: number; query: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const customEmoji = useEmojiStore((s) => s.customEmoji);
  const channel = useChannelStore((s) =>
    s.channels.find((c) => c.id === channelId)
  );
  const mediaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const previousChannelId = previousChannelIdRef.current;
    if (previousChannelId === channelId) return;

    draftsByChannelRef.current[previousChannelId] = content;
    const nextDraft = draftsByChannelRef.current[channelId] ?? '';
    setContent(nextDraft);
    setMentionContext(null);
    setMentionIndex(0);
    previousChannelIdRef.current = channelId;

    // Auto-focus the textarea on desktop only (avoid popping the keyboard on mobile)
    if (window.matchMedia('(min-width: 768px)').matches) {
      requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        textarea.focus({ preventScroll: true });
        const pos = nextDraft.length;
        textarea.setSelectionRange(pos, pos);
      });
    }
  }, [channelId, content]);


  const mentionCandidates = useMemo<MentionCandidate[]>(() => {
    if (!mentionContext) return [];
    const q = mentionContext.query.trim().toLowerCase();

    const userCandidates: MentionCandidate[] = allUsers
      .filter((u) => u.id !== currentUser?.id)
      .filter((u) => {
        if (!q) return true;
        return (
          u.username.toLowerCase().includes(q) ||
          u.display_name.toLowerCase().includes(q)
        );
      })
      .map<MentionCandidate>((u) => ({
        kind: 'user' as const,
        id: u.id,
        username: u.username,
        display_name: u.display_name,
      }))
      .slice(0, 8);

    const includeEveryone = q === '' || 'everyone'.includes(q);
    if (includeEveryone) {
      const everyoneCandidate: MentionCandidate = {
        kind: 'everyone',
        id: 'everyone',
        username: 'everyone',
        display_name: 'Everyone',
      };
      return [
        everyoneCandidate,
        ...userCandidates,
      ].slice(0, 8);
    }

    return userCandidates;
  }, [allUsers, mentionContext, currentUser?.id]);

  const composerSegments = useMemo(() => {
    const plainContent = stripEmojiSpellShield(content);
    if (!plainContent) return [{ type: 'text' as const, value: '' }];

    const emojiByName = customEmoji.reduce<Map<string, string>>((acc, emoji) => {
      acc.set(emoji.name.toLowerCase(), emoji.image_url);
      return acc;
    }, new Map());

    const segments: Array<{ type: 'text'; value: string } | { type: 'emoji'; value: string; imageUrl: string }> = [];
    const regex = /:([a-z0-9_]+):/gi;
    let lastIndex = 0;

    let match = regex.exec(plainContent);
    while (match) {
      const token = match[0];
      const name = match[1]?.toLowerCase() || '';
      const imageUrl = emojiByName.get(name);
      const start = match.index;

      if (start > lastIndex) {
        segments.push({ type: 'text', value: plainContent.slice(lastIndex, start) });
      }

      if (imageUrl) {
        segments.push({ type: 'emoji', value: name, imageUrl });
      } else {
        segments.push({ type: 'text', value: token });
      }

      lastIndex = start + token.length;
      match = regex.exec(plainContent);
    }

    if (lastIndex < plainContent.length) {
      segments.push({ type: 'text', value: plainContent.slice(lastIndex) });
    }

    return segments.length > 0 ? segments : [{ type: 'text' as const, value: plainContent }];
  }, [content, customEmoji]);

  const refreshMentionContext = () => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setMentionContext(null);
      return;
    }

    const cursor = textarea.selectionStart;
    const before = content.slice(0, cursor);
    const match = before.match(/(^|\s)@([a-zA-Z0-9_]*)$/);

    if (!match) {
      setMentionContext(null);
      return;
    }

    const query = match[2] || '';
    const tokenStart = before.length - query.length - 1;
    setMentionContext({ start: tokenStart, cursor, query });
  };

  const applyMention = (candidate: MentionCandidate) => {
    const textarea = textareaRef.current;
    if (!textarea || !mentionContext) return;

    const before = content.slice(0, mentionContext.start);
    const after = content.slice(mentionContext.cursor);
    const text = `@${candidate.username} `;
    const next = `${before}${text}${after}`;

    setContent(next);
    setMentionContext(null);
    setMentionIndex(0);

    requestAnimationFrame(() => {
      textarea.focus();
      const pos = before.length + text.length;
      textarea.setSelectionRange(pos, pos);
    });
  };

  useEffect(() => {
    if (mentionContext && allUsers.length === 0) {
      usersApi
        .list()
        .then((res) => setAllUsers(res.users || []))
        .catch(() => {});
    }
  }, [mentionContext, allUsers.length]);

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionContext?.query]);

  const insertAtCursor = (text: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setContent((prev) => applyEmojiSpellShield(`${prev}${text}`));
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const before = content.slice(0, start);
    const selected = content.slice(start, end);
    const after = content.slice(end);
    const next = applyEmojiSpellShield(`${before}${text}${selected}${after}`);
    const cursorPrefix = applyEmojiSpellShield(`${before}${text}`);

    setContent(next);
    requestAnimationFrame(() => {
      textarea.focus();
      const pos = cursorPrefix.length;
      textarea.setSelectionRange(pos, pos);
    });
  };

  const wrapSelection = (left: string, right = left) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const before = content.slice(0, start);
    const selected = content.slice(start, end);
    const after = content.slice(end);
    const wrapped = `${left}${selected || 'text'}${right}`;
    const next = `${before}${wrapped}${after}`;

    setContent(next);
    requestAnimationFrame(() => {
      textarea.focus();
      if (selected) {
        textarea.setSelectionRange(start + left.length, end + left.length);
      } else {
        const innerStart = start + left.length;
        const innerEnd = innerStart + 4;
        textarea.setSelectionRange(innerStart, innerEnd);
      }
    });
  };

  const prefixLine = (prefix: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const before = content.slice(0, start);
    const lineStart = before.lastIndexOf('\n') + 1;
    const next = `${content.slice(0, lineStart)}${prefix}${content.slice(lineStart)}`;
    setContent(next);

    requestAnimationFrame(() => {
      textarea.focus();
      const pos = start + prefix.length;
      textarea.setSelectionRange(pos, pos);
    });
  };

  const getCurrentLineContext = () => {
    const textarea = textareaRef.current;
    if (!textarea) return null;

    const cursor = textarea.selectionStart;
    const before = content.slice(0, cursor);
    const after = content.slice(cursor);
    const lineStart = before.lastIndexOf('\n') + 1;
    const lineEndRel = after.indexOf('\n');
    const lineEnd = lineEndRel === -1 ? content.length : cursor + lineEndRel;
    const line = content.slice(lineStart, lineEnd);
    return { cursor, lineStart, lineEnd, line };
  };

  const handleListEnter = () => {
    const ctx = getCurrentLineContext();
    const textarea = textareaRef.current;
    if (!ctx || !textarea) return false;

    const bulletMatch = ctx.line.match(/^(\s*)-\s(.*)$/);
    const numberedMatch = ctx.line.match(/^(\s*)(\d+)\.\s(.*)$/);

    if (!bulletMatch && !numberedMatch) return false;

    if (bulletMatch) {
      const [, indent] = bulletMatch;
      insertAtCursor(`\n${indent}- `);
      return true;
    }

    if (numberedMatch) {
      const [, indent, num] = numberedMatch;

      const nextNum = Number(num) + 1;
      insertAtCursor(`\n${indent}${nextNum}. `);
      return true;
    }

    return false;
  };

  const handleListIndent = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const before = content.slice(0, start);
    const lineStart = before.lastIndexOf('\n') + 1;
    const line = content.slice(lineStart, content.indexOf('\n', lineStart) === -1 ? content.length : content.indexOf('\n', lineStart));
    const isList = /^(\s*)(-\s|\d+\.\s)/.test(line);

    if (!isList) return;

    const next = `${content.slice(0, lineStart)}  ${content.slice(lineStart)}`;
    setContent(next);
    requestAnimationFrame(() => {
      const pos = start + 2;
      textarea.setSelectionRange(pos, pos);
    });
  };

  const handleListUnindent = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const start = textarea.selectionStart;
    const before = content.slice(0, start);
    const lineStart = before.lastIndexOf('\n') + 1;
    const lineEndIdx = content.indexOf('\n', lineStart);
    const line = content.slice(lineStart, lineEndIdx === -1 ? content.length : lineEndIdx);
    const isList = /^(\s*)(-\s|\d+\.\s)/.test(line);

    if (!isList) return;

    if (content.slice(lineStart, lineStart + 2) === '  ') {
      const next = `${content.slice(0, lineStart)}${content.slice(lineStart + 2)}`;
      setContent(next);
      requestAnimationFrame(() => {
        const pos = Math.max(lineStart, start - 2);
        textarea.setSelectionRange(pos, pos);
      });
      return;
    }

    if (content.slice(lineStart, lineStart + 1) === '\t') {
      const next = `${content.slice(0, lineStart)}${content.slice(lineStart + 1)}`;
      setContent(next);
      requestAnimationFrame(() => {
        const pos = Math.max(lineStart, start - 1);
        textarea.setSelectionRange(pos, pos);
      });
    }
  };

  useEffect(() => {
    if (editingMessage) {
      setContent(applyEmojiSpellShield(editingMessage.content || ''));
      textareaRef.current?.focus();
    }
  }, [editingMessage]);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea) {
      textarea.style.height = 'auto';
      textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
    }
  }, [content]);

  const handleTyping = () => {
    if (!isTypingRef.current) {
      isTypingRef.current = true;
      sendTypingStart(channelId);
    }

    // Clear existing timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    // Set timeout to stop typing indicator
    typingTimeoutRef.current = window.setTimeout(() => {
      isTypingRef.current = false;
      sendTypingStop(channelId);
    }, 3000);
  };

  const handleSubmit = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmedContent = stripEmojiSpellShield(content).trim();
    if ((!trimmedContent && !pendingMediaFile) || isSubmitting || isUploadingMedia) return;

    // Clear typing indicator
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    if (isTypingRef.current) {
      isTypingRef.current = false;
      sendTypingStop(channelId);
    }

    const originalContent = content;
    const originalPendingMedia = pendingMediaFile;

    setIsSubmitting(true);
    setContent('');

    try {
      let uploadedMediaUrl: string | undefined;
      if (pendingMediaFile) {
        setIsUploadingMedia(true);
        const result = await mediaApi.upload(pendingMediaFile);
        uploadedMediaUrl = result.media_url;
        setIsUploadingMedia(false);
      }

      if (editingMessage) {
        let editedContent = trimmedContent;
        if (uploadedMediaUrl) {
          const spacer = editedContent && !editedContent.endsWith('\n') ? '\n' : '';
          editedContent = `${editedContent}${spacer}${uploadedMediaUrl}`.trim();
        }

        if (!editedContent) {
          throw new Error('Message cannot be empty');
        }

        const response = await messagesApi.edit(channelId, editingMessage.id, editedContent);
        updateMessage(response.message);
        setEditingMessage(null);
      } else {
        let finalContent = trimmedContent;
        if (replyingTo && mentionOnReply && replyingTo.user?.username) {
          finalContent = `@${replyingTo.user.username} ${trimmedContent}`;
        }

        if (uploadedMediaUrl) {
          const spacer = finalContent && !finalContent.endsWith('\n') ? '\n' : '';
          finalContent = `${finalContent}${spacer}${uploadedMediaUrl}`.trim();
        }

        if (!finalContent) {
          throw new Error('Message cannot be empty');
        }

        const threadOpts = threadMode && activeThread ? {
          thread_id: activeThread.rootMessageId,
          also_send_to_channel: alsoSendToChannel
        } : undefined;

        const response = await messagesApi.send(channelId, finalContent, replyingTo?.id, threadOpts);
        // Message will be received via WebSocket, but add it immediately for better UX
        addMessage(response.message);
        setReplyingTo(null);
        setAlsoSendToChannel(false);
      }

      draftsByChannelRef.current[channelId] = '';
      setPendingMediaFile(null);
      if (mediaInputRef.current) {
        mediaInputRef.current.value = '';
      }
    } catch (error) {
      console.error('Failed to send message:', error);
      setContent(originalContent); // Restore content on error
      draftsByChannelRef.current[channelId] = originalContent;
      setPendingMediaFile(originalPendingMedia);
      alert(error instanceof Error ? error.message : 'Failed to send message');
    } finally {
      setIsUploadingMedia(false);
      setIsSubmitting(false);
      requestAnimationFrame(() => {
        textareaRef.current?.focus({ preventScroll: true });
      });
    }
  };

  const queueMediaFile = (file?: File) => {
    if (!file) return;

    const mime = file.type.toLowerCase();
    const isImage = mime.startsWith('image/');
    const isVideo = mime.startsWith('video/');
    if (!isImage && !isVideo) {
      alert('Only image and video files are supported.');
      return;
    }

    setPendingMediaFile(file);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      refreshMentionContext();
    });
  };

  const handleComposerDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isUploadingMedia) {
      setIsDragOverComposer(true);
    }
  };

  const handleComposerDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOverComposer(false);
  };

  const handleComposerDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOverComposer(false);

    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    queueMediaFile(file);
  };

  const handleComposerPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;

    for (const item of Array.from(items)) {
      if (item.kind !== 'file') continue;
      if (!item.type.startsWith('image/')) continue;

      const file = item.getAsFile();
      if (!file) continue;

      e.preventDefault();
      queueMediaFile(file);
      return;
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const isMobileViewport = typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;

    if (e.key === 'Escape') {
      setReplyingTo(null);
      setEditingMessage(null);
      return;
    }

    if (mentionContext && mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((prev) => (prev + 1) % mentionCandidates.length);
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((prev) => (prev - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        applyMention(mentionCandidates[mentionIndex] || mentionCandidates[0]);
        return;
      }
    }

    if (e.key === 'Tab') {
      e.preventDefault();

      if (mentionContext && mentionCandidates.length > 0) {
        applyMention(mentionCandidates[mentionIndex] || mentionCandidates[0]);
        return;
      }

      if (e.shiftKey) {
        handleListUnindent();
        return;
      }
      handleListIndent();
      return;
    }

    if (e.key === 'ArrowUp' && e.altKey && !content.trim() && !editingMessage) {
      const lastOwn = [...messages]
        .reverse()
        .find((m) => m.user_id === currentUser?.id && !m.deleted);

      if (lastOwn) {
        e.preventDefault();
        setEditingMessage(lastOwn);
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      if (handleListEnter()) {
        e.preventDefault();
        return;
      }

      // Mobile soft keyboard enter should create newline.
      // Use Ctrl/Cmd+Enter (hardware keyboard) to send on mobile.
      if (isMobileViewport && !e.ctrlKey && !e.metaKey) {
        return;
      }

      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <form onSubmit={handleSubmit} className="shrink-0 border-t border-gray-200 p-3 sm:p-4">
      {(replyingTo || editingMessage) && (
        <div className="mb-2 flex items-center justify-between rounded border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
          {editingMessage ? (
            <span>Editing message</span>
          ) : (
            <div className="flex items-center gap-3">
              <span>Replying to {replyingTo?.user?.display_name || 'user'}</span>
              <label className="inline-flex items-center gap-1 text-xs text-gray-600">
                <input
                  type="checkbox"
                  checked={mentionOnReply}
                  onChange={(e) => setMentionOnReply(e.target.checked)}
                />
                Mention
              </label>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setReplyingTo(null);
              setEditingMessage(null);
              setContent('');
            }}
            className="text-xs text-gray-500 hover:text-gray-800"
          >
            Cancel
          </button>
        </div>
      )}

      {threadMode && (
        <div className="mb-2">
          <label className="inline-flex items-center gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={alsoSendToChannel}
              onChange={(e) => setAlsoSendToChannel(e.target.checked)}
              className="rounded"
            />
            Also send to #{channel?.name || 'channel'}
          </label>
        </div>
      )}

      <div
        className={`rounded-xl border bg-chat-input text-sidebar-text shadow-sm focus-within:border-sidebar-active focus-within:ring-1 focus-within:ring-sidebar-active ${
          isDragOverComposer
            ? 'border-sidebar-active ring-2 ring-sidebar-active/40'
            : 'border-channel-border'
        }`}
        onDragOver={handleComposerDragOver}
        onDragEnter={handleComposerDragOver}
        onDragLeave={handleComposerDragLeave}
        onDrop={handleComposerDrop}
      >
        <div className="hidden items-center gap-1 border-b border-channel-border px-2 py-1.5 sm:flex">
          <button type="button" onClick={() => wrapSelection('**')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="Bold">B</button>
          <button type="button" onClick={() => wrapSelection('*')} className="rounded px-2 py-1 text-xs italic text-sidebar-text hover:bg-message-hover" title="Italic">I</button>
          <button type="button" onClick={() => wrapSelection('~~')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="Strikethrough">S</button>
          <button type="button" onClick={() => wrapSelection('[', '](https://)')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="Link">🔗</button>
          <button type="button" onClick={() => prefixLine('- ')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="List">•</button>
          <button type="button" onClick={() => prefixLine('1. ')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="Numbered list">1.</button>
          <button type="button" onClick={() => prefixLine('> ')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="Quote">❝</button>
          <button type="button" onClick={() => wrapSelection('`')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="Inline code">&lt;/&gt;</button>
          <button type="button" onClick={() => insertAtCursor('\n```\n\n```')} className="rounded px-2 py-1 text-xs text-sidebar-text hover:bg-message-hover" title="Code block">⌘</button>
        </div>

        <div className="px-3 pt-2">
          <div className="relative">
          {content.length > 0 && !isComposerFocused && (
            <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
              <div className="max-h-52 min-h-[60px] whitespace-pre-wrap break-words text-sm text-text-primary">
                {composerSegments.map((segment, index) => {
                  if (segment.type === 'emoji') {
                    return (
                      <img
                        key={`emoji-${segment.value}-${index}`}
                        src={segment.imageUrl}
                        alt={segment.value}
                        className="mx-0.5 inline-block h-5 w-5 object-contain align-text-bottom"
                        loading="lazy"
                      />
                    );
                  }

                  return <span key={`text-${index}`}>{segment.value}</span>;
                })}
              </div>
            </div>
          )}
          <textarea
            ref={textareaRef}
            value={content}
            onChange={(e) => {
              const textarea = e.target;
              const selectionStart = textarea.selectionStart ?? textarea.value.length;
              const nextValue = applyEmojiSpellShield(textarea.value);
              const nextSelection = applyEmojiSpellShield(textarea.value.slice(0, selectionStart)).length;

              setContent(nextValue);
              handleTyping();
              requestAnimationFrame(() => {
                textareaRef.current?.setSelectionRange(nextSelection, nextSelection);
                refreshMentionContext();
              });
            }}
            onKeyDown={handleKeyDown}
            onPaste={handleComposerPaste}
            onKeyUp={() => refreshMentionContext()}
            onClick={() => refreshMentionContext()}
            onFocus={() => setIsComposerFocused(true)}
            onBlur={() => setIsComposerFocused(false)}
            placeholder={editingMessage
              ? 'Edit message'
              : channel?.type === 'dm'
                ? `Message @${channel?.dm_user?.username || channel?.name || 'user'}`
                : `Message #${channel?.name || 'channel'}`}
            className={`relative z-10 max-h-52 min-h-[40px] w-full resize-none bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none sm:min-h-[60px] ${
              content.length > 0 && !isComposerFocused ? 'text-transparent caret-text-primary' : ''
            }`}
            rows={1}
            spellCheck
          />

          {mentionContext && mentionCandidates.length > 0 && (
            <div className="mention-suggest-menu absolute bottom-2 left-0 z-30 w-full max-w-sm overflow-hidden rounded-md border border-gray-200 bg-white shadow-lg">
              {mentionCandidates.map((u, idx) => (
                <button
                  key={u.id}
                  type="button"
                  onMouseDown={(evt) => {
                    evt.preventDefault();
                    applyMention(u);
                  }}
                  className={`mention-suggest-item flex w-full items-center gap-2 px-3 py-2 text-left text-sm ${
                    idx === mentionIndex ? 'mention-suggest-item--active' : 'text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  {u.kind === 'everyone' ? (
                    <span className="mention-suggest-everyone-badge inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-500 text-xs font-semibold text-white">
                      @
                    </span>
                  ) : (
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-sidebar-active text-xs text-white">
                      {(u.display_name?.[0] || u.username[0] || '?').toUpperCase()}
                    </span>
                  )}
                  <span className="truncate">
                    <span className="font-medium">{u.display_name}</span>
                    <span className="mention-suggest-meta ml-1 text-xs text-gray-500">
                      @{u.username}{u.kind === 'everyone' ? ' • notify all' : ''}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          </div>

          {pendingMediaFile && (
            <div className="mb-2 flex items-center justify-between rounded border border-gray-200 bg-white px-3 py-2 text-xs text-gray-700">
              <div className="truncate">
                Attached: <span className="font-medium">{pendingMediaFile.name}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPendingMediaFile(null);
                  if (mediaInputRef.current) {
                    mediaInputRef.current.value = '';
                  }
                }}
                className="ml-3 rounded px-2 py-1 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                title="Remove attachment"
              >
                Remove
              </button>
            </div>
          )}

          {isDragOverComposer && (
            <div className="mb-2 rounded-md border border-dashed border-sidebar-active bg-blue-50 px-3 py-2 text-xs text-sidebar-active">
              Drop image/video here to attach
            </div>
          )}
        </div>

        <div className="flex items-center justify-between px-2 pb-2">
          <div className="flex items-center gap-1 text-gray-600">
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => queueMediaFile(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              disabled={isUploadingMedia || isSubmitting}
              className="rounded-md p-2.5 text-base text-sidebar-text hover:bg-message-hover disabled:cursor-not-allowed disabled:opacity-50"
              title="Attach image or video"
            >
              {isUploadingMedia ? '…' : '+'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                // Blur textarea on mobile so the virtual keyboard dismisses
                // before the emoji bottom sheet appears
                if (window.innerWidth < 640) {
                  textareaRef.current?.blur();
                }
                setComposerEmojiPicker({ x: e.clientX, y: e.clientY - 8 });
              }}
              className="rounded-md p-2.5 text-lg text-sidebar-text hover:bg-message-hover"
              title="Emoji"
            >
              😊
            </button>
            <button
              type="button"
              onClick={() => {
                insertAtCursor('@');
                requestAnimationFrame(() => refreshMentionContext());
              }}
              className="rounded-md p-2.5 text-base text-sidebar-text hover:bg-message-hover"
              title="Mention"
            >
              @
            </button>
            <button type="button" onClick={() => insertAtCursor('#')} className="rounded-md p-2.5 text-base text-sidebar-text hover:bg-message-hover" title="Channel reference">#</button>
          </div>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onPointerDown={(e) => e.preventDefault()}
            onTouchStart={(e) => e.preventDefault()}
            onClick={() => handleSubmit()}
            disabled={(!content.trim() && !pendingMediaFile) || isSubmitting || isUploadingMedia}
            className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white transition active:bg-emerald-500 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? 'Sending…' : isUploadingMedia ? 'Uploading…' : 'Send'}
          </button>
        </div>

      </div>

      {composerEmojiPicker && (
        <EmojiPicker
          x={composerEmojiPicker.x}
          y={composerEmojiPicker.y}
          onClose={() => setComposerEmojiPicker(null)}
          onSelect={(emoji) => {
            insertAtCursor(emoji);
            setComposerEmojiPicker(null);
          }}
        />
      )}
    </form>
  );
}
