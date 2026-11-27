/**
 * Notifications in the browser on the page (after nexnotes' `notify.test.tsx`): turning this browser on asks the
 * browser and signs it up with the server's key, a refusing browser is told why, a test notification, removing
 * another browser or this one, signing up again after a new sign-in, and where a tapped notification opens. The
 * server's part (key pair, encryption, the birthdays of the day) is in `backend/tests/test_push.py`.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import i18n from '../i18n'
import { NotifyWays } from '../vendor/nexui'
import { useBrowserWays } from './mitteilungen'
import { browserState, forgetWorker, insidePath, keyBytes, listenForOpen, OPEN_MESSAGE, renewBrowser } from './push'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Call = { method: string; path: string; body: Record<string, unknown> | undefined }
let calls: Call[] = []
let subscribed = false
/** A made-up public key of the server, as the page gets it (base64url of 65 bytes). */
const SERVER_KEY = 'B' + 'Q'.repeat(86)
const OTHER = { id: 7, browser: 'Firefox', system: 'Android', this: false, since: '2026-11-20T08:00:00+00:00', last_ok_at: null }

function reply(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function answer({ method, path }: Call): Response {
  if (path === '/api/notify/webpush' && method === 'GET') return reply(200, { key: SERVER_KEY, subscribed })
  if (path === '/api/notify/webpush' && method === 'PUT') {
    subscribed = true
    return reply(204, null)
  }
  if (path === '/api/notify/webpush' && method === 'DELETE') {
    subscribed = false
    return reply(204, null)
  }
  if (path === '/api/notify/devices') {
    const mine = subscribed ? [{ id: 9, browser: 'Chrome', system: 'Windows', this: true, since: '2026-11-27T08:00:00+00:00', last_ok_at: null }] : []
    return reply(200, { apps: [], browsers: [OTHER, ...mine], this_browser: subscribed })
  }
  if (path === '/api/notify/webpush/test' || path === '/api/notify/webpush/7') return reply(204, null)
  return reply(404, { detail: { code: 'not_found', message: 'Not found.' } })
}

const permission = { value: 'default' as NotificationPermission, next: 'granted' as NotificationPermission }
const subscription = {
  endpoint: 'https://push.example.com/send/1',
  options: { applicationServerKey: null as ArrayBuffer | null },
  toJSON: () => ({ keys: { p256dh: 'P256', auth: 'AUTH' } }),
  unsubscribe: vi.fn(async () => true),
}
let existing: typeof subscription | null = null
const pushManager = { getSubscription: vi.fn(async () => existing), subscribe: vi.fn(async () => subscription) }
let heard: ((event: MessageEvent) => void) | null = null

function fakeBrowser(): void {
  const registration = { pushManager }
  vi.stubGlobal('PushManager', function PushManager() {})
  // A getter, not a copied value: the tests change the permission after this (Object.assign would freeze it).
  const notification = Object.defineProperty(function Notification() {}, 'permission', { get: () => permission.value })
  vi.stubGlobal(
    'Notification',
    Object.assign(notification, {
      requestPermission: vi.fn(async () => {
        permission.value = permission.next
        return permission.next
      }),
    }),
  )
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: vi.fn(async () => registration),
      getRegistration: vi.fn(async () => registration),
      addEventListener: vi.fn((_type: string, listener: (event: MessageEvent) => void) => {
        heard = listener
      }),
      removeEventListener: vi.fn(() => {
        heard = null
      }),
    },
  })
}

let root: Root
let box: HTMLDivElement

function Harness() {
  const ways = useBrowserWays()
  return (
    <NotifyWays browser={ways?.browser} browsers={ways?.browsers}>
      {ways?.notices}
    </NotifyWays>
  )
}

async function settle(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) await act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))
}

async function show(): Promise<void> {
  act(() => root.render(<Harness />))
  await settle()
}

const button = (testId: string) => box.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)

async function click(element: Element | null): Promise<void> {
  expect(element).not.toBeNull()
  await act(async () => (element as HTMLElement).click())
  await settle()
}

beforeEach(async () => {
  await i18n.changeLanguage('de')
  calls = []
  subscribed = false
  existing = null
  permission.value = 'default'
  permission.next = 'granted'
  pushManager.subscribe.mockClear()
  subscription.unsubscribe.mockClear()
  forgetWorker()
  fakeBrowser()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://localhost')
      const call = { method: init?.method ?? 'GET', path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined }
      calls.push(call)
      return answer(call)
    }),
  )
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.unstubAllGlobals()
})

describe('this browser', () => {
  it('asks the browser, signs it up with the server key and sends a test notification', async () => {
    await show()
    expect(box.textContent).toContain('Firefox auf Android')
    await click(button('notify-browser-on'))
    expect(pushManager.subscribe).toHaveBeenCalledTimes(1)
    const asked = pushManager.subscribe.mock.calls[0] as unknown as [{ applicationServerKey: Uint8Array; userVisibleOnly: boolean }]
    expect(asked[0].userVisibleOnly).toBe(true)
    expect(Array.from(asked[0].applicationServerKey)).toEqual(Array.from(keyBytes(SERVER_KEY)))
    const put = calls.find((call) => call.method === 'PUT' && call.path === '/api/notify/webpush')
    expect(put?.body).toEqual({ endpoint: 'https://push.example.com/send/1', keys: { p256dh: 'P256', auth: 'AUTH' } })
    expect(button('notify-browser-off')).not.toBeNull()
    expect(box.textContent).toContain('Chrome auf Windows')

    await click(button('notify-probe'))
    expect(calls.some((call) => call.method === 'POST' && call.path === '/api/notify/webpush/test')).toBe(true)
    expect(box.querySelector('[data-testid="notify-done"]')?.textContent).toBe('Probemeldung geschickt. Sie erscheint gleich in diesem Browser.')
  })

  it('says why when the browser refuses, and offers nothing to click', async () => {
    permission.value = 'denied'
    await show()
    expect(button('notify-browser-on')?.disabled).toBe(true)
    expect(box.textContent).toContain('Dein Browser blockiert Mitteilungen von nexfolk.')
    expect(await browserState()).toBe('denied')
  })

  it('removes another browser by its id, and this one by turning it off', async () => {
    permission.value = 'granted'
    subscribed = true
    existing = subscription
    await show()
    await click(button('notify-remove-7'))
    expect(calls.some((call) => call.method === 'DELETE' && call.path === '/api/notify/webpush/7')).toBe(true)
    await click(button('notify-remove-9'))
    expect(calls.some((call) => call.method === 'DELETE' && call.path === '/api/notify/webpush')).toBe(true)
    expect(subscription.unsubscribe).toHaveBeenCalled()
    expect(button('notify-browser-on')).not.toBeNull()
  })
})

describe('after a new sign-in', () => {
  it('signs the browser up again without asking, only when its permission stands and the server forgot it', async () => {
    permission.value = 'granted'
    existing = subscription
    await renewBrowser()
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1)

    forgetWorker()
    calls = []
    await renewBrowser()
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(0)

    forgetWorker()
    calls = []
    subscribed = false
    permission.value = 'default'
    await renewBrowser()
    expect(calls).toEqual([])
  })
})

describe('a tapped notification', () => {
  it('opens only an address inside nexfolk', () => {
    expect(insidePath('/geburtstage')).toBe('/geburtstage')
    expect(insidePath('//evil.example.com/x')).toBeNull()
    expect(insidePath('https://evil.example.com/')).toBeNull()
    expect(insidePath(42)).toBeNull()

    const went: string[] = []
    const stop = listenForOpen((path) => went.push(path))
    heard?.({ data: { type: OPEN_MESSAGE, url: '/geburtstage' } } as MessageEvent)
    heard?.({ data: { type: OPEN_MESSAGE, url: '//evil.example.com/' } } as MessageEvent)
    heard?.({ data: { type: 'something-else', url: '/papierkorb' } } as MessageEvent)
    expect(went).toEqual(['/geburtstage'])
    stop()
    expect(heard).toBeNull()
  })
})
