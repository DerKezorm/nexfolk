/**
 * The address books in the sidebar (findings N1 to N3): the dialog for a new book and for editing one (name, symbol,
 * color, closed once the server took it, a refusal shown inside), the menu of a book from a right click, contacts
 * dropped on a book (asked: copy or move), and copying or moving through the picker.
 */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'

import { ApiError } from '../api/client'
import i18n from '../i18n'
import { folkApi, type ApiBook, type ApiContact, type ApiState } from './api'
import { forgetRecentColors } from '../vendor/nexui/colors'
import { BuchZeile } from './BuchZeile'
import { buchDialog, etikettDialog, kopierenOderVerschieben, verschiebenDialog } from './dialogs'
import { Host, schliessen } from './host'
import { buch, buchLoeschen, laden, S } from './store'
import { BuchMark } from './ui'
import { KONTAKTE_TYP } from './zeile'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const apiBuch = (id: string, name: string, more: Partial<ApiBook> = {}): ApiBook => ({
  id, name, color: '#60a5fa', icon: '', owner: 1, right: 'own', origin: '', count: 0, shares: [], source: null, moved: null, ...more,
})
const apiKontakt = (id: string, book: string, given: string): ApiContact => ({
  id, book, has_photo: false, relations: [], anniversaries: [], account: null, etag: 'e1', updated_at: '2026-11-28T10:00:00Z', updated_by: null, from_device: '',
  personal: { favorite: false, labels: [], ideas: [] },
  fields: {
    prefix: '', given, middle: '', family: 'Hollis', suffix: '', nickname: '', org: '', department: '', title: '',
    phones: [], emails: [], addresses: [], urls: [], birthday: '', note: '',
  },
})

/** Ruth (1) owns "Familie" and "Arbeit" and reads "iCloud" along without writing back; Herbert (2) lets her read "Verein". */
const STAND: ApiState = {
  me: 1,
  people: [
    { id: 1, name: 'ruth', display_name: 'Ruth Hollis', has_avatar: false, blocked: false },
    { id: 2, name: 'herbert', display_name: 'Herbert Hollis', has_avatar: false, blocked: false },
  ],
  books: [
    apiBuch('b1', 'Familie', { color: '#8a4f7d' }),
    apiBuch('b4', 'Arbeit'),
    apiBuch('b2', 'Verein', { owner: 2, right: 'read', shares: [{ account: 1, right: 'read' }] }),
    apiBuch('b3', 'iCloud', { source: { kind: 'icloud', write: false, user: 'ruth@example.org', last_sync_at: null, error: '' } }),
  ],
  default_book: 'b1',
  labels: [],
  contacts: [apiKontakt('c1', 'b4', 'Anna'), apiKontakt('c2', 'b4', 'Ben'), apiKontakt('c3', 'b1', 'Clara'), apiKontakt('c4', 'b2', 'Dora')],
  duplicates: [],
}

let box: HTMLDivElement
let root: Root

beforeEach(async () => {
  // First the server: a change of the language loads anew.
  vi.spyOn(folkApi, 'state').mockResolvedValue(STAND)
  await i18n.changeLanguage('de')
  await laden()
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => schliessen())
  act(() => root.unmount())
  box.remove()
  vi.restoreAllMocks()
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

function Ort() {
  const ort = useLocation()
  return <output data-testid="ort">{ort.pathname + ort.search}</output>
}
function zeigen(inhalt: ReactNode = null, wo = '/') {
  act(() =>
    root.render(
      <MemoryRouter initialEntries={[wo]}>
        <Host />
        {inhalt}
        <Ort />
      </MemoryRouter>,
    ),
  )
}
/** Lets the answers of the mocked server and the load after them come in. */
const warten = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((fertig) => setTimeout(fertig, 0)) })
const finde = (wahl: string) => document.body.querySelector<HTMLElement>(wahl)
function knopf(text: string): HTMLButtonElement {
  const treffer = [...document.body.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  if (!treffer) throw new Error(`no button "${text}"`)
  return treffer
}
const klick = (el: HTMLElement) => act(() => el.click())
function tippen(feld: HTMLInputElement, text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld, text)
    feld.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const nameFeld = () => finde('[data-testid="look-preview"] + input') as HTMLInputElement
const notiz = () => finde('[role="status"]')?.textContent

describe('what an action answers (finding N2)', () => {
  it('says true for a change the server answers with nothing (204), and nothing for a refusal', async () => {
    vi.spyOn(folkApi, 'deleteBook').mockResolvedValueOnce(undefined).mockRejectedValueOnce(new ApiError(404, 'book_not_found'))
    expect(await buchLoeschen('b4')).toBe(true)
    expect(await buchLoeschen('b4')).toBeUndefined()
  })
})

describe('the dialog of an address book', () => {
  it('closes after saving a book (the server answers 204), and sends name, symbol and color', async () => {
    const aendern = vi.spyOn(folkApi, 'updateBook').mockResolvedValue(undefined)
    zeigen()
    act(() => buchDialog(buch('b1')))
    expect(finde('[role="dialog"]')?.getAttribute('aria-label')).toBe('Adressbuch bearbeiten')
    // A color of before (no fixed one) shows as the own color chosen.
    expect(finde('[data-color="#8a4f7d"]')?.getAttribute('aria-checked')).toBe('true')
    tippen(nameFeld(), 'Familie Hollis')
    klick(finde('[aria-label="Beere"]')!)
    klick(finde('[data-testid="symbol-grid"] [data-symbol="heart"]')!)
    expect(finde('[data-testid="look-preview"] [data-symbol="heart"]')).not.toBeNull()
    klick(knopf('Sichern'))
    await warten()
    expect(aendern).toHaveBeenCalledWith('b1', { name: 'Familie Hollis', color: '#e36fd8', icon: 'heart' })
    expect(finde('[data-testid="book-form"]')).toBeNull()
  })

  it('stays open with the reason when the server refuses', async () => {
    vi.spyOn(folkApi, 'updateBook').mockRejectedValue(new ApiError(422, 'book_icon_invalid'))
    zeigen()
    act(() => buchDialog(buch('b1')))
    klick(finde('[data-testid="symbol-grid"] [data-symbol="heart"]')!)
    klick(knopf('Sichern'))
    await warten()
    expect(finde('[data-testid="book-form"]')).not.toBeNull()
    expect(finde('[data-testid="book-form"] [role="alert"]')?.textContent).toBeTruthy()
    expect(knopf('Sichern').disabled).toBe(false)
  })

  it('creates a new book with its symbol and color, and leaves an unchanged symbol out when editing', async () => {
    const anlegen = vi.spyOn(folkApi, 'createBook').mockResolvedValue({ id: 'b9' })
    const aendern = vi.spyOn(folkApi, 'updateBook').mockResolvedValue(undefined)
    zeigen()
    act(() => buchDialog())
    expect(knopf('Anlegen').disabled).toBe(true)
    tippen(nameFeld(), 'Verein')
    klick(finde('[aria-label="Türkis"]')!)
    klick(finde('[data-testid="symbol-grid"] [data-symbol="star"]')!)
    klick(knopf('Anlegen'))
    await warten()
    expect(anlegen).toHaveBeenCalledWith('Verein', '#2dd4bf', 'star')
    expect(finde('[data-testid="book-form"]')).toBeNull()

    act(() => buchDialog(buch('b4')))
    klick(knopf('Sichern'))
    await warten()
    expect(aendern).toHaveBeenCalledWith('b4', { name: 'Arbeit', color: '#60a5fa' })
  })

  it('a label: the same color field, closed after a 204', async () => {
    vi.spyOn(folkApi, 'state').mockResolvedValue({ ...STAND, labels: [{ id: 'l1', name: 'Nachbarn', color: '#b7800f' }] })
    await laden()
    const aendern = vi.spyOn(folkApi, 'updateLabel').mockResolvedValue(undefined)
    zeigen()
    act(() => etikettDialog(S.etiketten[1][0]))
    expect(finde('[data-color="#b7800f"]')?.getAttribute('aria-checked')).toBe('true')
    klick(finde('[aria-label="Himmel"]')!)
    klick(knopf('Sichern'))
    await warten()
    expect(aendern).toHaveBeenCalledWith('l1', { name: 'Nachbarn', color: '#38bdf8' })
    expect(finde('[data-testid="label-form"]')).toBeNull()
  })
})

describe('symbol and color from the kit (ui 1.6.0)', () => {
  it('draws a lucide name of the catalogue; an unknown name, an old short name or none shows the book', () => {
    const marke = (icon: string, gelesen = false) => {
      const mitlesen = gelesen ? { konto: 'ruth@example.org', schreiben: false, stand: '' } : undefined
      act(() => root.render(<BuchMark b={{ icon, farbe: '#60a5fa', mitlesen }} />))
      return box.querySelector('svg')?.getAttribute('data-symbol')
    }
    expect(marke('users')).toBe('users')
    expect(marke('book-open')).toBe('book-open')
    // 0.6.0 renames the stored short names on the server; one that is left over is never drawn as it came.
    expect(marke('people')).toBe('book-user')
    expect(marke('')).toBe('book-user')
    expect(marke('', true)).toBe('cloud')
  })

  it('the picker offers the catalogue by lucide names, the old names are gone', () => {
    zeigen()
    act(() => buchDialog())
    expect(finde('[data-testid="symbol-grid"] [data-symbol="list-checks"]')).not.toBeNull()
    expect(finde('[data-testid="symbol-grid"] [data-symbol="checklist"]')).toBeNull()
    expect(document.body.querySelectorAll('[data-testid="symbol-grid"] [data-symbol]').length).toBe(260)
  })

  it('keeps the own colors used last where nexfolk kept them, and puts a new one first', async () => {
    localStorage.setItem('nexfolk.colors.0', JSON.stringify(['#123456']))
    forgetRecentColors()
    const anlegen = vi.spyOn(folkApi, 'createBook').mockResolvedValue({ id: 'b9' })
    zeigen()
    act(() => buchDialog())
    expect(finde('[data-color="#123456"]')).not.toBeNull()
    tippen(nameFeld(), 'Garten')
    const hex = finde('[data-testid="color-hex"]') as HTMLInputElement | null
    expect(hex).not.toBeNull()
    tippen(hex!, '#abcdef')
    act(() => hex!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(JSON.parse(localStorage.getItem('nexfolk.colors.0') ?? '[]')).toEqual(['#abcdef', '#123456'])
    klick(knopf('Anlegen'))
    await warten()
    expect(anlegen).toHaveBeenCalledWith('Garten', '#abcdef', '')
    localStorage.removeItem('nexfolk.colors.0')
    forgetRecentColors()
  })
})

describe('the menu of an address book (finding N1)', () => {
  const eintraege = () => [...document.body.querySelectorAll('[data-testid="book-menu"] [role="menuitem"]')].map((e) => e.textContent)
  const rechtsklick = (id: string) =>
    act(() => {
      finde(`a[data-book="${id}"]`)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40 }))
    })

  it('opens on a right click; an own book offers everything', () => {
    zeigen(<BuchZeile b={buch('b1')!} />)
    rechtsklick('b1')
    expect(eintraege()).toEqual(['Bearbeiten …', 'Teilen …', 'Neuer Kontakt hier', 'Exportieren', 'Adressetiketten drucken …', 'Auf welche Geräte …', 'Löschen …'])
    klick(knopf('Neuer Kontakt hier'))
    expect(finde('[data-testid="ort"]')?.textContent).toBe('/buch/b1?neu=1')
    rechtsklick('b1')
    klick(knopf('Bearbeiten …'))
    expect(finde('[data-testid="book-form"]')).not.toBeNull()
  })

  it("\"Teilen …\" opens the module's dialog with nexfolk's sentence under the title (teilen 0.1.2 hint, F4)", async () => {
    // The dialog asks the server for the book's sharing; here nobody answers, the sentence stands at once.
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise<Response>(() => undefined))
    zeigen(<BuchZeile b={buch('b1')!} />)
    rechtsklick('b1')
    klick(knopf('Teilen …'))
    expect(finde('[data-testid="share-dialog"]')).not.toBeNull()
    expect(finde('[data-testid="share-hint"]')?.textContent).toBe('Etiketten, Favoriten und Geschenkideen bleiben bei jedem für sich.')
  })

  it('a book shared for reading: no editing, sharing or new contact, but leaving', async () => {
    const weg = vi.spyOn(folkApi, 'leave').mockResolvedValue(undefined)
    zeigen(<BuchZeile b={buch('b2')!} />, '/buch/b2')
    rechtsklick('b2')
    expect(eintraege()).toEqual(['Exportieren', 'Adressetiketten drucken …', 'Auf welche Geräte …', 'Verlassen …'])
    expect(finde('[data-testid="book-menu"]')?.textContent).toContain('Von Herbert · du darfst lesen')
    // Leaving (the server answers 204) goes back to all contacts.
    klick(knopf('Verlassen …'))
    klick(knopf('Verlassen'))
    await warten()
    expect(weg).toHaveBeenCalledWith('b2', 1)
    expect(finde('[data-testid="ort"]')?.textContent).toBe('/')
  })

  it('a book read along without writing back: editing and syncing, no new contact', () => {
    zeigen(<BuchZeile b={buch('b3')!} />)
    rechtsklick('b3')
    expect(eintraege()).toEqual(['Bearbeiten …', 'Exportieren', 'Adressetiketten drucken …', 'Auf welche Geräte …', 'Jetzt abgleichen', 'Verbindung trennen …'])
  })
})

describe('contacts dropped on an address book (finding N3)', () => {
  /** A drag event as the list's rows send it: their ids under nexfolk's own type. */
  function ziehen(id: string, art: 'dragover' | 'drop', ids: string[], typ = KONTAKTE_TYP): Event {
    const event = new Event(art, { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { types: [typ], getData: (t: string) => (t === typ ? JSON.stringify(ids) : ''), dropEffect: 'none' } })
    act(() => {
      finde(`a[data-book="${id}"]`)!.dispatchEvent(event)
    })
    return event
  }
  const buecher = () => (
    <>
      <BuchZeile b={buch('b1')!} />
      <BuchZeile b={buch('b2')!} />
      <BuchZeile b={buch('b3')!} />
    </>
  )

  it('a writable book takes them, asks, and moves those not in it yet', async () => {
    const schieben = vi.spyOn(folkApi, 'move').mockResolvedValue({ moved: 2 })
    zeigen(buecher())
    expect(ziehen('b1', 'dragover', ['c1']).defaultPrevented).toBe(true)
    expect(finde('a[data-book="b1"]')?.dataset.drop).toBe('on')
    ziehen('b1', 'drop', ['c1', 'c2', 'c3'])
    expect(finde('[role="dialog"]')?.getAttribute('aria-label')).toBe('2 Kontakte nach „Familie“')
    expect(finde('[data-testid="drop-question"]')?.textContent).toContain('1 Kontakt ist schon in „Familie“')
    klick(knopf('Verschieben'))
    await warten()
    expect(schieben).toHaveBeenCalledWith(['c1', 'c2'], 'b1')
    expect(finde('[data-testid="drop-question"]')).toBeNull()
    expect(notiz()).toBe('2 Kontakte nach „Familie“ verschoben')
  })

  it('copies when asked to', async () => {
    const kopie = vi.spyOn(folkApi, 'copy').mockResolvedValue({ copied: 2, ids: ['n1', 'n2'] })
    zeigen(buecher())
    ziehen('b1', 'drop', ['c1', 'c2'])
    klick(knopf('Kopieren'))
    await warten()
    expect(kopie).toHaveBeenCalledWith(['c1', 'c2'], 'b1')
    expect(notiz()).toBe('2 Kontakte nach „Familie“ kopiert')
  })

  it('a book only read, or read along without writing back, takes nothing', () => {
    const schieben = vi.spyOn(folkApi, 'move')
    const kopie = vi.spyOn(folkApi, 'copy')
    zeigen(buecher())
    for (const id of ['b2', 'b3']) {
      expect(ziehen(id, 'dragover', ['c1']).defaultPrevented).toBe(false)
      expect(finde(`a[data-book="${id}"]`)?.dataset.drop).toBeUndefined()
      ziehen(id, 'drop', ['c1'])
    }
    expect(finde('[role="dialog"]')).toBeNull()
    expect([schieben, kopie].map((f) => f.mock.calls.length)).toEqual([0, 0])
  })

  it('something else dragged over a book is not taken', () => {
    zeigen(buecher())
    expect(ziehen('b1', 'dragover', ['c1'], 'text/plain').defaultPrevented).toBe(false)
  })

  it('out of a book only read, only copying is offered, and why', () => {
    zeigen(buecher())
    ziehen('b1', 'drop', ['c4'])
    expect(finde('[data-testid="drop-copy"]')).not.toBeNull()
    expect(finde('[data-testid="drop-move"]')).toBeNull()
    expect(finde('[data-testid="drop-question"]')?.textContent).toContain('nur kopieren')
  })

  it('with every contact in the book already only a notice', () => {
    zeigen(buecher())
    act(() => kopierenOderVerschieben(['c3'], 'b1'))
    expect(finde('[role="dialog"]')).toBeNull()
    expect(notiz()).toBe('Der Kontakt ist schon in „Familie“.')
  })
})

describe('copying or moving through the picker', () => {
  it('copies, also out of a book only read', async () => {
    const kopie = vi.spyOn(folkApi, 'copy').mockResolvedValue({ copied: 1, ids: ['n1'] })
    const fertig = vi.fn()
    zeigen()
    act(() => verschiebenDialog(['c4'], fertig, 'kopieren'))
    expect(finde('[role="dialog"]')?.getAttribute('aria-label')).toBe('1 Kontakt kopieren')
    klick(finde('[data-testid="move-go"]')!)
    await warten()
    expect(kopie).toHaveBeenCalledWith(['c4'], 'b1')
    expect(fertig).toHaveBeenCalled()
    expect(notiz()).toBe('1 Kontakt nach „Familie“ kopiert')
  })

  it('moves by default, only those the account may change', async () => {
    const schieben = vi.spyOn(folkApi, 'move').mockResolvedValue({ moved: 1 })
    zeigen()
    act(() => verschiebenDialog(['c1', 'c4'], () => undefined))
    expect(finde('[role="dialog"]')?.getAttribute('aria-label')).toBe('2 Kontakte verschieben')
    klick(finde('[data-testid="move-go"]')!)
    await warten()
    expect(schieben).toHaveBeenCalledWith(['c1'], 'b1')
  })
})
