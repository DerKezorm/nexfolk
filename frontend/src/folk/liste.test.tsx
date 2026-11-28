/**
 * The contact list of 0.2.0: the selection holds only what is shown (N5), the context menu (N1), dragging rows (N3),
 * the table with its columns (N4), its boxes only while selecting (N9), every number and address (N8), changing a value
 * in place (N7) and "Bearbeiten" for several (N6). A small server stands in for the API: what it
 * changes comes back on the next load, as on the real one.
 */
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'

import i18n from '../i18n'
import { problemText } from '../lib/errors'
import { folkApi, type ApiBook, type ApiContact, type ApiState, type ApiView } from './api'
import { ContactsPage } from './ContactsPage'
import { Host, schliessen } from './host'
import { mailtoVon } from './mehrere'
import { laden } from './store'

vi.mock('./api', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./api')>()
  return {
    ...echt,
    folkApi: { ...echt.folkApi, state: vi.fn(), label: vi.fn(), remove: vi.fn(), move: vi.fn(), bulk: vi.fn(), setView: vi.fn(), exportVcf: vi.fn(), merge: vi.fn(), update: vi.fn() },
  }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const api = vi.mocked(folkApi)

// ---- The server -------------------------------------------------------------------------------------------------------

const leer = { prefix: '', given: '', middle: '', family: '', suffix: '', nickname: '', org: '', department: '', title: '', phones: [], emails: [], addresses: [], urls: [], birthday: '', note: '' }
function kontaktApi(id: string, book: string, more: Partial<ApiContact['fields']> = {}, labels: string[] = []): ApiContact {
  return {
    id, book, fields: { ...leer, ...more }, has_photo: false, relations: [], anniversaries: [], account: null,
    personal: { favorite: false, labels, ideas: [] }, etag: 'e1', updated_at: '2026-11-20T10:00:00Z', updated_by: null, from_device: '',
  }
}
const buchApi = (id: string, name: string, more: Partial<ApiBook> = {}): ApiBook => ({ id, name, color: '#8a4f7d', owner: 1, right: 'own', origin: '', count: 0, shares: [], source: null, moved: null, ...more })

let server: { contacts: ApiContact[]; books: ApiBook[]; view: ApiView }

function serverStart(contacts: ApiContact[], view: ApiView = { mode: 'list', columns: ['org', 'phone', 'email', 'book'] }) {
  server = {
    contacts,
    books: [buchApi('b1', 'Familie'), buchApi('b2', 'Arbeit'), buchApi('b3', 'Verein'), buchApi('b9', 'Von Herbert', { owner: 2, right: 'read' })],
    view,
  }
  api.state.mockImplementation(async (): Promise<ApiState> => ({
    me: 1,
    people: [{ id: 1, name: 'ruth', display_name: 'Ruth Hollis', has_avatar: false, blocked: false }, { id: 2, name: 'herbert', display_name: 'Herbert Hollis', has_avatar: false, blocked: false }],
    books: server.books,
    default_book: 'b1',
    labels: [{ id: 'l1', name: 'PP Aachen', color: '#c94c4c' }, { id: 'l2', name: 'Weihnachtskarte', color: '#3f8f63' }],
    contacts: structuredClone(server.contacts),
    duplicates: [],
    view: server.view,
  }))
  api.label.mockImplementation(async (ids: string[], label: string, on: boolean) => {
    for (const c of server.contacts) {
      if (!ids.includes(c.id)) continue
      c.personal.labels = on ? [...new Set([...c.personal.labels, label])] : c.personal.labels.filter((l) => l !== label)
    }
  })
  api.remove.mockImplementation(async (ids: string[]) => {
    server.contacts = server.contacts.filter((c) => !ids.includes(c.id))
    return { deleted: ids.length }
  })
  api.move.mockImplementation(async (ids: string[], book: string) => {
    for (const c of server.contacts) if (ids.includes(c.id)) c.book = book
    return { moved: ids.length }
  })
  api.bulk.mockImplementation(async () => ({ changed: 0, skipped: 0 }))
  api.setView.mockImplementation(async (v: ApiView) => {
    server.view = v
  })
  // As the real one: a change on top of another one is refused (409), else the card takes the fields and a new etag.
  api.update.mockImplementation(async (id: string, body: unknown, etag?: string) => {
    const c = server.contacts.find((x) => x.id === id)!
    if (etag && etag !== c.etag) throw { code: 'contact_changed' }
    const b = body as { fields?: ApiContact['fields'] }
    if (b.fields) c.fields = structuredClone(b.fields)
    c.etag = c.etag + '+'
    return structuredClone(c)
  })
}

// ---- The page ---------------------------------------------------------------------------------------------------------

let box: HTMLDivElement
let root: Root
let gehe: (to: string) => void = () => undefined
let breit = false

function Wege() {
  const navigate = useNavigate()
  useEffect(() => {
    gehe = navigate
  }, [navigate])
  return null
}

async function zeigen(pfad: string) {
  await laden()
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[pfad]}>
        <Wege />
        <Routes>
          <Route path="/" element={<ContactsPage />} />
          <Route path="/buch/:id" element={<ContactsPage />} />
          <Route path="/etikett/:id" element={<ContactsPage />} />
        </Routes>
        <Host />
      </MemoryRouter>,
    ),
  )
}

const settle = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)) })
const knopf = (text: string, wo: ParentNode = document.body) => [...wo.querySelectorAll('button')].find((b) => b.textContent?.trim() === text || b.getAttribute('aria-label') === text)
const kaestchen = (label: string) => document.body.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
async function klick(element: Element | null | undefined) {
  expect(element).toBeTruthy()
  await act(async () => (element as HTMLElement).click())
  await settle()
}
const menuPunkte = () => [...document.body.querySelectorAll('[data-testid="contact-menu"] [role="menuitem"]')].map((e) => `${e.textContent}${(e as HTMLButtonElement).disabled ? ' (off)' : ''}`)
async function rechtsklick(id: string) {
  const zeile = document.body.querySelector(`[data-id="${id}"]`)!
  await act(async () => zeile.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
}
function tippen(feld: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, wert: string) {
  const proto = feld instanceof HTMLSelectElement ? HTMLSelectElement.prototype : feld instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(feld, wert)
  act(() => feld.dispatchEvent(new Event(feld instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })))
}

beforeEach(() => {
  breit = false
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: breit, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }))
  // What a contact page asks besides (the other apps): nothing to say here.
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ apps: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  for (const m of Object.values(api)) if (vi.isMockFunction(m)) m.mockReset()
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  // A dialog left open (the host keeps it beside the page) would take the next test's Escape.
  act(() => schliessen())
  act(() => root.unmount())
  box.remove()
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

const aachen = (n: number) => Array.from({ length: n }, (_, i) => kontaktApi(`a${i}`, 'b1', { given: `Person${i}`, family: 'Aachen' }, ['l1']))

// ---- N5: the selection holds only what is shown --------------------------------------------------------------------------

describe('the selection (N5)', () => {
  it('is empty after the label that filtered the list was taken off all 46: delete asks for nobody', async () => {
    serverStart([...aachen(46), kontaktApi('x1', 'b1', { given: 'Ohne' })])
    await zeigen('/etikett/l1')
    await klick(knopf('Select several'))
    await klick(kaestchen('Select all'))
    expect(document.body.textContent).toContain('46 selected')

    // "Etiketten …", the label off for all of them: the list is empty now.
    await klick(knopf('Labels …'))
    await klick(kaestchen('PP Aachen'))
    expect(api.label).toHaveBeenCalledWith(expect.any(Array), 'l1', false)
    await klick(knopf('Done'))
    expect(document.body.querySelectorAll('[data-testid="list-row"]')).toHaveLength(0)

    expect(document.body.textContent).not.toContain('46 selected')
    const loeschen = knopf('Delete …')
    expect(loeschen === undefined || loeschen.disabled).toBe(true)
    if (loeschen && !loeschen.disabled) await klick(loeschen)
    expect(document.body.textContent).not.toContain('Delete 46 contacts?')
  })

  it('shrinks when the filter changes, and what left does not come back ticked', async () => {
    serverStart([...aachen(3), kontaktApi('w1', 'b2', { given: 'Walter' }, ['l1'])])
    await zeigen('/etikett/l1')
    await klick(knopf('Select several'))
    await klick(kaestchen('Select all'))
    expect(document.body.textContent).toContain('4 selected')
    act(() => gehe('/buch/b2'))
    expect(document.body.textContent).toContain('1 selected')
    act(() => gehe('/etikett/l1'))
    expect(document.body.textContent).toContain('1 selected')
  })

  it('shrinks when a load brings another account\'s deletion, and the bar deletes only what is shown', async () => {
    serverStart(aachen(5))
    await zeigen('/etikett/l1')
    await klick(knopf('Select several'))
    await klick(kaestchen('Select all'))
    server.contacts = server.contacts.filter((c) => c.id !== 'a0' && c.id !== 'a1')
    await act(async () => laden())
    expect(document.body.textContent).toContain('3 selected')
    await klick(knopf('Delete …'))
    await klick(knopf('Delete'))
    expect(api.remove).toHaveBeenCalledWith(['a2', 'a3', 'a4'])
  })
})

// ---- N1: the context menu ------------------------------------------------------------------------------------------------

describe('the context menu (N1)', () => {
  const leute = () => [
    kontaktApi('c1', 'b1', { given: 'Ruth', family: 'Adler', emails: [{ kind: 'home', value: 'ruth@example.org' }] }),
    kontaktApi('c2', 'b1', { given: 'Paul', family: 'Brandt' }),
    kontaktApi('c3', 'b9', { given: 'Hanne', family: 'Christ', emails: [{ kind: 'work', value: 'hanne@example.org' }] }),
  ]

  it('offers one writable contact everything but merging', async () => {
    serverStart(leute(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    await rechtsklick('c1')
    expect(menuPunkte()).toEqual(['Open', 'Edit', 'Send an email', 'Copy to list …', 'Move to list …', 'Labels …', 'Export', 'Delete …'])
  })

  it('offers a contact one may only read no changes', async () => {
    serverStart(leute(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    await rechtsklick('c3')
    expect(menuPunkte()).toEqual(['Open', 'Edit (off)', 'Send an email', 'Copy to list …', 'Labels …', 'Export'])
    expect(document.body.querySelector('[data-testid="contact-menu"]')?.textContent).toContain('Read only: Herbert may change it.')
  })

  it('acts on the whole selection when the row is part of it: two can be merged, and delete takes both', async () => {
    serverStart(leute(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    await klick(knopf('Select several'))
    await klick(kaestchen('Ruth Adler'))
    await klick(kaestchen('Paul Brandt'))
    await rechtsklick('c2')
    expect(menuPunkte()).toEqual(['Send an email', 'Copy to list …', 'Move to list …', 'Labels …', 'Merge …', 'Export', 'Delete …'])
    await klick(knopf('Delete …', document.body.querySelector('[data-testid="contact-menu"]')!))
    expect(document.body.textContent).toContain('Delete 2 contacts?')
    await klick(knopf('Delete'))
    expect(api.remove).toHaveBeenCalledWith(['c1', 'c2'])
  })

  it('acts on that contact alone when the row is not part of the selection', async () => {
    serverStart(leute(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    await klick(knopf('Select several'))
    await klick(kaestchen('Ruth Adler'))
    await klick(kaestchen('Paul Brandt'))
    await rechtsklick('c3')
    expect(menuPunkte()[0]).toBe('Open')
  })

  it('names both contacts in the question before merging them', async () => {
    serverStart(leute(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    await klick(knopf('Select several'))
    await klick(kaestchen('Ruth Adler'))
    await klick(kaestchen('Paul Brandt'))
    await rechtsklick('c1')
    await klick(knopf('Merge …', document.body.querySelector('[data-testid="contact-menu"]')!))
    const frage = document.body.querySelector('[role="dialog"]')?.textContent ?? ''
    expect(frage).not.toContain('{{')
    expect(frage).toContain('Ruth Adler')
    expect(frage).toContain('Paul Brandt')
  })

  it('asks about one contact in the singular, with its book', async () => {
    serverStart(leute(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    await rechtsklick('c2')
    await klick(knopf('Delete …', document.body.querySelector('[data-testid="contact-menu"]')!))
    const frage = document.body.querySelector('[role="dialog"]')?.textContent ?? ''
    expect(frage).toContain('Delete Paul Brandt?')
    expect(frage).toContain('The contact disappears from “Familie”')
    expect(frage).not.toContain('They disappear')
  })

  it('writes one mail to everyone of them that has an address', async () => {
    serverStart(leute())
    await laden()
    expect(mailtoVon(['c1', 'c2', 'c3'])).toBe('mailto:ruth@example.org,hanne@example.org')
    expect(mailtoVon(['c2'])).toBe('')
  })
})

// ---- N3: dragging rows ----------------------------------------------------------------------------------------------------

describe('dragging rows (N3)', () => {
  it('takes the whole selection along from a ticked row, and the row alone from another', async () => {
    serverStart(aachen(3), { mode: 'table', columns: [] })
    breit = true
    await zeigen('/')
    await klick(knopf('Select several'))
    await klick(kaestchen('Person0 Aachen'))
    await klick(kaestchen('Person1 Aachen'))
    const ziehen = (id: string) => {
      const daten: Record<string, string> = {}
      const transfer = { setData: (art: string, wert: string) => (daten[art] = wert), effectAllowed: 'all', setDragImage: vi.fn() }
      const e = new Event('dragstart', { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'dataTransfer', { value: transfer })
      act(() => document.body.querySelector(`[data-id="${id}"]`)!.dispatchEvent(e))
      return { ids: JSON.parse(daten['application/x-nexfolk-contacts']) as string[], erlaubt: transfer.effectAllowed }
    }
    expect(ziehen('a1')).toEqual({ ids: ['a0', 'a1'], erlaubt: 'copyMove' })
    expect(ziehen('a2').ids).toEqual(['a2'])
  })
})

// ---- N4: the table --------------------------------------------------------------------------------------------------------

describe('the table (N4)', () => {
  const firmen = () => [
    kontaktApi('t1', 'b1', { given: 'Anna', family: 'Zeller', org: 'Bäckerei Moll', phones: [{ kind: 'mobile', value: '0171 1' }] }),
    kontaktApi('t2', 'b1', { given: 'Bernd', family: 'Yilmaz', org: 'Autohaus Kern' }),
    kontaktApi('t3', 'b2', { given: 'Carla', family: 'Xaver' }),
  ]
  const kopfZeile = () => [...document.body.querySelectorAll('thead th button[data-column]')].map((b) => b.textContent)
  const reihen = () => [...document.body.querySelectorAll('[data-testid="table-row"]')].map((r) => r.getAttribute('data-id'))

  it('switches from the list at once and saves the choice for the account', async () => {
    serverStart(firmen())
    breit = true
    await zeigen('/')
    expect(document.body.querySelector('[data-testid="contact-table"]')).toBeNull()
    await klick(knopf('As a table'))
    expect(document.body.querySelector('[data-testid="contact-table"]')).not.toBeNull()
    expect(api.setView).toHaveBeenCalledWith({ mode: 'table', columns: ['org', 'phone', 'email', 'book'] })
  })

  it('shows the name and the chosen columns, and ticks a column on through its menu', async () => {
    serverStart(firmen(), { mode: 'table', columns: ['org', 'phone'] })
    breit = true
    await zeigen('/')
    expect(kopfZeile()).toEqual(['Name', 'Company', 'Phone'])
    expect(document.body.querySelector('[data-id="t1"] [data-column="phone"]')?.textContent).toBe('0171 1mobile')
    await klick(document.body.querySelector('[data-testid="table-columns"]'))
    await klick(document.body.querySelector('[data-testid="table-columns-menu"] [data-column="email"]'))
    expect(api.setView).toHaveBeenCalledWith({ mode: 'table', columns: ['org', 'phone', 'email'] })
    expect(kopfZeile()).toEqual(['Name', 'Company', 'Phone', 'Email'])
  })

  it('sorts by a column on a click on its head, the other way round on a second, empty values last', async () => {
    serverStart(firmen(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    expect(reihen()).toEqual(['t3', 't2', 't1'])
    await klick(document.body.querySelector('thead button[data-column="org"]'))
    expect(reihen()).toEqual(['t2', 't1', 't3'])
    await klick(document.body.querySelector('thead button[data-column="org"]'))
    expect(reihen()).toEqual(['t1', 't2', 't3'])
  })

  it('opens a contact beside it on a click on its row, and closes it again', async () => {
    serverStart(firmen(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    expect(document.body.querySelector('[data-testid="table-detail"]')).toBeNull()
    await klick(document.body.querySelector('[data-id="t2"] [data-column="org"]'))
    expect(document.body.querySelector('[data-testid="table-detail"]')?.textContent).toContain('Bernd Yilmaz')
    await klick(document.body.querySelector('[data-testid="table-detail"] a[aria-label="Close"]'))
    expect(document.body.querySelector('[data-testid="table-detail"]')).toBeNull()
  })

  it('shows the boxes to tick only while selecting, as the list does (N9)', async () => {
    serverStart(firmen(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    const kaesten = () => document.body.querySelectorAll('[data-testid="contact-table"] input[type="checkbox"]').length
    expect(kaesten()).toBe(0)
    expect(document.body.querySelector('[data-testid="contact-table"] thead th')?.textContent).toBe('Name')
    await klick(knopf('Select several'))
    expect(kaesten()).toBe(4)
    expect(kaestchen('Select all')).not.toBeNull()
    expect(kaestchen('Anna Zeller')).not.toBeNull()
    await klick(knopf('Stop selecting'))
    expect(kaesten()).toBe(0)
  })

  it('ticks a row on a click while selecting, as the list does, and opens nothing beside it', async () => {
    serverStart(firmen(), { mode: 'table', columns: ['org'] })
    breit = true
    await zeigen('/')
    await klick(knopf('Select several'))
    const detail = () => document.body.querySelector('[data-testid="table-detail"]')
    // A click into a cell ticks the row, a second one takes the tick off.
    await klick(document.body.querySelector('[data-id="t2"] [data-column="org"]'))
    expect(kaestchen('Bernd Yilmaz').checked).toBe(true)
    expect(document.body.querySelector('[data-id="t2"]')?.getAttribute('aria-selected')).toBe('true')
    // The name, too: it does not open the contact while selecting.
    await klick(document.body.querySelector('[data-id="t1"] a'))
    expect(kaestchen('Anna Zeller').checked).toBe(true)
    expect(detail()).toBeNull()
    await klick(document.body.querySelector('[data-id="t2"] [data-column="org"]'))
    expect(kaestchen('Bernd Yilmaz').checked).toBe(false)
    expect(kaestchen('Anna Zeller').checked).toBe(true)
    expect(detail()).toBeNull()
    // The box itself still ticks once, not twice.
    await klick(kaestchen('Carla Xaver'))
    expect(kaestchen('Carla Xaver').checked).toBe(true)
    // After selecting, a click opens the contact again.
    await klick(knopf('Stop selecting'))
    await klick(document.body.querySelector('[data-id="t2"] [data-column="org"]'))
    expect(detail()?.textContent).toContain('Bernd Yilmaz')
  })

  it('lists every number and address of a contact one under the other, each with its kind (N8)', async () => {
    serverStart(
      [
        kontaktApi('v1', 'b1', {
          given: 'Vera', family: 'Viel',
          phones: [{ kind: 'mobile', value: '0171 1' }, { kind: 'work', value: '0241 2' }, { kind: 'home_fax', value: '0241 3' }],
          emails: [{ kind: 'home', value: 'vera@example.com' }, { kind: 'work', value: 'vera.work@example.com' }],
        }),
        kontaktApi('v2', 'b1', { given: 'Uwe', family: 'Viel', phones: [{ kind: 'mobile', value: '0175 9' }] }),
      ],
      { mode: 'table', columns: ['phone', 'email'] },
    )
    breit = true
    await zeigen('/')
    const zeilen = (id: string, s: string) => [...document.body.querySelectorAll(`[data-id="${id}"] [data-column="${s}"] [data-entry]`)].map((e) => [...e.children].filter((c) => c.tagName === 'SPAN').map((c) => c.textContent))
    expect(zeilen('v1', 'phone')).toEqual([['0171 1', 'mobile'], ['0241 2', 'work'], ['0241 3', 'home fax']])
    expect(zeilen('v1', 'email')).toEqual([['vera@example.com', 'home'], ['vera.work@example.com', 'work']])
    expect(zeilen('v2', 'email')).toEqual([])
    // Sorting still goes by the first number.
    await klick(document.body.querySelector('thead button[data-column="phone"]'))
    expect([...document.body.querySelectorAll('[data-testid="table-row"]')].map((r) => r.getAttribute('data-id'))).toEqual(['v1', 'v2'])
  })
})

// ---- N7: changing a value in place ------------------------------------------------------------------------------------------

describe('changing a value in the table (N7)', () => {
  const leute = () => [
    kontaktApi('p1', 'b1', {
      given: 'Petra', family: 'Pohl', org: 'Moll', note: 'Erste Zeile\nZweite Zeile',
      phones: [{ kind: 'mobile', value: '0171 1' }, { kind: 'work', value: '0241 2' }],
      emails: [{ kind: 'home', value: 'petra@example.com' }],
    }),
    kontaktApi('p2', 'b1', { given: 'Otto', family: 'Pohl' }),
    kontaktApi('p3', 'b9', { given: 'Lea', family: 'Pohl', org: 'Kern', phones: [{ kind: 'mobile', value: '0160 3' }] }),
  ]
  async function tabelle(columns = ['org', 'phone', 'email', 'note']) {
    serverStart(leute(), { mode: 'table', columns })
    breit = true
    await zeigen('/')
  }
  const stift = (id: string, s: string, entry?: number) =>
    document.body.querySelector<HTMLButtonElement>(`[data-id="${id}"] [data-column="${s}"] ${entry === undefined ? '' : `[data-entry="${entry}"] `}button[data-edit]`)
  const eingabe = () => document.body.querySelector<HTMLInputElement & HTMLTextAreaElement>('[data-testid="table-edit"] input, [data-testid="table-edit"] textarea')
  const sichern = () => klick(document.body.querySelector('[data-testid="table-edit"] button[type="submit"]'))
  const nummern = (id: string) => server.contacts.find((c) => c.id === id)!.fields.phones
  const zelle = (id: string, s: string) => [...document.body.querySelectorAll(`[data-id="${id}"] [data-column="${s}"] [data-entry]`)].map((e) => e.firstElementChild?.textContent)

  it('offers a pencil for each value only where the account may change the contact', async () => {
    await tabelle()
    expect(stift('p1', 'org')).not.toBeNull()
    expect(stift('p1', 'phone', 0)).not.toBeNull()
    expect(stift('p1', 'phone', 1)?.getAttribute('aria-label')).toBe('Edit number 0241 2')
    expect(stift('p1', 'email', 0)).not.toBeNull()
    expect(stift('p1', 'note')?.getAttribute('aria-label')).toBe('Edit note')
    expect(stift('p2', 'phone')?.getAttribute('aria-label')).toBe('Add a number')
    expect(document.body.querySelectorAll('[data-id="p3"] button[data-edit]')).toHaveLength(0)
  })

  it('changes one number: only it changes, sent with the etag read, and the table shows it', async () => {
    await tabelle()
    await klick(stift('p1', 'phone', 1))
    expect(eingabe()?.value).toBe('0241 2')
    expect(document.activeElement).toBe(eingabe())
    tippen(eingabe()!, '0241 999')
    await sichern()
    expect(api.update).toHaveBeenCalledTimes(1)
    const [id, body, etag] = api.update.mock.calls[0] as [string, { fields: ApiContact['fields'] }, string]
    expect([id, etag]).toEqual(['p1', 'e1'])
    expect(body.fields.phones).toEqual([{ kind: 'mobile', value: '0171 1' }, { kind: 'work', value: '0241 999' }])
    expect(body.fields.emails).toEqual([{ kind: 'home', value: 'petra@example.com' }])
    expect(body.fields.org).toBe('Moll')
    expect(eingabe()).toBeNull()
    expect(zelle('p1', 'phone')).toEqual(['0171 1', '0241 999'])
    // The pencil and the field neither opened the contact beside the table nor ticked anything.
    expect(document.body.querySelector('[data-testid="table-detail"]')).toBeNull()
    expect(document.body.textContent).not.toContain('selected')
  })

  it('drops the change on Esc and on a click elsewhere, without asking the server', async () => {
    await tabelle()
    await klick(stift('p1', 'org'))
    tippen(eingabe()!, 'Anders')
    await act(async () => eingabe()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(eingabe()).toBeNull()
    await klick(stift('p1', 'org'))
    tippen(eingabe()!, 'Anders')
    await act(async () => document.body.querySelector('thead')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(eingabe()).toBeNull()
    expect(api.update).not.toHaveBeenCalled()
    expect(document.body.querySelector('[data-id="p1"] [data-column="org"]')?.textContent).toBe('Moll')
  })

  it('says so and loads anew when somebody changed the contact meanwhile', async () => {
    await tabelle()
    await klick(stift('p1', 'org'))
    tippen(eingabe()!, 'Anders')
    const c = server.contacts.find((x) => x.id === 'p1')!
    c.etag = 'e7'
    c.fields.org = 'Moll & Söhne'
    await sichern()
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe('Petra Pohl was changed in the meantime. The new version is loaded; change it again if need be.')
    expect(eingabe()).toBeNull()
    expect(document.body.querySelector('[data-id="p1"] [data-column="org"]')?.textContent).toBe('Moll & Söhne')
  })

  it('keeps the field open with the reason when the server refuses', async () => {
    await tabelle()
    api.update.mockRejectedValueOnce({ code: 'internal_error' })
    await klick(stift('p1', 'org'))
    tippen(eingabe()!, 'Anders')
    await sichern()
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe(problemText({ code: 'internal_error' }))
    expect(eingabe()?.value).toBe('Anders')
    expect(eingabe()?.disabled).toBe(false)
  })

  it('removes a number that was cleared, and adds one to an empty cell as a mobile number', async () => {
    await tabelle()
    await klick(stift('p1', 'phone', 0))
    tippen(eingabe()!, '')
    await sichern()
    expect(nummern('p1')).toEqual([{ kind: 'work', value: '0241 2' }])
    expect(zelle('p1', 'phone')).toEqual(['0241 2'])

    await klick(stift('p2', 'phone'))
    expect(eingabe()?.value).toBe('')
    tippen(eingabe()!, '0170 5')
    await sichern()
    expect(nummern('p2')).toEqual([{ kind: 'mobile', value: '0170 5' }])
    expect(zelle('p2', 'phone')).toEqual(['0170 5'])

    await klick(stift('p2', 'email'))
    tippen(eingabe()!, 'otto@example.com')
    await sichern()
    expect(server.contacts.find((c) => c.id === 'p2')!.fields.emails).toEqual([{ kind: 'home', value: 'otto@example.com' }])
  })

  it('changes the whole note in a small box, saved with Enter', async () => {
    await tabelle()
    expect(document.body.querySelector('[data-id="p1"] [data-column="note"]')?.textContent).toBe('Erste Zeile')
    await klick(stift('p1', 'note'))
    expect(eingabe()?.tagName).toBe('TEXTAREA')
    // Four lines high, not the one line of a field (`nn-field` sets 40 px; found in the browser).
    expect(eingabe()?.getAttribute('rows')).toBe('4')
    expect(eingabe()?.classList.contains('h-auto')).toBe(true)
    expect(eingabe()?.value).toBe('Erste Zeile\nZweite Zeile')
    tippen(eingabe()!, 'Neue Zeile\nZweite Zeile')
    await act(async () => eingabe()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
    await settle()
    expect(server.contacts.find((c) => c.id === 'p1')!.fields.note).toBe('Neue Zeile\nZweite Zeile')
    expect(document.body.querySelector('[data-id="p1"] [data-column="note"]')?.textContent).toBe('Neue Zeile')
  })

  it('still opens the contact menu on a right click into a cell', async () => {
    await tabelle()
    await act(async () => document.body.querySelector('[data-id="p1"] [data-column="phone"] [data-entry="0"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })))
    expect(menuPunkte()[0]).toBe('Open')
  })
})

// ---- N6: editing several at once ------------------------------------------------------------------------------------------

describe('editing several at once (N6)', () => {
  it('sends only the filled fields, each changed label and the move of what may be changed, then closes', async () => {
    serverStart([
      kontaktApi('m1', 'b1', { given: 'Ada', family: 'Moll' }, ['l1']),
      kontaktApi('m2', 'b2', { given: 'Bea', family: 'Moll' }),
      kontaktApi('m3', 'b9', { given: 'Cem', family: 'Moll' }, ['l1']),
    ])
    api.bulk.mockResolvedValue({ changed: 2, skipped: 1 })
    await zeigen('/')
    await klick(knopf('Select several'))
    await klick(kaestchen('Select all'))
    await klick(knopf('Edit …'))
    const dialog = document.body.querySelector('[data-testid="bulk-edit"]')!
    expect(dialog.textContent).toContain('Edit 3 contacts')
    expect(dialog.textContent).toContain('2 of 3 have it')
    tippen(dialog.querySelectorAll('input')[0], 'ACME')
    await klick(dialog.querySelector('[data-testid="bulk-label-l1"] [data-value="aus"]'))
    await klick(dialog.querySelector('[data-testid="bulk-label-l2"] [data-value="an"]'))
    tippen(dialog.querySelector('select')!, 'b3')
    await klick(document.body.querySelector('[data-testid="bulk-save"]'))

    expect(api.bulk).toHaveBeenCalledWith({ ids: ['m1', 'm2', 'm3'], org: 'ACME' })
    expect(api.label.mock.calls).toEqual([[['m1', 'm2', 'm3'], 'l1', false], [['m1', 'm2', 'm3'], 'l2', true]])
    expect(api.move).toHaveBeenCalledWith(['m1', 'm2'], 'b3')
    expect(api.state).toHaveBeenCalledTimes(2)
    expect(document.body.querySelector('[data-testid="bulk-edit"]')).toBeNull()
    expect(document.body.querySelector('[role="status"]')?.textContent).toBe('3 contacts changed, 1 read-only skipped.')
  })

  it('stays open when the server refuses', async () => {
    serverStart([kontaktApi('m1', 'b1', { given: 'Ada' }), kontaktApi('m2', 'b1', { given: 'Bea' })])
    api.bulk.mockRejectedValue({ code: 'internal_error' })
    await zeigen('/')
    await klick(knopf('Select several'))
    await klick(kaestchen('Select all'))
    await klick(knopf('Edit …'))
    tippen(document.body.querySelector<HTMLInputElement>('[data-testid="bulk-edit"] input')!, 'ACME')
    await klick(document.body.querySelector('[data-testid="bulk-save"]'))
    expect(document.body.querySelector('[data-testid="bulk-edit"]')).not.toBeNull()
  })
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})
