/**
 * The birthday is typed as day, month and year of its own. The browser's date box it replaced knew no date without a
 * year: a half typed date counted as none, so "year unknown" stayed locked, and a year typed on a birthday without one
 * was overwritten with the placeholder year.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import i18n from '../i18n'
import { buchVon, folkApi } from './api'
import { ContactEditor } from './ContactEditor'
import { gebAus, leererKontakt, S } from './store'

vi.mock('./api', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./api')>()
  return { ...echt, folkApi: { ...echt.folkApi, update: vi.fn() } }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('the birthday from its three parts', () => {
  const teile = (tag: string, monat: string, jahr: string, ohneJahr = false) => gebAus({ tag, monat, jahr, ohneJahr })
  it('builds the stored value', () => {
    expect(teile('7', '4', '1985')).toEqual({ geb: '1985-04-07' })
    expect(teile('7', '4', '', true)).toEqual({ geb: '--04-07' })
    expect(teile('7', '4', '1985', true)).toEqual({ geb: '--04-07' })
    expect(teile('', '', '')).toEqual({ geb: '' })
    expect(teile('29', '2', '', true)).toEqual({ geb: '--02-29' })
  })
  it('names what is missing or wrong', () => {
    expect(teile('7', '', '1985')).toEqual({ fehler: 'incomplete' })
    expect(teile('7', '4', '')).toEqual({ fehler: 'year' })
    expect(teile('7', '4', '85')).toEqual({ fehler: 'year' })
    expect(teile('31', '4', '1985')).toEqual({ fehler: 'invalid' })
    expect(teile('29', '2', '1985')).toEqual({ fehler: 'invalid' })
    expect(teile('0', '4', '1985')).toEqual({ fehler: 'invalid' })
  })
})

describe('typing a birthday in the editor', () => {
  let box: HTMLDivElement
  let root: Root
  const update = vi.mocked(folkApi.update)

  const oeffnen = (geb: string) => {
    S.ich = 1
    S.buecher = [buchVon({ id: 'b1', name: 'Familie', color: '#8a4f7d', owner: 1, right: 'own', origin: '', count: 1, shares: [], source: null, moved: null }, 1)]
    S.kontakte = [{ ...leererKontakt('b1'), id: 'c1', vor: 'Ruth', nach: 'Hollis', etag: 'e1', geb }]
    act(() => root.render(<MemoryRouter><ContactEditor id="c1" zurueck="/kontakte" /></MemoryRouter>))
  }
  const feld = (teil: 'day' | 'month' | 'year') => box.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${i18n.t(`folk.editor.birthday.${teil}`)}"]`)!
  const haken = () => box.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  const tippen = (el: HTMLInputElement | HTMLSelectElement, wert: string) =>
    act(() => {
      const auswahl = el.tagName === 'SELECT'
      const proto = auswahl ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, wert)
      el.dispatchEvent(new Event(auswahl ? 'change' : 'input', { bubbles: true }))
    })
  const sichern = () => act(async () => { box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  const gesendet = () => (update.mock.calls[0][1] as { fields: { birthday: string } }).fields.birthday

  beforeEach(() => {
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

  it('ticks "year unknown" after day and month, before any year', async () => {
    oeffnen('')
    tippen(feld('day'), '7')
    tippen(feld('month'), '4')
    expect(haken().disabled).toBe(false)
    act(() => haken().click())
    expect(haken().checked).toBe(true)
    expect((feld('year') as HTMLInputElement).disabled).toBe(true)
    await sichern()
    expect(gesendet()).toBe('--04-07')
  })

  it('keeps a year typed on a birthday that had none', async () => {
    oeffnen('--04-07')
    expect(haken().checked).toBe(true)
    act(() => haken().click())
    tippen(feld('year'), '1985')
    expect((feld('year') as HTMLInputElement).value).toBe('1985')
    await sichern()
    expect(gesendet()).toBe('1985-04-07')
  })

  it('does not save a birthday without a year unless "year unknown" is ticked', async () => {
    oeffnen('')
    tippen(feld('day'), '7')
    tippen(feld('month'), '4')
    await sichern()
    expect(update).not.toHaveBeenCalled()
    expect(box.textContent).toContain(i18n.t('folk.editor.birthday.error.year'))
  })
})
