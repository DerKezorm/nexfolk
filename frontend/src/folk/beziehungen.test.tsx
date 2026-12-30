/**
 * Relations go both ways: the page shows under each relation what the other person will say back, and why nothing
 * comes where the account may only read or a book is read along; it sends the relations only when they changed or
 * the other side has a gap to fill (the server writes the other side, `backend/tests/test_relations.py`).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import i18n from '../i18n'
import { buchVon, folkApi } from './api'
import { gegenstueck, geschlechtVon, passt, vorschau, vorschlaege } from './beziehungen'
import { ContactEditor } from './ContactEditor'
import type { Kontakt } from './data'
import { leererKontakt, S } from './store'

vi.mock('./api', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./api')>()
  return { ...echt, folkApi: { ...echt.folkApi, update: vi.fn() } }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const person = (id: string, vor: string, buch = 'b1', bez: Kontakt['bez'] = []): Kontakt => ({ ...leererKontakt(buch), id, vor, nach: 'Hollis', etag: 'e-' + id, bez })

describe('the other side of a relation', () => {
  it('knows the kinds and follows a known gender', () => {
    expect(gegenstueck('Ehefrau', null, 'de')).toBe('Ehepartner')
    expect(gegenstueck('Ehefrau', 'm', 'de')).toBe('Ehemann')
    expect(gegenstueck('Sohn', 'f', 'de')).toBe('Mutter')
    expect(gegenstueck('Vorgesetzte', null, 'de')).toBe('Mitarbeiter')
    expect(gegenstueck('Wife', 'm', 'de')).toBe('Husband')
    expect(gegenstueck('Trauzeuge', 'm', 'de')).toBe('Trauzeuge')
    expect(passt('Ehemann', 'Ehefrau', 'de')).toBe(true)
    expect(passt('Sohn', 'Sohn', 'de')).toBe(false)
  })

  it('knows the kinds in French, also as a keyboard types them', () => {
    expect(gegenstueck('Femme', 'm', 'fr')).toBe('Mari')
    expect(gegenstueck('Sœur', 'm', 'fr')).toBe('Frère')
    expect(gegenstueck('Soeur', 'm', 'fr')).toBe('Frère')
    expect(gegenstueck("Conjoint d'un parent", 'f', 'fr')).toBe('Fille du conjoint')
    expect(passt('Mari', 'Femme', 'fr')).toBe(true)
    expect(vorschlaege('fr')).toContain('Belle-mère')
    expect(vorschlaege('fr')).not.toContain('Soeur')
  })

  it('reads a gender from what others say', () => {
    const ruth = person('t', 'Ruth')
    const herbert = person('m', 'Herbert', 'b1', [{ art: 'Ehefrau', kontakt: 't' }])
    expect(geschlechtVon('t', [ruth, herbert], 'de')).toBe('f')
    expect(geschlechtVon('m', [ruth, herbert], 'de')).toBe(null)
    // Disagreeing words tell nothing.
    const tom = person('d', 'Tom', 'b1', [{ art: 'Sohn', kontakt: 't' }])
    expect(geschlechtVon('t', [ruth, herbert, tom], 'de')).toBe(null)
  })

  it('shows what stays: a fitting word of theirs, theirs for an unchanged pair, else the other side', () => {
    const ruth = person('t', 'Ruth', 'b1', [{ art: 'Ehemann', kontakt: 'm' }])
    expect(vorschau('m', 'Ehefrau', ruth, [{ art: 'Ehefrau', kontakt: 't' }], [], null, 'de')).toBe('Ehemann')
    const freundin = person('t', 'Ruth', 'b1', [{ art: 'Freundin', kontakt: 'm' }])
    const neu = [{ art: 'Ehefrau', kontakt: 't' }]
    expect(vorschau('m', 'Ehefrau', freundin, neu, neu, null, 'de')).toBe('Freundin')
    expect(vorschau('m', 'Ehefrau', freundin, neu, [], null, 'de')).toBe('Ehepartner')
  })

  it('offers the words of the page language', () => {
    expect(vorschlaege('de').slice(0, 3)).toEqual(['Ehefrau', 'Ehemann', 'Ehepartner'])
    expect(vorschlaege('en')).toContain('Spouse')
  })
})

describe('the relations in the editor', () => {
  let box: HTMLDivElement
  let root: Root
  const update = vi.mocked(folkApi.update)

  beforeEach(async () => {
    await i18n.changeLanguage('de')
    S.ich = 1
    S.buecher = [
      buchVon({ id: 'b1', name: 'Familie', color: '#8a4f7d', owner: 1, right: 'own', origin: '', count: 3, shares: [], source: null, moved: null }, 1),
      buchVon({ id: 'b2', name: 'Noras', color: '#8a4f7d', owner: 2, right: 'read', origin: '', count: 1, shares: [], source: null, moved: null }, 1),
      buchVon({ id: 'b3', name: 'iCloud', color: '#8a4f7d', owner: 1, right: 'own', origin: '', count: 1, shares: [], source: { kind: 'icloud', write: true, user: 'x', last_sync_at: null, error: '' }, moved: null }, 1),
    ]
    S.kontakte = [
      person('m', 'Herbert', 'b1', [{ art: 'Ehefrau', kontakt: 't' }]),
      person('t', 'Ruth'),
      person('d', 'Tom', 'b1', [{ art: 'Mutter', kontakt: 't' }]),
      person('n', 'Nora', 'b2'),
      person('i', 'Ines', 'b3'),
    ]
    update.mockReset()
    update.mockRejectedValue(new Error('stop'))
    box = document.createElement('div')
    document.body.append(box)
    root = createRoot(box)
  })

  afterEach(() => {
    act(() => root.unmount())
    box.remove()
  })

  const oeffnen = (id: string) =>
    act(() =>
      root.render(
        <MemoryRouter>
          <ContactEditor id={id} zurueck="/kontakte" />
        </MemoryRouter>,
      ),
    )
  async function sichern() {
    await act(async () => {
      box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
  }
  const setzen = (feld: HTMLInputElement | HTMLSelectElement, wert: string) =>
    act(() => {
      const proto = feld instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(feld, wert)
      feld.dispatchEvent(new Event(feld instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
    })

  it('reads "<person> ist <kind>" and says what the person is to this contact', () => {
    oeffnen('m')
    const zeile = box.querySelector('select[aria-label="Person"]')!.parentElement!
    expect(zeile.textContent).toContain('ist')
    // The person comes first, the kind after it.
    const felder = [...zeile.querySelectorAll('select, input')]
    expect(felder.map((f) => f.getAttribute('aria-label'))).toEqual(['Person', 'Was die Person ist'])
    expect(box.textContent).toContain('Was die Person für Herbert Hollis ist.')
    expect(box.textContent).toContain('Bei Ruth Hollis steht dann: Herbert Hollis ist Ehepartner.')
  })

  it('names the other side the way the server writes it, and why nothing comes', () => {
    oeffnen('d')
    // Ruth is a woman to nexfolk (Herbert's "Ehefrau"): Tom, who has no gender yet, is her child.
    expect(box.textContent).toContain('Bei Ruth Hollis steht dann: Tom Hollis ist Kind.')
    const personWahl = box.querySelector<HTMLSelectElement>('select[aria-label="Person"]')!
    setzen(personWahl, 'n')
    expect(box.textContent).toContain('Bei Nora Hollis kommt nichts dazu: das Adressbuch darfst du nur lesen.')
    setzen(personWahl, 'i')
    expect(box.textContent).toContain('Bei Ines Hollis kommt nichts dazu: das Adressbuch wird aus iCloud mitgelesen.')
  })

  it('sends the relations only when they changed or the other side has a gap', async () => {
    // Herbert's "Ehefrau – Ruth" has no other side yet: saving fills it.
    oeffnen('m')
    const notiz = box.querySelector<HTMLTextAreaElement>('textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(notiz, 'x')
      notiz.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await sichern()
    expect(update.mock.calls[0][1]).toHaveProperty('relations', [{ kind: 'Ehefrau', contact: 't' }])
    act(() => root.unmount())
    root = createRoot(box)

    // Ruth says it back already: a change of the note leaves the relations as the server has them.
    S.kontakte = S.kontakte.map((k) => (k.id === 't' ? { ...k, bez: [{ art: 'Ehemann', kontakt: 'm' }] } : k))
    update.mockClear()
    oeffnen('m')
    const notiz2 = box.querySelector<HTMLTextAreaElement>('textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(notiz2, 'y')
      notiz2.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await sichern()
    expect(update.mock.calls[0][1]).not.toHaveProperty('relations')

    // Changed: sent.
    act(() => root.unmount())
    root = createRoot(box)
    update.mockClear()
    oeffnen('m')
    setzen(box.querySelector<HTMLInputElement>('input[aria-label="Was die Person ist"]')!, 'Partnerin')
    await sichern()
    expect(update.mock.calls[0][1]).toHaveProperty('relations', [{ kind: 'Partnerin', contact: 't' }])
  })
})
