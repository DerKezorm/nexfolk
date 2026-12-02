/**
 * The search fields of nexfolk are the kit's `SearchField` (ui 1.5.0): the search page and the symbol picker of an
 * address book. An X empties the field as soon as there are words and the focus stays in it; Escape does the same.
 * The symbol picker keeps its own key: Enter takes the only match.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import { SymbolPicker } from '../components/SymbolPicker'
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

describe('the symbol picker', () => {
  it('searches in the kit\'s field, Enter takes the only match, the X and Escape empty it', () => {
    const chosen: string[] = []
    act(() => root.render(<SymbolPicker value="" onChange={(name) => chosen.push(name)} />))
    const suche = feld('symbol-search')
    expect(suche.closest('[data-part="search-field"]')).not.toBeNull()
    tippen(suche, 'zzzz-nichts')
    expect(box.querySelector('[data-testid="symbol-grid"]')!.textContent).toBe(i18n.t('symbols.none'))
    act(() => kreuz()!.click())
    expect(feld('symbol-search').value).toBe('')
    expect(document.activeElement).toBe(feld('symbol-search'))
    expect(box.querySelectorAll('[data-symbol]').length).toBeGreaterThan(10)
    tippen(feld('symbol-search'), 'zzzz')
    taste(feld('symbol-search'), 'Escape')
    expect(feld('symbol-search').value).toBe('')
  })

  it('Enter with exactly one match takes it', () => {
    const chosen: string[] = []
    act(() => root.render(<SymbolPicker value="" onChange={(name) => chosen.push(name)} />))
    const all = [...box.querySelectorAll<HTMLElement>('[data-symbol]')]
    // A name that only one symbol carries: try them until one search finds exactly one.
    const one = all.map((el) => el.getAttribute('aria-label')!).find((name) => {
      tippen(feld('symbol-search'), name)
      return box.querySelectorAll('[data-symbol]').length === 1
    })
    expect(one).toBeDefined()
    taste(feld('symbol-search'), 'Enter')
    expect(chosen).toHaveLength(1)
  })
})
