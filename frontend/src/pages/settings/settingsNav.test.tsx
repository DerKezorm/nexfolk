// @vitest-environment jsdom
/**
 * The settings in areas (plan "Einstellungen", the frame of the ui kit): the navigation with "Mein Konto" (nexfolk's
 * own areas between Appearance and Notifications), "Server" and "Über nexfolk" set apart, each area at its own address,
 * the addresses of before leading to their area ("Erinnerungen" is "Benachrichtigungen", E1), a member sent from a
 * server area to the profile, and every card in its area, in the plan's order. Titles and lines of the shared areas
 * are the kit's words; nexfolk's own keep theirs.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

// nexfolk's cards dock onto the frame as in `main.tsx` (Connections: nextime, nexmail).
import '../../folk/register'
import i18n from '../../i18n'
import { AuthProvider } from '../../state/auth'
import { areaText, NEXUI_TEXTS } from '../../vendor/nexui'
import { resolveArea } from './areas'

const KIT = NEXUI_TEXTS.en
const title = (slug: string) => areaText(KIT, slug, { app: 'nexfolk', things: 'contacts', thingsDative: 'contacts' })!.title

let role: 'member' | 'operator' = 'operator'
let canAdd = true
let nextimeState = 'none'
let root: Root
let box: HTMLDivElement

const ME = {
  id: 1, name: 'tester', display_name: 'Tester', email: 'tester@example.com', email_confirmed: true, sign_in: 'password', language: '',
  two_factor: false, two_factor_recovery_left: 0, version: '0.1.0', whats_new_seen: '0.1.0', theme: 'system',
}
const KEYS = { app: 'nexfolk', api: true, mcp: null, programs: false, api_path: '/api/v1', mcp_path: null, keys_wait: false, warn_days: 7, kinds: [{ id: 'api', prefix: 'nf_api_', creatable: true, editable: true, rights: ['read'], default_right: 'read', options: [], areas: null, areas_required: false, expiry_days: [30, 90, 365, null], default_days: 90, max: 20, count: 0 }], keys: [], address: 'https://folk.example.com' }
const SIGN_IN = { password_login: true, factor_required: false, passkeys_allowed: true, password_may_go_off: false, factor_may_go_on: false, second_factor_off: false, public_url: '', operator_has_password: true }

function answer(path: string): unknown {
  const url = path.split('?')[0]
  const answers: Record<string, unknown> = {
    '/api/setup': { needs_setup: false, signed_in: true, code_required: true, version: '0.1.0', min_password: 12 },
    '/api/auth/me': { ...ME, role, passkeys_can_add: canAdd },
    '/api/folk/reminders': { reminders: { day: true, week: false, round: false, anniversaries: false, hour: '08:00', mail: false, push: true }, feed: { on: false, age: false, url: '' }, mail: true, browsers: 0, share_mail: true },
    // The answer to switching the mail of a share off (teilen 0.1.3).
    '/api/folk/share-mail': { reminders: { day: true, week: false, round: false, anniversaries: false, hour: '08:00', mail: false, push: true }, feed: { on: false, age: false, url: '' }, mail: true, browsers: 0, share_mail: false },
    '/api/devices': { devices: [], https: true, address: 'https://folk.example.com/dav/', user: 'tester', minutes: 30 },
    '/api/notify/webpush': { key: 'B' + 'Q'.repeat(86), subscribed: false },
    '/api/notify/devices': { apps: [], browsers: [], this_browser: false },
    '/api/connections/keys': KEYS,
    '/api/connections/interfaces': { api: true, mcp: true },
    '/api/connections/mcp/admin': { programs: true, max_level: 'write', levels: ['read', 'write'], blocked_tools: [], tools: [] },
    '/api/connections/mcp/requests': [],
    '/api/connect/partners': ['nextime', 'nexmail', 'nexdiary'].map((partner) => ({
      partner, state: partner === 'nextime' ? nextimeState : 'none', address: '', address_from_operator: false, host: '', uses: [],
      grants: partner === 'nexmail' ? ['contacts.read', 'contacts.write'] : ['contacts.read'],
      uses_levels: {}, grants_levels: { 'contacts.read': 'read', 'contacts.write': 'write' }, account: null, since: null,
      ok_at: null, used_at: null, stale_since: null, problem: null, areas_used: null, areas_granted: null, legacy: null,
      areas_choice: [], version: null,
    })),
    '/api/connect/admin': { connections: true, partners: ['nextime', 'nexmail', 'nexdiary'], addresses: {} },
    '/api/connections/admin/keys': { keys: [] },
    '/api/server/sign-in': SIGN_IN,
    '/api/server/sign-in/readiness': { state: 'warn', open: 1, points: [] },
    '/api/server/mail': { host: '', port: 587, security: 'starttls', user: '', password_set: false, sender: '', sender_name: '', sender_name_default: 'nexfolk', last_ok_at: null, last_error: '', last_error_at: null, waiting: 0 },
    '/api/oidc/authentik/address': { public_url: '', seen: 'http://localhost:3000', forwarded_proto: '', forwarded_host: '', proxy_ignored: false, callback_path: '/api/oidc/authentik/callback', redirect_uri: '', registered_redirect_uri: '', stale: false },
    '/api/server/storage': { app: 'nexfolk', used: 1000, parts: [], complete: true, total: 1e12, disk_used: 1e11, free: 9e11, nearly_full: false, where: {}, network: [] },
    '/api/server/storage/backups': { schedule: { every: 'daily', time: '03:00', keep: 7 }, zone: 'UTC', last: null, count: 0, kept: 0, failure: null, running: false, restore_failure: null, restored: null, restore: 'restart', download_password: false, backups: [] },
    '/api/about': { version: '0.1.0', license: 'AGPL-3.0', repo_url: 'https://example.com/nexfolk', releases_url: 'https://example.com/nexfolk/releases', project_url: '' },
    '/api/about/updates': { update_check: true, checked: false, latest: null, newer: false, checked_at: null, release_url: null, hidden: false },
    '/api/logs/level': { mode: 'normal', until: null, fixed_by_env: false, variable: 'NEXFOLK_LOG_LEVEL', modes: ['quiet', 'normal', 'detailed', 'trace'], durations: [30, 60, 120, 480] },
  }
  return answers[url]
}

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  role = 'operator'
  canAdd = true
  nextimeState = 'none'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const found = answer(String(input)) ?? []
      return new Response(JSON.stringify(found), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
  await i18n.changeLanguage('en')
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.unstubAllGlobals()
})

async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await act(async () => await Promise.resolve())
}

function Where() {
  const location = useLocation()
  return <output data-testid="where">{location.pathname + location.search + location.hash}</output>
}

async function open(at: string): Promise<void> {
  const { FormerAboutAddress, SettingsPage } = await import('../SettingsPage')
  await act(async () =>
    root.render(
      <AuthProvider>
        <MemoryRouter initialEntries={[at]}>
          <Routes>
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/:tab" element={<SettingsPage />} />
            <Route path="/about" element={<FormerAboutAddress />} />
          </Routes>
          <Where />
        </MemoryRouter>
      </AuthProvider>,
    ),
  )
  await settle()
}

const where = () => box.querySelector('[data-testid="where"]')!.textContent
const $ = (testId: string) => box.querySelector<HTMLElement>(`[data-testid="${testId}"]`)
const current = () => [...box.querySelectorAll('[data-testid="settings-nav"] [aria-current="page"]')].map((entry) => entry.getAttribute('data-testid'))
const heading = () => box.querySelector('h1')!.textContent
const links = () => [...box.querySelectorAll<HTMLAnchorElement>('[data-testid="settings-nav"] a[data-testid^="settings-nav-"]')].map((link) => link.getAttribute('href'))

const ACCOUNT = ['profile', 'security', 'appearance', 'books', 'shares', 'devices', 'move', 'notifications', 'connections']
const SERVER = ['general', 'server-connections', 'sign-in', 'mail', 'storage', 'google', 'accounts', 'log']

describe('the addresses of the settings', () => {
  it('the addresses of before lead to their area, "reminders" to Notifications, an unknown one to the start', () => {
    expect(resolveArea('server', 'operator', '')).toEqual({ redirect: '/settings/general' })
    expect(resolveArea('account', 'member', '')).toEqual({ redirect: '/settings/profile' })
    expect(resolveArea('reminders', 'member', '')).toEqual({ redirect: '/settings/notifications' })
    expect(resolveArea('reminders', 'operator', '?from=mail')).toEqual({ redirect: '/settings/notifications?from=mail' })
    for (const kept of [...ACCOUNT, ...SERVER]) expect(resolveArea(kept, 'operator', '')).toEqual({ area: kept })
    for (const kept of ACCOUNT) expect(resolveArea(kept, 'member', '')).toEqual({ area: kept })
    expect(resolveArea(undefined, 'member', '')).toEqual({ area: 'profile' })
    expect(resolveArea('nothing-here', 'operator', '')).toEqual({ redirect: '/settings' })
  })

  it('a member asking for a server area or the old server address lands on the profile', () => {
    for (const slug of [...SERVER, 'server']) expect(resolveArea(slug, 'member', '')).toEqual({ redirect: '/settings' })
  })

  it('the answer of a provider after linking goes to Security, with its message', () => {
    expect(resolveArea(undefined, 'member', '?linked=sso')).toEqual({ redirect: '/settings/security?linked=sso' })
  })

  it('/settings/reminders of before opens Notifications, with the address replaced', async () => {
    await open('/settings/reminders')
    expect(where()).toBe('/settings/notifications')
    expect(heading()).toBe(title('notifications'))
    expect(current()).toEqual(['settings-nav-notifications'])
  })

  it('the old address /about leads to the area', async () => {
    await open('/about')
    expect(where()).toBe('/settings/about')
    expect(current()).toEqual(['settings-nav-about'])
  })
})

describe('the navigation of the settings', () => {
  it('the operator sees both groups in the plan\'s order, nexfolk\'s own areas with their own titles', async () => {
    await open('/settings/sign-in')
    expect(links()).toEqual([...ACCOUNT, ...SERVER, 'about'].map((slug) => `/settings/${slug}`))
    expect(current()).toEqual(['settings-nav-sign-in'])
    expect($('settings-nav-books')!.textContent).toBe(i18n.t('settings.areas.books.title'))
    expect($('settings-nav-google')!.textContent).toBe(i18n.t('settings.areas.google.title'))
    // The area of sharing in the words of the module teilen (0.1.3, decision 10).
    expect($('settings-nav-shares')!.textContent).toBe('Sharing')
    expect($('settings-nav-notifications')!.textContent).toBe(title('notifications'))
  })

  it('a member sees "Mein Konto" and "Über nexfolk" only', async () => {
    role = 'member'
    await open('/settings')
    expect(links()).toEqual([...ACCOUNT, 'about'].map((slug) => `/settings/${slug}`))
    expect(box.querySelector('[data-group="server"]')).toBeNull()
  })
})

describe('every card in its area', () => {
  const cards = () => [...box.querySelectorAll('section[data-card]')].map((card) => card.getAttribute('data-card'))

  it.each([
    ['profile', ['profile', 'sign-out']],
    ['appearance', ['appearance']],
    ['books', ['books', 'new-contacts', 'sources']],
    ['shares', ['shared-by-me', 'shared-with-me']],
    ['devices', ['carddav-devices', 'carddav-manual', 'carddav-hints']],
    ['move', ['save-vcard', 'load-vcard', 'move-sources']],
    ['notifications', ['notify-ways', 'birthdays', 'sharing']],
    ['connections', ['nextime', 'nexmail', 'nexdiary', 'nex-apps-later', 'api-keys', 'ai-tools']],
    ['general', ['languages']],
    // The operator's card "Immich" (module immich) after the other nex apps.
    ['server-connections', ['nex-apps', 'immich', 'interfaces']],
    ['security', ['security']],
    ['sign-in', ['sign-in-ready', 'sign-in', 'sign-in-providers', 'sign-in-authentik']],
    ['accounts', ['accounts', 'accounts-what-you-see', 'all-api-keys']],
    ['mail', ['mail']],
    ['storage', ['storage', 'backups']],
    ['google', ['google']],
    ['log', ['log']],
    ['about', ['about', 'about-updates', 'about-built-with']],
  ])('%s shows its cards and no others', async (slug, ids) => {
    await open(`/settings/${slug}`)
    expect(cards()).toEqual(ids)
    // 24 px between cards, as the kit's list of cards has it: a wrapper of the app around several cards keeps it.
    const list = box.querySelector('[data-part="settings-cards"]')!
    for (const card of box.querySelectorAll('section[data-card]')) {
      for (let around = card.parentElement; around && around !== list; around = around.parentElement) {
        if (around.querySelectorAll('section[data-card]').length > 1) expect([slug, around.className]).toEqual([slug, expect.stringMatching(/\b(space-y-6|gap-6)\b/)])
      }
    }
  })

  it('the card of the nex apps still to come carries the mark of the nex apps, not the plug (ui 1.3.0, B20)', async () => {
    await open('/settings/connections')
    const card = box.querySelector('[data-card="nex-apps-later"]')!
    expect(card.querySelector('[data-mark="nex"]')).not.toBeNull()
    expect(card.querySelector('.lucide-plug')).toBeNull()
  })

  it('a member sees the own version in About, not the card Aktualisierungen, and nexfolk never asks for the state (U15)', async () => {
    role = 'member'
    await open('/settings/about')
    expect(cards()).toEqual(['about', 'about-built-with'])
    const asked = (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => String(call[0]))
    expect(asked).toContain('/api/about')
    expect(asked).not.toContain('/api/about/updates')
  })

  it('the operator\'s card Aktualisierungen names GitHub and nexfolk\'s other call by itself (U11)', async () => {
    await open('/settings/about')
    const card = box.querySelector('[data-card="about-updates"]')!
    expect(card.textContent).toContain('api.github.com')
    expect(card.textContent).toContain(i18n.t('about.updates.otherCalls'))
    expect(card.textContent).not.toContain('only call')
  })

  it('Server › Verbindungen › Schnittstellen has the switch MCP-Zugang and the operator\'s settings of the AI tools below it', async () => {
    await open('/settings/server-connections')
    const card = box.querySelector('[data-card="interfaces"]')!
    expect(card.querySelector('[data-testid="mcp-operator"]')).not.toBeNull()
    expect(card.textContent).toContain('MCP')
  })

  it('the heading and line of a shared area are the kit\'s', async () => {
    await open('/settings/connections')
    expect(heading()).toBe(title('connections'))
    expect($('settings-area-connections')!.textContent).toContain(areaText(KIT, 'connections', { app: 'nexfolk', things: 'contacts', thingsDative: 'contacts' })!.text)
  })

  it('the line of Server › Allgemein names only nexfolk\'s cards there, in their order (ui 1.1.3, U-3)', async () => {
    await open('/settings/general')
    const line = $('settings-area-general')!.querySelector('h1 + p')!.textContent
    expect(line).toBe('Added languages.')
    expect(cards()).toEqual(['languages'])
  })

  it('E67: "Other nex apps" and "Interfaces" stand under Server › Connections, and the addresses of before lead there', async () => {
    expect(resolveArea('general', 'operator', '', '#nex-apps')).toEqual({ redirect: '/settings/server-connections#nex-apps' })
    expect(resolveArea('general', 'operator', '', '#interfaces')).toEqual({ redirect: '/settings/server-connections#interfaces' })
    expect(resolveArea('general', 'member', '', '#nex-apps')).toEqual({ redirect: '/settings' })
    expect(resolveArea('general', 'operator', '', '#languages')).toEqual({ area: 'general' })
    await open('/settings/general#nex-apps')
    expect(where()).toBe('/settings/server-connections#nex-apps')
    expect(heading()).toBe(areaText(KIT, 'server-connections', { app: 'nexfolk' })!.title)
    expect(heading()).toBe('Connections')
    expect(current()).toEqual(['settings-nav-server-connections'])
    expect(cards()).toEqual(['nex-apps', 'immich', 'interfaces'])
    expect($('settings-area-server-connections')!.textContent).toContain(areaText(KIT, 'server-connections', { app: 'nexfolk' })!.text)
    // Every switch of both cards is there: the other nex apps, the local network, the API and MCP.
    const area = $('settings-area-server-connections')!
    for (const name of ['Connections with other nex apps', 'Connections into the local network', 'Programming interface (API) for members', 'MCP access']) {
      expect(area.textContent).toContain(name)
    }
    expect(area.querySelectorAll('input[type="checkbox"]').length).toBeGreaterThanOrEqual(4)
    expect(area.querySelector('[data-testid="mcp-operator"]')).not.toBeNull()
  })

  it('an own area keeps nexfolk\'s heading and line', async () => {
    await open('/settings/devices')
    expect(heading()).toBe(i18n.t('settings.areas.devices.title'))
    expect($('settings-area-devices')!.textContent).toContain(i18n.t('settings.areas.devices.text'))
  })
})

describe('Notifications', () => {
  it('the mail is a way in "Auf welchem Weg", and "per Mail" for the birthdays stands in their card', async () => {
    await open('/settings/notifications')
    const ways = box.querySelector('[data-card="notify-ways"]')!
    expect(ways.querySelector('[data-testid="notify-mail"]')!.textContent).toContain('tester@example.com')
    const birthdays = box.querySelector<HTMLElement>('[data-card="birthdays"]')!
    const mail = birthdays.querySelector<HTMLInputElement>('input[type="checkbox"][data-testid="reminder-mail"]')!
    expect(mail.checked).toBe(false)
    expect(birthdays.textContent).toContain('birthday calendar')
    await act(async () => mail.click())
    await settle()
    const sent = vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url) === '/api/folk/reminders' && init?.method === 'PUT')
    expect(sent).toHaveLength(1)
    expect(JSON.parse(String(sent[0][1]!.body)).mail).toBe(true)
  })

  it('the mail of a share: on from the server, switched off through its own route, in the words of the module', async () => {
    await open('/settings/notifications')
    const card = box.querySelector<HTMLElement>('[data-card="sharing"]')!
    expect(card.textContent).toContain('Sharing')
    expect(card.textContent).toContain('When somebody shares something with you')
    const row = card.querySelector<HTMLInputElement>('input[type="checkbox"][data-testid="share-mail"]')!
    expect(row.checked).toBe(true)
    await act(async () => row.click())
    await settle()
    const sent = vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url) === '/api/folk/share-mail' && init?.method === 'PUT')
    expect(sent).toHaveLength(1)
    expect(JSON.parse(String(sent[0][1]!.body))).toEqual({ on: false })
    expect(box.querySelector<HTMLInputElement>('[data-testid="share-mail"]')!.checked).toBe(false)
  })

  it('the browser is a way too: this browser, the browsers with notifications, "In the browser" for the birthdays', async () => {
    await open('/settings/notifications')
    const ways = box.querySelector('[data-card="notify-ways"]')!
    // A browser without Web Push (jsdom): the button stays shut and the box says why.
    expect(ways.querySelector<HTMLButtonElement>('[data-testid="notify-browser-on"]')!.disabled).toBe(true)
    expect(ways.querySelector('[data-testid="notify-browser"]')!.textContent).toContain('only for web apps on the Home Screen')
    expect(ways.querySelector('[data-testid="notify-browsers"]')!.textContent).toContain('No browser yet.')
    const birthdays = box.querySelector<HTMLElement>('[data-card="birthdays"]')!
    expect(birthdays.textContent).not.toContain('later round')
    expect(birthdays.textContent).toContain('Not on in any browser yet.')
    const push = birthdays.querySelector<HTMLInputElement>('input[type="checkbox"][data-testid="reminder-push"]')!
    expect(push.checked).toBe(true)
    await act(async () => push.click())
    await settle()
    const sent = vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url) === '/api/folk/reminders' && init?.method === 'PUT')
    expect(sent).toHaveLength(1)
    expect(JSON.parse(String(sent[0][1]!.body))).toMatchObject({ mail: false, push: false })
  })
})

describe('the references to other apps and places (E39)', () => {
  it('Connections names the places of nextime and nexmail as they are now', async () => {
    await open('/settings/connections')
    // Not connected yet: the older way stands open in the module's card nexmail (V23).
    const card = box.querySelector('[data-card="nexmail"]')!
    await act(async () => card.querySelector<HTMLElement>('summary, [aria-expanded]')!.click())
    const nexmail = card.querySelector('[data-testid="nexmail-carddav"]')!.textContent
    expect(nexmail).toContain('Contacts › Connect address book › Other CardDAV address')
    expect(nexmail).toContain('My account › On iPhone and more')
  })

  it('nextime connected: its card holds the birthday calendar openly, and no second card is called nextime (V23)', async () => {
    nextimeState = 'connected'
    await open('/settings/connections')
    const card = box.querySelector('[data-card="nextime"]')!
    await act(async () => card.querySelector<HTMLElement>('summary, [aria-expanded]')!.click())
    expect(card.querySelector('[data-testid="nextime-feed"]')).not.toBeNull()
    expect(card.querySelector('[data-testid="connection-manual"]')).toBeNull()
    const titled = [...box.querySelectorAll('section[data-card], [data-card]')].filter((found) => /^nextime/.test(found.getAttribute('data-card') ?? ''))
    expect(titled.map((found) => found.getAttribute('data-card'))).toEqual(['nextime'])
  })

  it('Notifications points to the card nextime under Connections', async () => {
    await open('/settings/notifications')
    expect(box.querySelector('[data-card="birthdays"]')!.textContent).toContain('My account › Connections › nextime')
    expect(box.textContent).not.toContain('(Connections, nextime)')
  })
})

describe('every place in the settings is written as the plan writes it (E46)', () => {
  it('group › area › card, never with commas, arrows or "Karte …"', async () => {
    type Files = { readFileSync: (file: string, encoding: string) => string; readdirSync: (folder: string, options: { recursive: true }) => string[] }
    const fsName = 'node:fs'
    const files = (await import(/* @vite-ignore */ fsName)) as Files
    const sources = files
      .readdirSync('src', { recursive: true })
      .map((name) => name.replaceAll('\\', '/'))
      .filter((name) => /\.(tsx?|json)$/.test(name) && !name.includes('.test.') && !name.startsWith('vendor/'))
      .map((name) => [name, files.readFileSync(`src/${name}`, 'utf-8')] as const)
    const AREAS = 'Profil|Sicherheit|Darstellung|Benachrichtigungen|Verbindungen|Allgemein|Anmeldung|Mail|Speicher und Sicherung|Konten|Log|Adressbücher und Konten|Teilen|Auf iPhone und Co|Mitnehmen und umziehen|Google einrichten'
    const wrong = [
      new RegExp(`(Einstellungen|Mein Konto|Server), (${AREAS})\\b`),
      new RegExp(`(Mein Konto|Server|Einstellungen) → `),
      /›[^„"\n]{0,40}, Karte „/,
      new RegExp(`unter „(${AREAS})“`),
    ]
    const found = sources.flatMap(([name, text]) => text.split('\n').filter((line) => wrong.some((rule) => rule.test(line))).map((line) => `${name}: ${line.trim().slice(0, 120)}`))
    expect(found).toEqual([])
  })
})

describe('"Beschreibung der Schnittstelle" as nexnotes has it (E39)', () => {
  it.each([
    ['connections', 'api-keys'],
    ['server-connections', 'interfaces'],
  ])('%s: the card %s links the description of the interface, small, secondary, BookOpen', async (slug, card) => {
    await open(`/settings/${slug}`)
    const link = [...box.querySelectorAll<HTMLElement>(`[data-card="${card}"] [data-icon="BookOpen"]`)].find((entry) => entry.textContent?.includes('Beschreibung der Schnittstelle') || entry.textContent?.includes('Interface description') || entry.getAttribute('href') === '/api/v1/docs')
    expect(link).toBeDefined()
    expect([link!.getAttribute('href'), link!.dataset.kind, link!.dataset.size]).toEqual(['/api/v1/docs', 'secondary', 'sm'])
  })
})

describe('the box Passkeys under Security (E49)', () => {
  beforeEach(() => {
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {})
    if (!navigator.credentials) Object.defineProperty(navigator, 'credentials', { value: {}, configurable: true })
  })

  it('offers "Passkey hinzufügen" where the server can add one', async () => {
    await open('/settings/security')
    expect($('passkey-add')).not.toBeNull()
    expect($('passkey-needs-address')).toBeNull()
  })

  it('without a public https address tells the operator where to enter it, with no button', async () => {
    canAdd = false
    await open('/settings/security')
    expect($('passkey-add')).toBeNull()
    expect($('passkey-needs-address-place')!.getAttribute('href')).toBe('/settings/sign-in')
  })

  it('without a public https address tells a member the operator has to enter it', async () => {
    canAdd = false
    role = 'member'
    await open('/settings/security')
    expect($('passkey-add')).toBeNull()
    expect($('passkey-needs-address')).not.toBeNull()
    expect($('passkey-needs-address-place')).toBeNull()
  })
})

describe('the dialog "Passwort ändern" (konten 1.1.2)', () => {
  it('names the fields "Aktuelles Passwort", "Neues Passwort" and "Passwort wiederholen"', async () => {
    await i18n.changeLanguage('de')
    await open('/settings/security')
    await act(async () => $('password-change')!.click())
    await settle()
    const labels = [...document.querySelectorAll('[role="dialog"] label')].map((label) => label.textContent?.trim())
    expect(labels).toEqual(['Aktuelles Passwort', 'Neues Passwort', 'Passwort wiederholen'])
  })
})
