/**
 * The card "Konten, aus denen nexfolk Kontakte holt" lists every moved book and every book read along, from what the
 * server says about the books (it stayed empty while the list was the mock-up's). Its lines speak the page's language.
 */
import i18n from '../i18n'
import { buchVon, felderVon, type ApiBook } from './api'
import { abstand, beimVergessen, datumText, grundText, leererKontakt, quellenVon, S, vergessen, wochentag } from './store'

const book = (more: Partial<ApiBook>): ApiBook => ({
  id: 'b1', name: 'iCloud', color: '#4a6491', owner: 1, right: 'own', origin: '', count: 2, shares: [], source: null, moved: null, ...more,
})

const moved = book({
  moved: { kind: 'icloud', user: 'ruth@example.org', url: 'https://contacts.icloud.com/', href: 'https://contacts.icloud.com/1/card/', at: '2026-11-24T18:00:00Z', pulled_at: '2026-11-26T09:30:00Z', returned_at: null },
})
const along = book({ id: 'b2', source: { kind: 'carddav', write: true, user: 'u', last_sync_at: null, error: '' } })
const own = book({ id: 'b3', name: 'Familie' })

describe('the accounts nexfolk takes contacts from', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en')
  })

  it('names a moved book with its account, and when it was fetched from last', async () => {
    await i18n.changeLanguage('de')
    const [q] = quellenVon([buchVon(moved, 1)])
    expect(q).toMatchObject({ id: 'b1', art: 'icloud', konto: 'ruth@example.org', modus: 'umgezogen', buch: 'b1', besitzer: 1 })
    expect(q.text).toMatch(/^am .+ · zuletzt Neues geholt /)

    await i18n.changeLanguage('en')
    expect(quellenVon([buchVon(moved, 1)])[0].text).toMatch(/^moved .+ · last fetched /)
  })

  it('names a book read along, and leaves out a book of nexfolk alone', async () => {
    await i18n.changeLanguage('de')
    expect(quellenVon([buchVon(along, 1), buchVon(own, 1)])).toEqual([
      { id: 'b2', art: 'carddav', konto: 'u', modus: 'mitlesen', buch: 'b2', text: 'Stand noch nie', besitzer: 1 },
    ])

    await i18n.changeLanguage('en')
    expect(quellenVon([buchVon(along, 1)])[0].text).toBe('Last synced: never')
  })
})

describe('days and reasons in the page language', () => {
  afterAll(async () => {
    await i18n.changeLanguage('en')
  })

  it('says German as before, word for word', async () => {
    await i18n.changeLanguage('de')
    expect(datumText({ jahr: 2026, monat: 2, tag: 1 })).toBe('1. März 2026')
    expect(datumText({ jahr: null, monat: 1, tag: 29 })).toBe('29. Februar')
    expect(wochentag(0)).toBe('So')
    expect([abstand(0), abstand(1), abstand(5)]).toEqual(['heute', 'morgen', 'in 5 Tagen'])
    expect(grundText({ reason: 'Gleiche Nummer +49 561 1', kind: 'number', value: '+49 561 1' })).toBe('Gleiche Nummer +49 561 1')
  })

  it('says English when the page is English', async () => {
    await i18n.changeLanguage('en')
    expect(datumText({ jahr: 2026, monat: 2, tag: 1 })).toBe('1 March 2026')
    expect(wochentag(0)).toBe('Sun')
    expect([abstand(0), abstand(1), abstand(5)]).toEqual(['today', 'tomorrow', 'in 5 days'])
    expect(grundText({ reason: 'Gleiche Mailadresse ruth@example.org', kind: 'mail', value: 'ruth@example.org' })).toBe('Same mail address ruth@example.org')
    expect(grundText({ reason: 'Gleicher Name', kind: 'name' })).toBe('Same name')
    // A server of before names no kind: its sentence stays as it came.
    expect(grundText({ reason: 'Gleicher Name' })).toBe('Gleicher Name')
  })
})

describe('signing out', () => {
  it('leaves nothing of the account in memory: devices, sources and look-alikes go too', () => {
    const geraeteWeg = vi.fn()
    beimVergessen(geraeteWeg)
    S.ich = 7
    S.geraete = [{ id: '1', name: 'iPhone von Ruth', art: 'iphone', buecher: [], zuletzt: 'heute', besitzer: 7 }]
    S.quellen = quellenVon([buchVon(along, 7)])
    S.doppelte = [{ a: 'c1', b: 'c2', grund: 'Gleicher Name' }]
    vergessen()
    expect([S.geraete, S.quellen, S.doppelte]).toEqual([[], [], []])
    expect(geraeteWeg).toHaveBeenCalledTimes(1)
  })
})

describe('the fields of a card', () => {
  it('keep an address with any part filled, as the server does', () => {
    const k = { ...leererKontakt('b1'), adr: [
      { art: 'privat' as const, str: '', plz: '', ort: '', region: 'Bayern', land: '' },
      { art: 'privat' as const, str: ' ', plz: '', ort: '', region: '', land: '' },
    ] }
    expect(felderVon(k).addresses.map((a) => a.region)).toEqual(['Bayern'])
  })
})
