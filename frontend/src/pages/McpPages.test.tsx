// @vitest-environment jsdom
/**
 * nexfolk's pages of the AI tools: "Programm verbinden" (`/oauth/authorize`) shows the program, nexfolk's address
 * books under nexfolk's word and agrees through `/api/oauth/authorize`; the page of one request
 * (`/mcp/requests/<id>`) shows the tool in nexfolk's words and decides through the module's route.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import i18n from '../i18n'
import { formatMoment } from '../vendor/nexui'
import { ConnectConsentPage, McpConsentPage, McpRequestPage } from './McpPages'

let root: Root
let box: HTMLDivElement
let asked: { path: string; method: string }[]

const CONSENT = {
  app: 'nexfolk',
  client: { id: 'c1', name: 'Probe program' },
  redirect_uri: 'http://127.0.0.1:33418/callback',
  redirect_host: '127.0.0.1:33418',
  levels: ['read', 'write'],
  level: 'read',
  areas: [{ id: 'b1', name: 'Family' }],
  extras: [],
  ai_allowed: true,
}
const REQUEST = {
  id: 7, key_id: 3, key_name: 'Notebook', tool: 'trash_contact', arguments: { contact_id: 'x' }, digest: 'd', status: 'waiting',
  created_at: '2026-11-26T09:00:00Z', expires_at: '2026-11-27T09:00:00Z', decided_at: null, decided_by: '', result: null,
  summary: 'Move the contact x into the trash', dangerous: false,
}

const CONNECT = {
  app: 'nexfolk',
  partner: 'nextime',
  partner_host: 'time.example.com',
  account: 'kim',
  partner_may: [{ id: 'birthdays.read', level: 'read' }, { id: 'contacts.read', level: 'read' }],
  app_may: [],
  areas: [{ id: 'b1', name: 'Family' }, { id: 'b2', name: 'Work' }],
  replaces: false,
}

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  asked = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).split('?')[0]!
      asked.push({ path, method: init?.method ?? 'GET' })
      const body = path === '/api/oauth/authorize' ? CONSENT : path.startsWith('/api/connections/mcp/requests/') ? REQUEST : path === '/api/connect/consent' ? CONNECT : {}
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
  window.history.replaceState(null, '', '/oauth/authorize?client_id=c1&redirect_uri=http%3A%2F%2F127.0.0.1%3A33418%2Fcallback&response_type=code&code_challenge=abc&code_challenge_method=S256&state=s')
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

async function show(at: string): Promise<void> {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/oauth/authorize" element={<McpConsentPage />} />
          <Route path="/mcp/requests/:id" element={<McpRequestPage />} />
          <Route path="/connect/app" element={<ConnectConsentPage />} />
        </Routes>
      </MemoryRouter>,
    ),
  )
  for (let i = 0; i < 20; i++) await act(async () => await Promise.resolve())
}

describe('the pages of the AI tools', () => {
  it('the consent page names the program and offers nexfolk\'s address books', async () => {
    await show('/oauth/authorize')
    const page = box.querySelector('[data-testid="mcp-consent"]')!
    expect(page.textContent).toContain('Probe program')
    expect(page.querySelector('[data-testid="consent-areas"]')!.textContent).toContain(i18n.t('mcp.areas'))
    await act(async () => page.querySelector<HTMLElement>('[data-testid="consent-areas-some"]')!.click())
    expect(page.querySelector('[data-testid="consent-area-b1"]')).not.toBeNull()
    expect(page.querySelector('[data-testid="consent-areas"]')!.textContent).toContain('Family')
    // M-5 (mcp 1.1.2): the module's one wording with nexfolk's word, no own words for the choice.
    expect(page.querySelector('[data-testid="consent-areas-all"]')!.textContent!.toLowerCase()).toBe('all address books, including later ones')
    expect(page.querySelector('[data-testid="consent-areas-some"]')!.textContent!.toLowerCase()).toBe('only these address books')
    // MCP 20: decline on the left, allow on the right.
    expect(Array.from(page.querySelectorAll<HTMLElement>('[data-size]')).map((found) => found.dataset.testid).filter((id) => id?.startsWith('consent-'))).toEqual(['consent-refuse', 'consent-allow'])
    expect(asked).toContainEqual({ path: '/api/oauth/authorize', method: 'GET' })
  })

  it('the page of a request shows the tool in nexfolk\'s words', async () => {
    await show('/mcp/requests/7')
    const page = box.querySelector('[data-testid="request-page"]')!
    expect(page.textContent).toContain(i18n.t('mcp.tools.trash_contact'))
    // E65: the moments of the request in the one form of all nex apps ("26/11/2026, 10:00", never "11/26/2026").
    expect(page.textContent).toContain(formatMoment('2026-11-26T09:00:00Z', 'en'))
    // MCP 20: decline on the left, allow on the right.
    expect(Array.from(page.querySelectorAll<HTMLElement>('[data-size]')).map((found) => found.dataset.testid)).toEqual(['request-decline', 'request-approve'])
    expect(asked).toContainEqual({ path: '/api/connections/mcp/requests/7', method: 'GET' })
  })

  it('another nex app asks to reach nexfolk: what it may, and nexfolk\'s address books to give', async () => {
    window.history.replaceState(null, '', '/connect/app?client_id=https%3A%2F%2Ftime.example.com&redirect_uri=https%3A%2F%2Ftime.example.com%2Fconnect%2Freturn&state=s&code_challenge=abc&code_challenge_method=S256')
    await show('/connect/app')
    const page = box.querySelector('[data-testid="connect-consent"]')!
    expect(page.querySelector('[data-testid="consent-partner-may"]')).not.toBeNull()
    expect(page.textContent).toContain('nextime')
    // MCP 20 (verbinden 0.1.4): "Ablehnen" on the left, "Verbinden erlauben" on the right.
    expect(Array.from(page.querySelectorAll<HTMLElement>('[data-testid="consent-decline"], [data-testid="consent-allow"]')).map((found) => found.dataset.testid)).toEqual(['consent-decline', 'consent-allow'])
    expect(asked.some((call) => call.path === '/api/connect/consent' && call.method === 'GET')).toBe(true)
  })
})
