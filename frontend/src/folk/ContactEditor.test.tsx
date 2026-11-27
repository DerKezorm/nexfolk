/**
 * The editor saves against the version it was opened with: a change somebody made since, loaded in the meantime (the
 * store loads every 30 seconds and on focus), is a conflict and not silently written over. An address with only a
 * postcode, a region or a country stays as it is, as the server keeps it.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import '../i18n'
import { buchVon, folkApi } from './api'
import { ContactEditor } from './ContactEditor'
import { leererKontakt, S } from './store'

vi.mock('./api', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./api')>()
  return { ...echt, folkApi: { ...echt.folkApi, update: vi.fn() } }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let box: HTMLDivElement
let root: Root
const update = vi.mocked(folkApi.update)

beforeEach(() => {
  S.ich = 1
  S.buecher = [buchVon({ id: 'b1', name: 'Familie', color: '#8a4f7d', owner: 1, right: 'own', origin: '', count: 1, shares: [], source: null, moved: null }, 1)]
  S.kontakte = [{ ...leererKontakt('b1'), id: 'c1', vor: 'Ruth', nach: 'Hollis', etag: 'e1', adr: [{ art: 'privat', str: '', plz: '80331', ort: '', region: '', land: '' }, { art: 'arbeit', str: '', plz: '', ort: '', region: '', land: 'Deutschland' }] }]
  update.mockReset()
  update.mockRejectedValue({ code: 'contact_changed' })
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
})

const editor = () => (
  <MemoryRouter>
    <ContactEditor id="c1" zurueck="/kontakte" />
  </MemoryRouter>
)

async function sichern() {
  await act(async () => {
    box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

describe('saving a contact from the editor', () => {
  it('sends the etag of the version it opened, also when a newer one was loaded since', async () => {
    act(() => root.render(editor()))
    // Somebody else changed the contact; the store loaded it in the meantime.
    S.kontakte = [{ ...S.kontakte[0], vor: 'Ruthie', etag: 'e2' }]
    act(() => root.render(editor()))
    await sichern()
    expect(update).toHaveBeenCalledTimes(1)
    expect(update.mock.calls[0][0]).toBe('c1')
    expect(update.mock.calls[0][2]).toBe('e1')
  })

  it('keeps an address with only a postcode or a country', async () => {
    act(() => root.render(editor()))
    await sichern()
    const body = update.mock.calls[0][1] as { fields: { addresses: { postcode: string; country: string }[] } }
    expect(body.fields.addresses.map((a) => [a.postcode, a.country])).toEqual([['80331', ''], ['', 'Deutschland']])
  })
})
