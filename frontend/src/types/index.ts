export interface Role {
  id: string;
  name: string;
  color: string;
  permissions: string[];
  position: number;
  created_at: string;
}

export interface User {
  id: string;
  username: string;
  display_name: string;
  is_admin?: boolean;
  is_banned?: boolean;
  avatar_url?: string;
  created_at?: string;
  roles?: Role[];
}

export interface Channel {
  id: string;
  name: string;
  type: 'text' | 'voice' | 'whiteboard' | 'dm';
  description?: string;
  dm_user?: User;
  position: number;
  created_at: string;
}

export interface Message {
  id: string;
  channel_id: string;
  user_id: string;
  content: string;
  created_at: string;
  edited_at?: string;
  deleted?: boolean;
  reply_to_id?: string;
  reply_to?: Message;
  thread_id?: string;
  reply_count?: number;
  latest_reply_at?: string;
  also_send_to_channel?: boolean;
  user?: User;
  reactions?: Reaction[];
  is_pinned?: boolean;
}

export interface Reaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
}

export interface ReactionGroup {
  emoji: string;
  count: number;
  users: { id: string; username: string; display_name: string }[];
  me: boolean;
}

export interface Pin {
  id: string;
  channel_id: string;
  message_id: string;
  message?: Message;
  pinned_by: string;
  created_at: string;
}

export interface CustomEmoji {
  id: string;
  name: string;
  image_url: string;
  uploaded_by: string;
  created_at: string;
}

export interface ReadStatus {
  channel_id: string;
  last_read_message_id?: string;
  last_read_at: string;
}

export interface UnreadInfo {
  channel_id: string;
  count: number;
}

export type ChannelAlertLevel =
  | 'none'
  | 'mentions'
  | 'mentions_everyone'
  | 'all';

export interface Block {
  blocked_id: string;
  created_at: string;
}

export interface AuthResponse {
  user: User;
  session_token: string;
  expires_at: string;
}

// WebSocket message types
export type WSMessageType =
  | 'ready'
  | 'message_create'
  | 'message_update'
  | 'message_delete'
  | 'channel_create'
  | 'channel_update'
  | 'channel_delete'
  | 'presence_update'
  | 'typing_start'
  | 'typing_stop'
  | 'voice_state_update'
  | 'whiteboard_update'
  | 'reaction_add'
  | 'reaction_remove'
  | 'pin_add'
  | 'pin_remove'
  | 'emoji_create'
  | 'emoji_delete'
  | 'role_create'
  | 'role_update'
  | 'role_delete'
  | 'role_member_add'
  | 'role_member_remove'
  | 'kicked'
  | 'user_update'
  | 'call_incoming'
  | 'call_ended'
  | 'call_declined'
  | 'pong';

export interface WSMessage {
  type: WSMessageType;
  [key: string]: unknown;
}

export interface TypingUser {
  user_id: string;
  user: User;
  channel_id: string;
  timestamp: number;
}
