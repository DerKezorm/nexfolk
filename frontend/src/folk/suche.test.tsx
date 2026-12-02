/**
 * The search fields of nexfolk are the kit's `SearchField` (ui 1.5.0): the search page (the symbol picker of an
 * address book is the kit's since ui 1.6.0, tested there). An X empties the field as soon as there are words and the
 * focus stays in it; Escape does the same.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import i18n from '../i18n'
import { SearchPage } from './pages'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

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
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

function tippen(feld: HTMLInputElement, text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld, text)
    feld.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const feld = (testId: string) => box.querySelector<HTMLInputElement>(`[data-testid="${testId}"]`)!
const kreuz = () => box.querySelector<HTMLButtonElement>('[data-part="search-clear"]')
const taste = (el: HTMLElement, key: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })

describe('the search page', () => {
  function zeigen() {
    act(() => root.render(<MemoryRouter><SearchPage /></MemoryRouter>))
  }

  it('is the kit\'s field: the X empties it and keeps the focus', () => {
    zeigen()
    const suche = feld('search-field')
    expect(suche.closest('[data-part="search-field"]')).not.toBeNull()
    expect(suche.getAttribute('aria-label')).toBe(i18n.t('folk.pages.search.title'))
    expect(document.activeElement).toBe(suche)
    expect(kreuz()).toBeNull()
    tippen(suche, 'Ruth')
    expect(box.textContent).toContain('„Ruth“')
    expect(kreuz()!.getAttribute('aria-label')).toBe('Suche leeren')
    act(() => kreuz()!.click())
    expect(feld('search-field').value).toBe('')
    expect(document.activeElement).toBe(feld('search-field'))
    expect(box.textContent).not.toContain('„Ruth“')
  })

  it('Escape empties it too', () => {
    zeigen()
    tippen(feld('search-field'), 'Ruth')
    taste(feld('search-field'), 'Escape')
    expect(feld('search-field').value).toBe('')
    expect(kreuz()).toBeNull()
  })
})
