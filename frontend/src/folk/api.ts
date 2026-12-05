/**
 * The contacts' part of the server's API, and the translation between its English fields and the shapes the pages of
 * the mock-up were built on (`data.ts`).
 */
import i18n from 'i18next'

import { api } from '../api/client'
import { formatDay, formatMoment } from '../vendor/nexui'
import type { Ausschnitt, Bildvorlage } from './ausschnitt'
import type { Adr, Buch, Etikett, Kontakt, Konto, Mail, PaArt, Recht, Tel, TelArt, Web } from './data'

type Kind = 'home' | 'work'
type PhoneKind = 'mobile' | 'home' | 'work' | 'home_fax' | 'work_fax' | 'pager'
export type ApiFields = {
  prefix: string; given: string; middle: string; family: string; suffix: string; nickname: string
  org: string; department: string; title: string
  phones: { kind: PhoneKind; value: string }[]
  emails: { kind: Kind; value: string }[]
  addresses: { kind: Kind; street: string; postcode: string; city: string; region: string; country: string }[]
  urls: { kind: Kind; value: string }[]
  birthday: string; note: string
}
export type ApiContact = {
  id: string; book: string; fields: ApiFields; has_photo: boolean
  relations: { kind: string; contact: string }[]; anniversaries: { kind: string; date: string }[]; account: number | null
  personal: { favorite: boolean; labels: string[]; ideas: { text: string; done: boolean; year: number | null }[] }
  etag: string; updated_at: string; updated_by: number | null; from_device: string
  deleted_at?: string; deleted_by?: number | null; purge_at?: string
}
export type ApiBook = {
  id: string; name: string; color: string; owner: number; right: 'own' | 'read' | 'edit'; origin: string; count: number
  /** A lucide name of the kit's catalogue (ui 1.6.0), "" for the book's default look; a server of before sends none. */
  icon?: string
  shares: { account: number; right: 'read' | 'edit' }[]
  source: { kind: 'icloud' | 'google' | 'carddav'; write: boolean; user: string; last_sync_at: string | null; error: string } | null
  moved?: { kind: 'icloud' | 'google' | 'carddav'; user: string; url: string; href: string; at: string; pulled_at: string | null; returned_at: string | null; password_kept?: boolean } | null
}
export type ApiPerson = { id: number; name: string; display_name: string; has_avatar: boolean; blocked: boolean }
export type ApiState = { me: number; people: ApiPerson[]; books: ApiBook[]; default_book: string; labels: { id: string; name: string; color: string }[]; contacts: ApiContact[]; duplicates: { a: string; b: string; reason: string; kind?: 'number' | 'mail' | 'name'; value?: string }[]; view?: ApiView; nextime?: ApiNextime }
/** Whether a connection with nextime reads the birthdays (Mein Konto › Verbindungen), and whether their titles carry
 * the age; a server of before sends nothing. */
export type ApiNextime = { connected: boolean; age: boolean }
/** How the account is reminded of birthdays (Mein Konto › Benachrichtigungen): which days, at which hour, by mail and
 * in the browser. */
export type ApiReminders = { day: boolean; week: boolean; round: boolean; anniversaries: boolean; hour: string; mail: boolean; push: boolean }
/** The birthday calendar to subscribe to (Mein Konto › Verbindungen › nextime). */
export type ApiFeed = { on: boolean; age: boolean; url: string }
/** The reminders, the calendar, whether the account has a mail address to be reminded at, and the mail of a share. */
export type ApiRemindersState = {
  reminders: ApiReminders
  feed: ApiFeed
  mail: boolean
  /** The mail when somebody shares an address book with the account (teilen 0.1.3): on until switched off. */
  share_mail: boolean
}
/** How the account sees the contacts on a wide screen: the list or the table, and the table's columns. */
export type ApiView = { mode: 'list' | 'table'; columns: string[] }

const TEL_IN: Record<PhoneKind, TelArt> = { mobile: 'handy', home: 'privat', work: 'arbeit', home_fax: 'fax-privat', work_fax: 'fax-arbeit', pager: 'pager' }
const TEL_OUT = Object.fromEntries(Object.entries(TEL_IN).map(([k, v]) => [v, k])) as Record<TelArt, PhoneKind>
const PA_IN = (k: Kind): PaArt => (k === 'work' ? 'arbeit' : 'privat')
const PA_OUT = (a: PaArt): Kind => (a === 'arbeit' ? 'work' : 'home')
/** The level of a share (the names of the shared module teilen since 0.3.0) in the page's words. */
export const RECHT_IN = (r: 'read' | 'edit'): Recht => (r === 'edit' ? 'aendern' : 'lesen')

// A day in the page's language ("24.02.2027", "24/02/2027"); the store loads anew when the language changes.
const tag = (iso: string) => formatDay(iso, i18n.language)

export function kontaktVon(c: ApiContact, ich: number): Kontakt {
  const f = c.fields
  return {
    id: c.id, buch: c.book, titel: f.prefix, vor: f.given, zweit: f.middle, nach: f.family, zusatz: f.suffix, spitz: f.nickname,
    firma: f.org, abteilung: f.department, position: f.title,
    tel: f.phones.map((p): Tel => ({ art: TEL_IN[p.kind], nr: p.value })),
    mail: f.emails.map((e): Mail => ({ art: PA_IN(e.kind), adr: e.value })),
    adr: f.addresses.map((a): Adr => ({ art: PA_IN(a.kind), str: a.street, plz: a.postcode, ort: a.city, region: a.region, land: a.country })),
    web: f.urls.map((u): Web => ({ art: PA_IN(u.kind), url: u.value })),
    geb: f.birthday, notiz: f.note,
    bez: c.relations.map((r) => ({ art: r.kind, kontakt: r.contact })),
    tage: c.anniversaries.map((t) => ({ art: t.kind, datum: t.date })),
    konto: c.account,
    pers: { [ich]: { favorit: c.personal.favorite, etiketten: c.personal.labels, ideen: c.personal.ideas.map((i) => ({ text: i.text, erledigt: i.done, jahr: i.year ?? undefined })) } },
    geaendert: c.updated_by ? { von: c.updated_by, am: tag(c.updated_at) } : undefined,
    vomHandy: c.from_device ? { geraet: c.from_device, am: tag(c.updated_at) } : undefined,
    etag: c.etag, foto: c.has_photo, stand: c.updated_at,
  }
}

/** Whether an address says anything: the server's rule (`_clean_fields`), any of its parts filled. */
export const adrGefuellt = (a: Adr) => [a.str, a.plz, a.ort, a.region, a.land].some((x) => x.trim())

export function felderVon(k: Kontakt): ApiFields {
  return {
    prefix: k.titel, given: k.vor, middle: k.zweit, family: k.nach, suffix: k.zusatz, nickname: k.spitz,
    org: k.firma, department: k.abteilung, title: k.position,
    phones: k.tel.filter((t) => t.nr.trim()).map((t) => ({ kind: TEL_OUT[t.art], value: t.nr.trim() })),
    emails: k.mail.filter((m) => m.adr.trim()).map((m) => ({ kind: PA_OUT(m.art), value: m.adr.trim() })),
    addresses: k.adr.filter(adrGefuellt).map((a) => ({ kind: PA_OUT(a.art), street: a.str, postcode: a.plz, city: a.ort, region: a.region, country: a.land })),
    urls: k.web.filter((w) => w.url.trim()).map((w) => ({ kind: PA_OUT(w.art), value: w.url.trim() })),
    birthday: k.geb, note: k.notiz,
  }
}

export function persVon(k: Kontakt, ich: number) {
  const p = k.pers[ich] ?? { favorit: false, etiketten: [], ideen: [] }
  return { favorite: p.favorit, labels: p.etiketten, ideas: p.ideen.filter((i) => i.text.trim()).map((i) => ({ text: i.text, done: i.erledigt, year: i.jahr ?? null })) }
}

export const gemeinsamVon = (k: Kontakt) => ({
  relations: k.bez.filter((b) => b.kontakt).map((b) => ({ kind: b.art, contact: b.kontakt })),
  anniversaries: k.tage.filter((t) => t.datum).map((t) => ({ kind: t.art, date: t.datum })),
  account: k.konto,
})

// The one form of a moment (ui 1.1.2, E65), in the page's language; the store loads anew when it changes.
const uhrzeit = (iso: string) => formatMoment(iso, i18n.language)

export function buchVon(b: ApiBook, ich: number): Buch {
  return {
    id: b.id, name: b.name, farbe: b.color, icon: b.icon ?? '', besitzer: b.owner, quelle: b.source?.kind ?? 'eigen', herkunft: b.origin || undefined, anzahl: b.count,
    mitlesen: b.source ? { konto: b.source.user, schreiben: b.source.write, stand: b.source.last_sync_at ? uhrzeit(b.source.last_sync_at) : i18n.t('folk.store.never'), fehler: b.source.error } : undefined,
    umzug: b.moved
      ? { art: b.moved.kind, konto: b.moved.user, url: b.moved.url, href: b.moved.href, am: uhrzeit(b.moved.at), geholt: b.moved.pulled_at ? uhrzeit(b.moved.pulled_at) : undefined, zurueck: b.moved.returned_at ? uhrzeit(b.moved.returned_at) : undefined, kennwort: !!b.moved.password_kept }
      : undefined,
    // A book shared with me names only me among its shares: that is my right in it.
    freigaben: b.right === 'own' ? b.shares.map((s) => ({ konto: s.account, recht: RECHT_IN(s.right) })) : [{ konto: ich, recht: RECHT_IN(b.right) }],
  }
}

export function kontoVon(p: ApiPerson, i: number): Konto {
  const name = p.display_name || p.name
  return { id: p.id, name, kurz: name.slice(0, 1).toUpperCase(), farbe: i % 6, mail: '', rolle: 'member' }
}

export const etikettVon = (l: { id: string; name: string; color: string }): Etikett => ({ id: l.id, name: l.name, farbe: l.color })

export const folkApi = {
  state: () => api<ApiState>('/api/folk'),
  reminders: () => api<ApiRemindersState>('/api/folk/reminders'),
  trash: () => api<{ contacts: ApiContact[]; days: number }>('/api/trash'),
  createBook: (name: string, color: string, icon = '') => api<{ id: string }>('/api/books', { method: 'POST', body: { name, color, ...(icon ? { icon } : {}) } }),
  updateBook: (id: string, body: { name?: string; color?: string; icon?: string }) => api<void>(`/api/books/${id}`, { method: 'PATCH', body }),
  deleteBook: (id: string) => api<void>(`/api/books/${id}`, { method: 'DELETE' }),
  /** Leave a book shared with oneself (the module teilen; sharing itself happens in its dialog). */
  leave: (id: string, account: number) => api<void>(`/api/sharing/address_book/${encodeURIComponent(id)}/people/${account}`, { method: 'DELETE' }),
  defaultBook: (book: string) => api<void>('/api/folk/default-book', { method: 'PUT', body: { book } }),
  create: (body: unknown) => api<ApiContact>('/api/contacts', { method: 'POST', body }),
  update: (id: string, body: unknown, etag?: string) => api<ApiContact>(`/api/contacts/${id}`, { method: 'PATCH', body, headers: etag ? { 'If-Match': etag } : {} }),
  sorted: (id: string) => api<void>(`/api/contacts/${id}/sorted`, { method: 'POST' }),
  /** The photo is the square `crop` of the picture (its middle without one); nexfolk keeps the picture to move the square again. */
  setPhoto: (id: string, picture: Blob, crop?: Ausschnitt) =>
    api<ApiContact>(`/api/contacts/${id}/photo`, { method: 'PUT', raw: picture, query: crop ? { x: crop.x, y: crop.y, size: crop.size } : undefined }),
  /** The picture the photo was cut from with its square, or the card's photo itself where a phone put another one in. */
  photoSource: (id: string) => api<Bildvorlage>(`/api/contacts/${id}/photo/source`),
  /** A file chosen, drawn anew as nexfolk keeps it (HEIC too), to choose its square in; nothing is kept. */
  preparePhoto: (picture: Blob) => api<Bildvorlage>('/api/photo/prepare', { method: 'POST', raw: picture }),
  removePhoto: (id: string) => api<ApiContact>(`/api/contacts/${id}/photo`, { method: 'DELETE' }),
  move: (ids: string[], book: string) => api<{ moved: number }>('/api/contacts/move', { method: 'POST', body: { ids, book } }),
  /** Copies with a new id and UID; contacts already in the book are skipped. */
  copy: (ids: string[], book: string) => api<{ copied: number; ids: string[] }>('/api/contacts/copy', { method: 'POST', body: { ids, book } }),
  remove: (ids: string[]) => api<{ deleted: number }>('/api/contacts/delete', { method: 'POST', body: { ids } }),
  label: (ids: string[], label: string, on: boolean) => api<void>('/api/contacts/label', { method: 'POST', body: { ids, label, on } }),
  restore: (id: string) => api<ApiContact>(`/api/trash/${id}/restore`, { method: 'POST' }),
  purge: (id: string) => api<void>(`/api/trash/${id}`, { method: 'DELETE' }),
  empty: () => api<{ deleted: number }>('/api/trash', { method: 'DELETE' }),
  merge: (keep: string, drop: string) => api<ApiContact>('/api/contacts/merge', { method: 'POST', body: { keep, drop } }),
  setView: (view: ApiView) => api<void>('/api/folk/view', { method: 'PUT', body: view }),
  bulk: (body: { ids: string[]; org?: string; department?: string; title?: string }) => api<{ changed: number; skipped: number }>('/api/contacts/bulk', { method: 'POST', body }),
  exportVcf: (ids: string[]) => api<Blob>('/api/contacts/export', { method: 'POST', body: { ids }, blob: true }),
  dismiss: (a: string, b: string) => api<void>('/api/duplicates/dismiss', { method: 'POST', body: { a, b } }),
  sourceWrite: (book: string, write: boolean) => api<void>(`/api/sources/${book}`, { method: 'PATCH', body: { write } }),
  sourceSync: (book: string) => api<{ pushed: number; pulled: number; gone: number; error: string }>(`/api/sources/${book}/sync`, { method: 'POST' }),
  createLabel: (name: string, color: string) => api<{ id: string; name: string; color: string }>('/api/labels', { method: 'POST', body: { name, color } }),
  updateLabel: (id: string, body: { name?: string; color?: string }) => api<void>(`/api/labels/${id}`, { method: 'PATCH', body }),
  deleteLabel: (id: string) => api<void>(`/api/labels/${id}`, { method: 'DELETE' }),
}
