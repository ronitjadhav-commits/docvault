/*
 * DocVault: expiry reminders on the phone (Web Push). Only shows the reminder the server sends
 * (supabase/functions/send-reminders: dates only) and opens the Expiring list when it is tapped. It keeps nothing
 * offline and never sees a document.
 */
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let m = {}
  try {
    m = event.data ? event.data.json() : {}
  } catch {
    m = { title: 'DocVault reminder', body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(m.title || 'DocVault reminder', {
      body: m.body || '',
      tag: m.tag || undefined,
      renotify: !!m.tag,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: typeof m.url === 'string' && m.url.startsWith('/') && !m.url.startsWith('//') ? m.url : '/expiring' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/expiring', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (new URL(c.url).origin === self.location.origin && 'focus' in c) {
          return c.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w))
        }
      }
      return self.clients.openWindow(url)
    }),
  )
})
