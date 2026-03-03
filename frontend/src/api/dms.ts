import { api } from './client';
import type { Channel } from '../types';

export const dmsApi = {
  create: (targetUserId: string) =>
    api.post<{ channel: Channel }>('/dms', { target_user_id: targetUserId }),
};
