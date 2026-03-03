import { api } from './client';
import type { User } from '../types';

const normalizeLiveKitServerUrl = (serverUrl: string): string => {
  try {
    const url = new URL(serverUrl);

    // If backend returns localhost while frontend is opened on LAN IP/hostname,
    // force the browser-visible hostname so the socket is reachable.
    if (url.hostname === 'localhost' && window.location.hostname !== 'localhost') {
      url.hostname = window.location.hostname;
    }

    // In local HTTPS dev we proxy /rtc through Vite on the frontend port.
    // If backend URL has no explicit port, use the current frontend port.
    if (!url.port && window.location.port) {
      url.port = window.location.port;
    }

    // Avoid mixed-content if frontend is HTTPS.
    if (window.location.protocol === 'https:') {
      if (url.protocol === 'ws:') url.protocol = 'wss:';
      if (url.protocol === 'http:') url.protocol = 'https:';
    }

    return `${url.protocol}//${url.host}`;
  } catch {
    return serverUrl;
  }
};

export const voiceApi = {
  getToken: async (channelId: string) => {
    const response = await api.post<{ token: string; server_url: string }>(
      `/voice/${channelId}/token`
    );

    return {
      ...response,
      server_url: normalizeLiveKitServerUrl(response.server_url),
    };
  },

  getParticipants: (channelId: string) =>
    api.get<{ participants: User[] }>(`/voice/${channelId}/participants`),
};
