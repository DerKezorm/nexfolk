/**
 * Notifications in this browser (Web Push), taken over from nexnotes (`src/notify/browser.ts`, `api.ts`, `open.ts`):
 * the service worker (`public/sw.js`), the browser's permission, and the sign-up at the server
 * (`backend/app/routers/notify.py`). The permission is the browser's own and holds per browser; the sign-up belongs
 * to the session, so after signing in again the page signs the browser up by itself while the permission stands.
 * What arrives is the birthdays of the day (My account › Notifications › Birthdays) and the test notification.
 */
import { api } from '../api/client'

/** `on`: notifications come here; `off`: they could, nobody allowed them yet; `denied`: the browser refuses them;
 * `unsupported`: this browser cannot (an iPhone's Safari outside a web app on the Home Screen, an old browser). */
export type BrowserState = 'on' | 'off' | 'denied' | 'unsupported'

export type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }

export type PushDevices = {
  /** nexfolk has no app of its own on the phone: always empty. */
  apps: { id: number; name: string }[]
  /** Browsers that allowed notifications; `this` is the one asking. */
  browsers: { id: number; browser: string; system: string; this: boolean; since: string | null; last_ok_at: string | null }[]
  this_browser: boolean
}

export const pushApi = {
  state: () => api<{ key: string; subscribed: boolean }>('/api/notify/webpush'),
  subscribe: (subscription: Subscription) => api<void>('/api/notify/webpush', { method: 'PUT', body: subscription }),
  unsubscribe: () => api<void>('/api/notify/webpush', { method: 'DELETE' }),
  devices: () => api<PushDevices>('/api/notify/devices'),
  remove: (id: number | string) => api<void>(`/api/notify/webpush/${encodeURIComponent(String(id))}`, { method: 'DELETE' }),
  probe: () => api<void>('/api/notify/webpush/test', { method: 'POST' }),
}

/** The message a tapped notification sends an open window (`public/sw.js`): the address inside nexfolk is in `url`. */
export const OPEN_MESSAGE = 'nexfolk-open'

/** Only an address inside nexfolk: a path, never another site. */
export function insidePath(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//')) return null
  return url
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

let registering: Promise<ServiceWorkerRegistration> | null = null

export function worker(): Promise<ServiceWorkerRegistration> {
  // Never from the browser's HTTP cache: a new build is a new worker.
  if (!registering) registering = navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
  return registering
}

/** Whether this browser is signed up at the server (asked once per page, then kept). */
let subscribed: Promise<boolean> | null = null

/** For the tests: the next call registers and asks again. */
export function forgetWorker(): void {
  registering = null
  subscribed = null
}

export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob(padded)
  const out = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function asSubscription(subscription: PushSubscription): Subscription {
  const json = subscription.toJSON()
  return { endpoint: subscription.endpoint, keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' } }
}

export function browserSubscribed(): Promise<boolean> {
  if (!subscribed) subscribed = pushApi.state().then((state) => state.subscribed, () => false)
  return subscribed
}

export async function browserState(): Promise<BrowserState> {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  return (await browserSubscribed()) ? 'on' : 'off'
}

/** "Turn on notifications": asks the browser, then signs it up. `denied` when the browser (or the person) said no. */
export async function allowBrowser(): Promise<BrowserState> {
  if (!pushSupported()) return 'unsupported'
  const answer = await Notification.requestPermission()
  if (answer === 'denied') return 'denied'
  if (answer !== 'granted') return 'off'
  const registration = await worker()
  const { key } = await pushApi.state()
  let subscription = await registration.pushManager.getSubscription()
  if (subscription && subscription.options?.applicationServerKey) {
    // Made for another key (a server that lost its secret): a new one for this server's.
    const before = new Uint8Array(subscription.options.applicationServerKey)
    const now = keyBytes(key)
    if (before.length !== now.length || before.some((byte, i) => byte !== now[i])) {
      await subscription.unsubscribe()
      subscription = null
    }
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
  await pushApi.subscribe(asSubscription(subscription))
  subscribed = Promise.resolve(true)
  return 'on'
}

/** Notifications off for this browser: the server forgets it, the browser's subscription goes. */
export async function stopBrowser(): Promise<BrowserState> {
  await pushApi.unsubscribe()
  subscribed = Promise.resolve(false)
  if (pushSupported()) {
    const registration = await navigator.serviceWorker.getRegistration('/')
    const subscription = await registration?.pushManager.getSubscription()
    await subscription?.unsubscribe()
  }
  return pushSupported() ? 'off' : 'unsupported'
}

/** At the start of the signed-in app: a browser that allowed notifications before but whose sign-up ended with its
 * session (a new sign-in) is signed up again, without asking anything. */
export async function renewBrowser(): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted') return
  const registration = await worker()
  const subscription = await registration.pushManager.getSubscription()
  if (!subscription || (await browserSubscribed())) return
  await pushApi.subscribe(asSubscription(subscription))
  subscribed = Promise.resolve(true)
}

/** A tapped notification while a window of nexfolk is open: `go` gets the address inside nexfolk. Returns the
 * function that stops listening. */
export function listenForOpen(go: (path: string) => void): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => undefined
  const heard = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; url?: unknown } | null
    if (!data || data.type !== OPEN_MESSAGE) return
    const path = insidePath(data.url)
    if (path) go(path)
  }
  navigator.serviceWorker.addEventListener('message', heard)
  return () => navigator.serviceWorker.removeEventListener('message', heard)
}
