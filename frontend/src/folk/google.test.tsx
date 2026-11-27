/**
 * Google as a source: the address after Google says which Google account to open (or why nothing was connected) and
 * leaves the address again; the operator's card never has the client secret, keeps it with an empty field and asks
 * before other values make every account connect again; without a project the window says whom to ask.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import i18n from '../i18n'
import { GoogleAnmelden, GoogleArea, googleRueckkehr, ohneGoogle } from './google'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const wer = vi.hoisted(() => ({ role: 'member' }))
vi.mock('../state/auth', () => ({ useAuth: () => ({ me: { role: wer.role } }) }))

const PROJECT = {
  client_id: '1234-abc.apps.googleusercontent.com',
  secret_set: true,
  redirect_uri: 'https://folk.example.com/api/google/callback',
  ready: true,
  members: 2,
  redirect_changed: false,
}

let box: HTMLDivElement
let root: Root
const asked: { url: string; method: string; body: unknown }[] = []

function serve(answers: (url: string, method: string, body: unknown) => Response) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const body = init.body ? JSON.parse(String(init.body)) : null
      asked.push({ url, method: init.method ?? 'GET', body })
      return answers(url, init.method ?? 'GET', body)
    }),
  )
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
const click = (testId: string) => act(() => box.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!.click())

beforeEach(() => {
  asked.length = 0
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.unstubAllGlobals()
})

describe('the address after Google', () => {
  it('names the Google account to open, or why nothing was connected', () => {
    expect(googleRueckkehr('?google=7')).toEqual({ login: 7 })
    expect(googleRueckkehr('?tab=x&google=denied')).toEqual({ problem: 'denied' })
    expect(googleRueckkehr('?google=expired')).toEqual({ problem: 'expired' })
    expect(googleRueckkehr('?google=failed')).toEqual({ problem: 'failed' })
    for (const other of ['', '?tab=x', '?google=0', '?google=1e3', '?google=../x', '?google=-4', '?google=']) expect(googleRueckkehr(other), other).toBeNull()
  })

  it('is taken out of the address, the rest stays', () => {
    expect(ohneGoogle({ pathname: '/settings/move', search: '?google=7', hash: '' })).toBe('/settings/move')
    expect(ohneGoogle({ pathname: '/', search: '?tab=x&google=denied', hash: '#top' })).toBe('/?tab=x#top')
  })
})

describe('the operator card "Google Contacts"', () => {
  it('never has the secret, keeps it with an empty field and shows the address for Google', async () => {
    serve((_url, method, body) => json(method === 'PUT' ? { ...PROJECT, client_id: (body as { client_id: string }).client_id } : PROJECT))
    act(() => root.render(<GoogleArea />))
    await settle()
    const secret = box.querySelector<HTMLInputElement>('[data-testid="google-secret"]')!
    expect(secret.value).toBe('')
    expect(secret.placeholder).toBe(i18n.t('folk.google.server.secretSet'))
    expect(box.querySelector<HTMLInputElement>('[data-testid="google-redirect"] input')!.value).toBe(PROJECT.redirect_uri)
    expect(box.textContent).toContain(i18n.t('folk.google.server.members', { count: 2 }))
    click('google-save')
    await settle()
    expect(asked.at(-1)).toEqual({ url: '/api/server/google', method: 'PUT', body: { client_id: PROJECT.client_id, client_secret: '', confirm: false } })
  })

  it('asks before other values make every account connect Google again', async () => {
    serve((_url, method, body) => {
      if (method === 'PUT' && !(body as { confirm: boolean }).confirm) return json({ detail: { code: 'google_change_needs_confirm', message: 'x', count: 3 } }, 409)
      return json(PROJECT)
    })
    act(() => root.render(<GoogleArea />))
    await settle()
    click('google-save')
    await settle()
    expect(box.textContent).toContain(i18n.t('errors.google_change_needs_confirm', { count: 3 }))
    click('google-confirm')
    await settle()
    expect(asked.at(-1)!.body).toMatchObject({ confirm: true })
    expect(box.querySelector('[data-testid="google-confirm"]')).toBeNull()
  })
})

describe('"Aus Google" without a project', () => {
  const render = () => act(() => root.render(<MemoryRouter><GoogleAnmelden waehlen={() => undefined} laeuft={false} vcard={() => undefined} /></MemoryRouter>))

  it('tells a member to ask the operator', async () => {
    wer.role = 'member'
    serve(() => json({ ready: false, logins: [] }))
    render()
    await settle()
    expect(box.textContent).toContain(i18n.t('folk.google.connect.notReadyMember'))
    expect(box.querySelector('[data-testid="google-set-up"]')).toBeNull()
    expect(box.querySelector('[data-testid="google-sign-in"]')).toBeNull()
  })

  it('shows the operator where to enter it', async () => {
    wer.role = 'operator'
    serve(() => json({ ready: false, logins: [] }))
    render()
    await settle()
    expect(box.textContent).toContain(i18n.t('folk.google.connect.notReadyOperator'))
    expect(box.querySelector('[data-testid="google-set-up"]')).not.toBeNull()
  })

  it('with a project: the connected Google accounts, and signing in', async () => {
    wer.role = 'member'
    serve(() => json({ ready: true, logins: [{ id: 4, email: 'sam@example.com', connected_at: '2026-11-27T09:00:00Z' }] }))
    render()
    await settle()
    expect(box.querySelector('[data-testid="google-logins"]')!.textContent).toContain('sam@example.com')
    expect(box.querySelector('[data-testid="google-sign-in"]')!.textContent).toBe(i18n.t('folk.google.connect.another'))
  })

  it('asks what becomes of the books read along before disconnecting, and says it to the server', async () => {
    wer.role = 'member'
    const login = { id: 4, email: 'sam@example.com', connected_at: '2026-11-27T09:00:00Z', read_along: [{ id: 'b9', name: 'Firma' }] }
    serve((_url, method) => (method === 'DELETE' ? new Response(null, { status: 204 }) : json({ ready: true, logins: [login] })))
    render()
    await settle()
    const disconnect = [...box.querySelectorAll('button')].find((b) => b.textContent === i18n.t('folk.google.connect.disconnect'))!
    await act(async () => disconnect.click())
    expect(box.textContent).toContain(i18n.t('folk.google.disconnectBooks.quoted', { name: 'Firma' }))
    expect(box.querySelector('[data-testid="google-disconnect"]')).toBeNull()
    await act(async () => box.querySelector<HTMLButtonElement>('[data-testid="google-disconnect-keep"]')!.click())
    await settle()
    const gone = asked.find((a) => a.method === 'DELETE')!
    expect(gone.url).toBe('/api/google/logins/4?books=keep')
  })
})
