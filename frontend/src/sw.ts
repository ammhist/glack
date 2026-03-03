/// <reference lib="WebWorker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { clientsClaim } from 'workbox-core';

declare let self: ServiceWorkerGlobalScope;

// In dev mode, skip workbox precaching to prevent constant updates
if (import.meta.env.DEV) {
  self.skipWaiting();
  clientsClaim();
} else {
  // Production: use full workbox precaching
  self.skipWaiting();
  clientsClaim();
  cleanupOutdatedCaches();
  precacheAndRoute(self.__WB_MANIFEST);
}

// ─── Web Push handler ────────────────────────────────────────────────────────

interface PushPayload {
  title: string;
  body: string;
  channel_id?: string;
  message_id?: string;
}

self.addEventListener('push', (event: PushEvent) => {
  console.log('[SW] Push event received:', event);
  if (!event.data) {
    console.log('[SW] No push data');
    return;
  }

  let data: PushPayload;
  try {
    data = event.data.json() as PushPayload;
    console.log('[SW] Push data parsed:', data);
  } catch (err) {
    console.log('[SW] Failed to parse JSON, using text:', err);
    data = { title: 'Glack', body: event.data.text() };
  }

  const options = {
    body: data.body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: `glack-ch-${data.channel_id ?? 'default'}`,
    renotify: true,
    silent: false,
    data: {
      channel_id: data.channel_id,
      message_id: data.message_id,
      url: data.channel_id ? `/?channel=${data.channel_id}` : '/',
    },
  };

  console.log('[SW] Showing notification:', data.title, options);
  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

// ─── Notification click handler ──────────────────────────────────────────────

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();

  const targetUrl: string = event.notification.data?.url ?? '/';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        // Focus an existing tab if one is open
        for (const client of clients) {
          if ('focus' in client) {
            void (client as WindowClient).navigate(targetUrl);
            return (client as WindowClient).focus();
          }
        }
        // Otherwise open a new window
        return self.clients.openWindow(targetUrl);
      })
  );
});

// ─── Push subscription change ────────────────────────────────────────────────

self.addEventListener('pushsubscriptionchange', (event) => {
  // Re-subscribe automatically and tell the app to re-register with the server
  const e = event as PushSubscriptionChangeEvent;
  event.waitUntil(
    self.registration.pushManager
      .subscribe(e.oldSubscription?.options ?? { userVisibleOnly: true })
      .then((sub) => {
        // Notify all app clients to update the subscription on the server
        self.clients.matchAll().then((clients) => {
          clients.forEach((client) =>
            client.postMessage({ type: 'push_subscription_changed', subscription: sub.toJSON() })
          );
        });
      })
  );
});
