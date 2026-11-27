/*
 * The service worker of nexfolk, for notifications in the browser only (taken over from nexnotes' `public/sw.js`,
 * its part "Notifications"). It shows what the server sent, encrypted for this browser and decrypted by it (the
 * birthdays of the day, a test notification), and a tap opens the page it names: in a window of nexfolk that is open
 * already (the page navigates, `src/folk/push.ts`), or in a new one.
 *
 * It touches no request: no fetch handler, nothing kept. The server gives this file with "no-cache", so a new build is
 * a new worker at the next visit.
 */
'use strict'

/** Only an address inside nexfolk, never another site. */
function inside(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') ? url : '/'
}

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const title = typeof data.title === 'string' && data.title ? data.title : 'nexfolk'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === 'string' ? data.body : '',
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      icon: '/logo.svg',
      data: { url: inside(data.url) },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = inside(event.notification.data && event.notification.data.url)
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue
        await client.focus()
        client.postMessage({ type: 'nexfolk-open', url: path })
        return
      }
      await self.clients.openWindow(path)
    })(),
  )
})
