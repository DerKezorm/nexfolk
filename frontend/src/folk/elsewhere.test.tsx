/**
 * In den anderen Apps: one line per connected app with something about the contact (the next event, an open task,
 * how many mails, the documents), each opening the other app; no card while asking or when no app has anything, and
 * a new question for another contact. What is asked and kept is the server's part (`backend/tests/test_elsewhere.py`).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import i18n from '../i18n'
import { ElsewhereLines, lineOf, useElsewhere, type Elsewhere } from './elsewhere'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const TODAY = new Date(2026, 10, 24, 15, 30)

const nextime: Elsewhere = { app: 'nextime', purpose: 'events.about', count: 2, next: { title: 'Besuch über Weihnachten', at: '2026-12-25' }, last: null, open: 'https://nextime.example.com/day?day=2026-12-25' }
const nextasks: Elsewhere = { app: 'nextasks', purpose: 'tasks.about', count: 1, next: { title: 'Fotobuch bestellen', at: '2026-12-01' }, last: null, open: 'https://nextasks.example.com/lists/3?task=9' }
const nexmail: Elsewhere = { app: 'nexmail', purpose: 'mails.about', count: 4, next: null, last: { title: '', at: '2026-11-02T09:14:00+00:00' }, open: 'https://nexmail.example.com/?suche=ruth%40example.org' }
const nexpaper: Elsewhere = { app: 'nexpaper', purpose: 'documents.about', count: 3, next: null, last: { title: 'Rechnung', at: '2026-05-12' }, open: null }

let box: HTMLDivElement
let root: Root

beforeEach(async () => {
  await i18n.changeLanguage('de')
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.unstubAllGlobals()
})

describe('what a line says', () => {
  it('nextime: the next event, its day and how far off', () => {
    expect(lineOf(nextime, TODAY)).toEqual({ text: 'Besuch über Weihnachten', more: '25. Dez. · und 1 weiterer', right: 'in 31 Tagen' })
    expect(lineOf({ ...nextime, count: 1, next: { title: 'Kaffee', at: '2026-11-25T08:00:00' } }, TODAY)).toEqual({ text: 'Kaffee', more: '25. Nov.', right: 'morgen' })
  })

  it('nextasks: the open task and when it is due', () => {
    expect(lineOf(nextasks, TODAY)).toEqual({ text: 'Fotobuch bestellen', more: 'offene Aufgabe', right: 'fällig 1. Dez.' })
    expect(lineOf({ ...nextasks, count: 3, next: { title: 'Brief', at: '' } }, TODAY)).toEqual({ text: 'Brief', more: 'und 2 weitere', right: 'öffnen' })
  })

  it('nexmail: how many and when the last came, never what a mail says', () => {
    expect(lineOf(nexmail, TODAY)).toEqual({ text: '4 Mails', more: 'letzte am 2. Nov.', right: 'öffnen' })
  })

  it('nexpaper: how many documents and the last, with its year where it is another', () => {
    expect(lineOf({ ...nexpaper, last: { title: 'Rechnung', at: '2025-05-12' } }, TODAY)).toEqual({ text: '3 Dokumente', more: 'zuletzt Rechnung, 12. Mai 2025', right: 'öffnen' })
  })

  it('speaks English too', async () => {
    await i18n.changeLanguage('en')
    expect(lineOf(nexmail, TODAY)).toEqual({ text: '4 mails', more: 'last on 2 Nov', right: 'open' })
    expect(lineOf(nextime, TODAY).right).toBe('in 31 days')
  })
})

describe('the lines', () => {
  it('open the place in the other app, in a new tab; without an address nothing opens', () => {
    act(() => root.render(<ElsewhereLines apps={[nextime, nexmail, nexpaper]} />))
    const link = box.querySelector('[data-testid="elsewhere-nexmail"] a')
    expect(link?.getAttribute('href')).toBe(nexmail.open)
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(box.querySelector('[data-testid="elsewhere-nexmail"]')?.textContent).toContain('nexmail · letzte am')
    expect(box.querySelector('[data-testid="elsewhere-nexpaper"] a')).toBeNull()
    expect(box.querySelector('[data-testid="elsewhere-nextime"] img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
  })

  it('open only an address of the web', () => {
    act(() => root.render(<ElsewhereLines apps={[{ ...nexmail, open: 'javascript:alert(1)' }]} />))
    expect(box.querySelector('a')).toBeNull()
  })
})

function Probe({ id }: { id: string }) {
  const apps = useElsewhere(id)
  return <p>{apps === null ? 'asking' : apps.map((a) => a.app).join(',') || 'nothing'}</p>
}

describe('asking', () => {
  it('asks when a contact is opened, and anew for another one', async () => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (path: string) => {
      asked.push(path)
      const apps = path.includes('c%201') ? [nextime, nexmail] : []
      return new Response(JSON.stringify({ apps }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    })
    await act(async () => root.render(<Probe id="c 1" />))
    expect(box.textContent).toBe('nextime,nexmail')
    await act(async () => root.render(<Probe id="c2" />))
    expect(box.textContent).toBe('nothing')
    expect(asked).toEqual(['/api/contacts/c%201/elsewhere', '/api/contacts/c2/elsewhere'])
  })

  it('shows nothing of the contact before when the answer is late or fails', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ apps: [nexmail] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    await act(async () => root.render(<Probe id="c1" />))
    expect(box.textContent).toBe('nexmail')
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 500 }))
    await act(async () => root.render(<Probe id="c3" />))
    expect(box.textContent).toBe('asking')
  })
})
