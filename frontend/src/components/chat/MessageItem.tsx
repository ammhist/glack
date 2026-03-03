import { useState, useCallback } from 'react';
import { format } from 'date-fns';
import clsx from 'clsx';
import type { Message } from '../../types';
import { MessageContent } from './MessageContent';
import { ReactionBar } from './ReactionBar';
import { ReplyPreview } from './ReplyPreview';
import { MessageContextMenu } from './MessageContextMenu';
import { EmojiPicker } from './EmojiPicker';
import { useAuthStore } from '../../store/authStore';
import { useMessageStore } from '../../store/messageStore';
import { useNotificationStore } from '../../store/notificationStore';
import { useWebSocket } from '../../hooks/useWebSocket';
import { messagesApi } from '../../api/messages';
import { pinsApi } from '../../api/pins';
import { UserAvatar } from '../common/UserAvatar';
import { dmsApi } from '../../api/dms';
import { parseServerDate } from '../../utils/datetime';
import { useChannelStore } from '../../store/channelStore';
import { usePresenceStore } from '../../store/presenceStore';
import { emojiApi } from '../../api/emoji';
import { useEmojiStore } from '../../store/emojiStore';
import { useRolesStore } from '../../store/rolesStore';

interface MessageItemProps {
  message: Message;
  showAvatar: boolean;
  allMessages?: Message[];
}

export function MessageItem({ message, showAvatar, allMessages = [] }: MessageItemProps) {
  const timestamp = parseServerDate(message.created_at);
  const displayName = message.user?.display_name || 'Unknown';
  const currentUser = useAuthStore((s) => s.user);
  const isOwnMessage = currentUser?.id === message.user_id;
  const canManageMessages =
    !!currentUser?.is_admin ||
    !!currentUser?.roles?.some((r) => r.permissions.includes('manage_messages'));
  const canDelete = isOwnMessage || canManageMessages;
  const channels = useChannelStore((s) => s.channels);
  const addChannel = useChannelStore((s) => s.addChannel);
  const selectChannel = useChannelStore((s) => s.selectChannel);
  const setMyVoiceState = usePresenceStore((s) => s.setMyVoiceState);
  const voiceParticipants = usePresenceStore((s) => s.voiceParticipants);
  const { setEditingMessage } = useMessageStore();
  const openThread = useMessageStore((s) => s.openThread);
  const blockedUsers = useNotificationStore((s) => s.blockedUsers);
  const isBlocked = blockedUsers.has(message.user_id);
  const { sendReactionAdd, sendReactionRemove } = useWebSocket();
  const addEmoji = useEmojiStore((s) => s.addEmoji);
  // Derive role color directly from userRolesMap so live role changes re-render name color
  const roleColor = useRolesStore((s) => {
    const roles = s.userRolesMap[message.user_id];
    if (!roles || roles.length === 0) return undefined;
    return [...roles].sort((a, b) => b.position - a.position)[0]?.color;
  });
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; imageUrl?: string; emojiSourceUrl?: string } | null>(null);
  const [emojiPicker, setEmojiPicker] = useState<{ x: number; y: number } | null>(null);
  const [showBlockedContent, setShowBlockedContent] = useState(false);

  const handleContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();

    const target = e.target as HTMLElement;
    const imageEl = target.closest('img[data-message-image-url]') as HTMLImageElement | null;
    const imageUrl = imageEl?.dataset.messageImageUrl;
    const isEmojiConvertible = imageEl?.dataset.messageImagePng === 'true';

    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      imageUrl,
      emojiSourceUrl: currentUser?.is_admin && isEmojiConvertible ? imageUrl : undefined,
    });
  }, [currentUser?.is_admin]);

  const handleReply = useCallback(() => {
    openThread(message.channel_id, message.id);
    setContextMenu(null);
  }, [message, openThread]);

  const handleEdit = useCallback(() => {
    setEditingMessage(message);
    setContextMenu(null);
  }, [message, setEditingMessage]);

  const handleDelete = useCallback(async () => {
    setContextMenu(null);
    await messagesApi.delete(message.channel_id, message.id);
  }, [message]);

  const handlePin = useCallback(async () => {
    setContextMenu(null);
    await pinsApi.pin(message.channel_id, message.id);
  }, [message]);

  const handleCopyText = useCallback(async () => {
    const text = message.content || '';

    const fallbackCopy = () => {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    };

    let copied = false;

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      copied = fallbackCopy();
    }

    if (!copied) {
      alert('Could not copy text to clipboard.');
    }

    setContextMenu(null);
  }, [message.content]);

  const handleCopyImage = useCallback(async () => {
    const imageUrl = contextMenu?.imageUrl;
    if (!imageUrl) {
      setContextMenu(null);
      return;
    }

    const fallbackCopyText = (text: string) => {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.left = '-9999px';
      textarea.style.top = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    };

    let copied = false;

    try {
      if (navigator.clipboard?.write && 'ClipboardItem' in window) {
        const response = await fetch(imageUrl);
        if (response.ok) {
          const blob = await response.blob();
          if (blob.size > 0) {
            const mimeType = blob.type.startsWith('image/') ? blob.type : 'image/png';
            const item = new ClipboardItem({ [mimeType]: blob });
            await navigator.clipboard.write([item]);
            copied = true;
          }
        }
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(imageUrl);
          copied = true;
        }
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      copied = fallbackCopyText(imageUrl);
    }

    if (!copied) {
      alert('Could not copy image.');
    }

    setContextMenu(null);
  }, [contextMenu?.imageUrl]);

  const handleReport = useCallback(async () => {
    setContextMenu(null);
    const reason = prompt('Report reason:');
    if (reason) {
      const { api } = await import('../../api/client');
      await api.post(`/messages/${message.id}/report`, { reason });
    }
  }, [message.id]);

  const handleBlockUser = useCallback(() => {
    setContextMenu(null);
    useNotificationStore.getState().blockUser(message.user_id);
  }, [message.user_id]);

  const handleCreateEmojiFromImage = useCallback(async () => {
    if (!currentUser?.is_admin || !contextMenu?.emojiSourceUrl) return;

    const imageUrl = contextMenu.emojiSourceUrl;
    const name = prompt('Emoji name (letters, numbers, underscore):');
    if (!name) {
      setContextMenu(null);
      return;
    }

    const normalizedName = name.trim().toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');
    if (!normalizedName) {
      alert('Invalid emoji name.');
      setContextMenu(null);
      return;
    }

    setContextMenu(null);
    try {
      const response = await emojiApi.createFromUrl(normalizedName, imageUrl);
      addEmoji(response.emoji);
      alert(`Created emoji :${normalizedName}:`);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Failed to create emoji');
    }
  }, [currentUser?.is_admin, contextMenu, addEmoji]);

  const handleToggleReaction = useCallback(
    (emoji: string) => {
      const hasReacted = message.reactions?.some(
        (r) => r.emoji === emoji && r.user_id === currentUser?.id
      );
      if (hasReacted) {
        sendReactionRemove(message.id, emoji);
      } else {
        sendReactionAdd(message.id, emoji);
      }
    },
    [message, currentUser, sendReactionAdd, sendReactionRemove]
  );

  const handleOpenEmojiPicker = useCallback((x: number, y: number) => {
    setEmojiPicker({ x, y });
    setContextMenu(null);
  }, []);

  const handleSelectReaction = useCallback(
    (emoji: string) => {
      sendReactionAdd(message.id, emoji);
      setEmojiPicker(null);
    },
    [message.id, sendReactionAdd]
  );

  const handleAddReaction = useCallback(() => {
    if (contextMenu) {
      handleOpenEmojiPicker(contextMenu.x, contextMenu.y);
      return;
    }

    handleOpenEmojiPicker(window.innerWidth / 2 - 160, window.innerHeight / 2 - 180);
  }, [contextMenu, handleOpenEmojiPicker]);

  const handleOpenDmWithAuthor = useCallback(async () => {
    if (!message.user_id || message.user_id === currentUser?.id) return;

    const existingDm = channels.find(
      (c) => c.type === 'dm' && c.dm_user?.id === message.user_id
    );

    if (existingDm) {
      selectChannel(existingDm.id);
      return;
    }

    try {
      const response = await dmsApi.create(message.user_id);
      addChannel(response.channel);
      selectChannel(response.channel.id);
    } catch (error) {
      console.error('Failed to open DM:', error);
    }
  }, [message.user_id, currentUser?.id, channels, addChannel, selectChannel]);

  const handleCallAuthor = useCallback(async () => {
    if (!message.user_id || message.user_id === currentUser?.id) return;

    let dmChannelId: string | undefined;
    const existingDm = channels.find(
      (c) => c.type === 'dm' && c.dm_user?.id === message.user_id
    );

    if (existingDm) {
      dmChannelId = existingDm.id;
      selectChannel(existingDm.id);
    } else {
      try {
        const response = await dmsApi.create(message.user_id);
        addChannel(response.channel);
        dmChannelId = response.channel.id;
        selectChannel(response.channel.id);
      } catch (error) {
        console.error('Failed to open DM for call:', error);
        return;
      }
    }

    if (dmChannelId) {
      setMyVoiceState({ channelId: dmChannelId });
    }
  }, [message.user_id, currentUser?.id, channels, addChannel, selectChannel, setMyVoiceState]);

  // Call log messages
  const isCallMsg =
    message.content === '__call_started__' ||
    message.content === '__call_missed__' ||
    message.content.startsWith('__call_ended__:');

  if (isCallMsg) {
    const isStarted = message.content === '__call_started__';
    const isMissed = message.content === '__call_missed__';
    const durationSec = message.content.startsWith('__call_ended__:')
      ? parseInt(message.content.split(':')[1], 10)
      : 0;
    const durationLabel = durationSec > 0
      ? (durationSec >= 3600
          ? `${Math.floor(durationSec / 3600)}h ${Math.floor((durationSec % 3600) / 60)}m`
          : durationSec >= 60
            ? `${Math.floor(durationSec / 60)}m ${durationSec % 60}s`
            : `${durationSec}s`)
      : '';
    const callActive = (voiceParticipants.get(message.channel_id) || []).length > 0;
    const canJoin = isStarted && callActive;

    return (
      <div className={clsx('group flex gap-3 rounded px-2 py-1 hover:bg-message-hover')}>
        {showAvatar ? (
          <button type="button" className="shrink-0" onClick={handleOpenDmWithAuthor} disabled={isOwnMessage}>
            <UserAvatar avatarUrl={message.user?.avatar_url} displayName={displayName} />
          </button>
        ) : (
          <div className="w-8 shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          {showAvatar && (
            <div className="flex items-baseline gap-2">
              <span className="font-semibold" style={{ color: roleColor ?? undefined }}>{displayName}</span>
              <span className="text-xs text-sidebar-muted">{format(timestamp, 'h:mm a')}</span>
            </div>
          )}
          <div className={clsx(
            'mt-0.5 inline-flex items-center gap-3 rounded-lg border px-3 py-2',
            isMissed
              ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300'
              : isStarted
                ? 'border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-950 dark:text-green-300'
                : 'border-gray-200 bg-gray-50 text-gray-600 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400'
          )}>
            <svg className="h-4 w-4 shrink-0" fill="currentColor" viewBox="0 0 24 24">
              {isMissed ? (
                <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2zM19.59 3L21 4.41 16.41 9H20v2h-6V5h2v3.59L19.59 3z" />
              ) : (
                <path d="M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" />
              )}
            </svg>
            <span className="text-sm font-medium">
              {isMissed
                ? (isOwnMessage ? 'Missed call' : 'You missed a call')
                : isStarted
                  ? (callActive ? 'Call in progress' : 'Call started')
                  : `Call ended${durationLabel ? ` · ${durationLabel}` : ''}`}
            </span>
            {canJoin && (
              <button
                onClick={() => {
                  setMyVoiceState({ channelId: message.channel_id });
                  selectChannel(message.channel_id);
                }}
                className="ml-1 rounded-md bg-green-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700"
              >
                Join
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Deleted message
  if (message.deleted) {
    return (
      <div className={clsx('group flex gap-3 rounded px-2 py-1', !showAvatar && 'pl-12')}>
        {showAvatar && <div className="h-8 w-8 shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="italic text-gray-400">This message has been deleted</p>
        </div>
      </div>
    );
  }

  // Blocked user message
  if (isBlocked && !showBlockedContent) {
    return (
      <div className={clsx('group flex gap-3 rounded px-2 py-1', !showAvatar && 'pl-12')}>
        {showAvatar && <div className="h-8 w-8 shrink-0" />}
        <div className="min-w-0 flex-1">
          <p className="italic text-gray-400">
            Blocked message{' '}
            <button
              onClick={() => setShowBlockedContent(true)}
              className="text-xs text-blue-500 hover:underline"
            >
              Show
            </button>
          </p>
        </div>
      </div>
    );
  }

  // Reply-to message lookup
  const replyToMessage = message.reply_to_id
    ? allMessages.find((m) => m.id === message.reply_to_id) || message.reply_to
    : undefined;

  return (
    <>
      <div
        className={clsx(
          'group flex gap-3 rounded px-2 py-1 hover:bg-message-hover'
        )}
        onContextMenu={handleContextMenu}
      >
        {showAvatar ? (
          <button
            type="button"
            className="shrink-0"
            title={isOwnMessage ? displayName : `Message ${displayName}`}
            onClick={handleOpenDmWithAuthor}
            disabled={isOwnMessage}
          >
            <UserAvatar
              avatarUrl={message.user?.avatar_url}
              displayName={displayName}
            />
          </button>
        ) : (
          <div className="w-8 shrink-0" />
        )}

        <div className="min-w-0 flex-1">
          {(showAvatar || (message.thread_id && message.also_send_to_channel)) && (
            <div className="flex items-baseline gap-2">
              <button
                type="button"
                className="font-semibold hover:underline disabled:no-underline"
                style={{ color: roleColor ?? undefined }}
                title={isOwnMessage ? displayName : `Message ${displayName}`}
                onClick={handleOpenDmWithAuthor}
                disabled={isOwnMessage}
              >
                {displayName}
              </button>
              <span className="text-xs text-sidebar-muted">
                {format(timestamp, 'h:mm a')}
              </span>
            </div>
          )}

          {/* Thread context for messages sent from thread to channel */}
          {message.thread_id && message.also_send_to_channel && (
            <button
              onClick={() => openThread(message.channel_id, message.thread_id!)}
              className="mb-1 flex w-full items-start gap-2 overflow-hidden rounded border-l-4 border-sidebar-active bg-message-bg px-3 py-2 text-sm hover:bg-message-hover"
            >
              <svg className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              <div className="min-w-0 flex-1 text-left">
                <div className="text-xs font-medium text-blue-600">Thread</div>
                <div className="truncate text-gray-600">
                  {allMessages.find((m) => m.id === message.thread_id)?.content?.substring(0, 100) || 'View thread'}
                </div>
              </div>
            </button>
          )}

          {/* Reply preview */}
          {replyToMessage && (
            <ReplyPreview
              replyToMessage={replyToMessage}
              onJumpToMessage={(id: string) => {
                document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
              }}
            />
          )}

          <div id={`msg-${message.id}`}>
            <MessageContent content={message.content} />
          </div>

          {/* Edited indicator */}
          {message.edited_at && (
            <span className="text-xs text-sidebar-muted" title={`Edited ${format(parseServerDate(message.edited_at), 'PPpp')}`}>
              (edited)
            </span>
          )}

          {/* Reactions */}
          {message.reactions && message.reactions.length > 0 && (
            <ReactionBar
              reactions={message.reactions}
              currentUserId={currentUser?.id || ''}
              onToggleReaction={handleToggleReaction}
              onAddReaction={(e: React.MouseEvent) => handleOpenEmojiPicker(e.clientX, e.clientY)}
            />
          )}

          {/* Thread indicator for root messages with replies */}
          {message.reply_count !== undefined && message.reply_count > 0 && (
            <button
              onClick={() => openThread(message.channel_id, message.id)}
              className="mt-1 inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs text-blue-600 hover:bg-blue-50"
            >
              <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
              {message.reply_count} {message.reply_count === 1 ? 'reply' : 'replies'}
              {message.latest_reply_at && (
                <span className="text-gray-500">
                  · {format(parseServerDate(message.latest_reply_at), 'h:mm a')}
                </span>
              )}
            </button>
          )}
        </div>

        {/* Hover actions */}
        <div className="invisible flex shrink-0 items-start gap-1 group-hover:visible">
          {!showAvatar && (
            <span className="self-center text-xs text-sidebar-muted">
              {format(timestamp, 'h:mm a')}
            </span>
          )}
          <button
            onClick={(e) => handleOpenEmojiPicker(e.clientX, e.clientY)}
            className="rounded p-1 text-sidebar-muted hover:bg-message-hover hover:text-sidebar-text"
            title="React"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </button>
          <button
            onClick={handleReply}
            className="rounded p-1 text-sidebar-muted hover:bg-message-hover hover:text-sidebar-text"
            title="Reply"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
            </svg>
          </button>
        </div>
      </div>

      {/* Context menu */}
      {contextMenu && (
        <MessageContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          message={message}
          isOwnMessage={isOwnMessage}
          canDelete={canDelete}
          onClose={() => setContextMenu(null)}
          onReply={handleReply}
          onMessageUser={async () => {
            setContextMenu(null);
            await handleOpenDmWithAuthor();
          }}
          onCallUser={async () => {
            setContextMenu(null);
            await handleCallAuthor();
          }}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onPin={handlePin}
          onReact={handleAddReaction}
          canCreateEmojiFromImage={!!contextMenu.emojiSourceUrl}
          onCreateEmojiFromImage={handleCreateEmojiFromImage}
          onCopyText={handleCopyText}
          onCopyImage={contextMenu.imageUrl ? handleCopyImage : undefined}
          onReport={handleReport}
          onBlockUser={handleBlockUser}
        />
      )}

      {emojiPicker && (
        <EmojiPicker
          x={emojiPicker.x}
          y={emojiPicker.y}
          onClose={() => setEmojiPicker(null)}
          onSelect={handleSelectReaction}
        />
      )}
    </>
  );
}
