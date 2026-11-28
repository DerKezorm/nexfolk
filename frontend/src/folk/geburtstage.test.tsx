/**
 * Birthdays in nextime (N10): the page "Geburtstage" and a contact's birthday say what the server says of the
 * connection with nextime (Mein Konto › Verbindungen), not a value left from the mock-up.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import i18n from '../i18n'
import { folkApi, type ApiContact, type ApiNextime, type ApiState } from './api'
import { ContactView } from './ContactView'
import { BirthdaysPage } from './pages'
import { kontakt, laden } from './store'

vi.mock('./api', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./api')>()
  return { ...echt, folkApi: { ...echt.folkApi, state: vi.fn() } }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const leer = { prefix: '', given: '', middle: '', family: '', suffix: '', nickname: '', org: '', department: '', title: '', phones: [], emails: [], addresses: [], urls: [], birthday: '', note: '' }
const ruth: ApiContact = {
  id: 'c1', book: 'b1', fields: { ...leer, given: 'Ruth', family: 'Hollis', birthday: '1960-03-02' }, has_photo: false, relations: [], anniversaries: [], account: null,
  personal: { favorite: false, labels: [], ideas: [] }, etag: 'e1', updated_at: '2026-11-20T10:00:00Z', updated_by: null, from_device: '',
}

function server(nextime: ApiNextime | undefined) {
  vi.mocked(folkApi.state).mockResolvedValue({
    me: 1,
    people: [{ id: 1, name: 'ruth', display_name: 'Ruth Hollis', has_avatar: false, blocked: false }],
    books: [{ id: 'b1', name: 'Familie', color: '#8a4f7d', owner: 1, right: 'own', origin: '', count: 1, shares: [], source: null, moved: null }],
    default_book: 'b1',
    labels: [],
    contacts: [ruth],
    duplicates: [],
    ...(nextime ? { nextime } : {}),
  } satisfies ApiState)
}

let box: HTMLDivElement
let root: Root

beforeEach(async () => {
  await i18n.changeLanguage('en')
  // What a contact asks besides (the other apps): nothing to say here.
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ apps: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
  vi.unstubAllGlobals()
})

async function seite() {
  await laden()
  act(() => root.render(<MemoryRouter><BirthdaysPage /></MemoryRouter>))
  const karte = [...box.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === 'In nextime')
  return karte?.querySelector('p')?.textContent
}

describe('birthdays in nextime (N10)', () => {
  it('says connected, with the age, when the server says nextime takes them', async () => {
    server({ connected: true, age: true })
    expect(await seite()).toBe(i18n.t('folk.pages.birthdays.nextimeOnAge'))
  })

  it('leaves the age out when the calendar has it off', async () => {
    server({ connected: true, age: false })
    expect(await seite()).toBe(i18n.t('folk.pages.birthdays.nextimeOn'))
  })

  it('says not connected when there is no connection, or the server says nothing', async () => {
    server({ connected: false, age: true })
    expect(await seite()).toBe(i18n.t('folk.pages.birthdays.nextimeOff'))
    server(undefined)
    expect(await seite()).toBe(i18n.t('folk.pages.birthdays.nextimeOff'))
  })

  it('names the calendar at a contact\'s birthday only while nextime takes them', async () => {
    const zeigen = async (nextime: ApiNextime) => {
      server(nextime)
      await laden()
      act(() => root.render(<MemoryRouter><ContactView k={kontakt('c1')!} zurueckPfad="/" /></MemoryRouter>))
      return box.textContent ?? ''
    }
    expect(await zeigen({ connected: true, age: true })).toContain(i18n.t('folk.view.birthday.inNextime'))
    expect(await zeigen({ connected: false, age: true })).not.toContain(i18n.t('folk.view.birthday.inNextime'))
  })
})
