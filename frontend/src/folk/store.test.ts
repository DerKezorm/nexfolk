/**
 * The card "Konten, aus denen nexfolk Kontakte holt" lists every moved book and every book read along, from what the
 * server says about the books (it stayed empty while the list was the mock-up's).
 */
import { buchVon, type ApiBook } from './api'
import { quellenVon } from './store'

const book = (more: Partial<ApiBook>): ApiBook => ({
  id: 'b1', name: 'iCloud', color: '#4a6491', owner: 1, right: 'own', origin: '', count: 2, shares: [], source: null, moved: null, ...more,
})

describe('the accounts nexfolk takes contacts from', () => {
  it('names a moved book with its account, and when it was fetched from last', () => {
    const moved = book({
      moved: { kind: 'icloud', user: 'ruth@example.org', url: 'https://contacts.icloud.com/', href: 'https://contacts.icloud.com/1/card/', at: '2026-11-24T18:00:00Z', pulled_at: '2026-11-26T09:30:00Z', returned_at: null },
    })
    const [q] = quellenVon([buchVon(moved, 1)])
    expect(q).toMatchObject({ id: 'b1', art: 'icloud', konto: 'ruth@example.org', modus: 'umgezogen', buch: 'b1', besitzer: 1 })
    expect(q.text).toMatch(/^am .+ · zuletzt Neues geholt /)
  })

  it('names a book read along, and leaves out a book of nexfolk alone', () => {
    const along = book({ id: 'b2', source: { kind: 'carddav', write: true, user: 'u', last_sync_at: null, error: '' } })
    const own = book({ id: 'b3', name: 'Familie' })
    expect(quellenVon([buchVon(along, 1), buchVon(own, 1)])).toEqual([
      { id: 'b2', art: 'carddav', konto: 'u', modus: 'mitlesen', buch: 'b2', text: 'Stand noch nie', besitzer: 1 },
    ])
  })
})
