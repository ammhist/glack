import { api } from './client';

export const pushApi = {
  /** Fetch the VAPID public key from the server. */
  getVapidPublicKey: () =>
    api.get<{ vapid_public_key: string }>('/push/vapid-public-key'),

  /** Register a push subscription with the server. */
  subscribe: (sub: { endpoint: string; p256dh: string; auth: string }) =>
    api.post<{ success: boolean }>('/push/subscribe', sub),

  /** Remove a push subscription from the server. */
  unsubscribe: (endpoint: string) =>
    api.deleteWithBody<{ success: boolean }>('/push/subscribe', { endpoint }),
};
