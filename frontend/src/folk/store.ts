/**
 * The state of the contact pages: what the server sent last (`laden`), held in memory for the pages. Components read
 * with `useFolk()`; every change goes to the server through the actions below, which load anew afterwards.
 */
import i18n from 'i18next'
import { useSyncExternalStore } from 'react'

import { problemText } from '../lib/errors'
import { formatDay } from '../vendor/nexui'
import type { Ausschnitt } from './ausschnitt'
import { buchVon, etikettVon, felderVon, folkApi, gemeinsamVon, kontaktVon, kontoVon, persVon, type ApiView } from './api'
import {
  KONTEN,
  type Buch, type Etikett, type Geraet, type Kontakt, type KontoId, type Persoenlich, type QuelleKonto,
} from './data'
import { notiz } from './host'
import { telefonText } from './telefon'

export type Probe = { leer: boolean; offline: boolean }
export type Geloescht = Kontakt & { geloescht: string; von: KontoId; bleibt: number }

/** The columns the table may show after the name, in their fixed order (the server's words). */
export const SPALTEN = ['org', 'department', 'title', 'phone', 'email', 'city', 'birthday', 'book', 'labels', 'note', 'updated'] as const
export type Spalte = (typeof SPALTEN)[number]
/** The list or the table on a wide screen, and the table's columns: remembered per account on the server. */
export type Ansicht = { modus: 'list' | 'table'; spalten: Spalte[] }
export const ANSICHT_START: Ansicht = { modus: 'list', spalten: ['org', 'phone', 'email', 'book'] }
/** What the server sent, with what this page does not know left out (a server of before sends nothing). */
export function ansichtVon(v: ApiView | undefined): Ansicht {
  if (!v) return { ...ANSICHT_START, spalten: [...ANSICHT_START.spalten] }
  return { modus: v.mode === 'table' ? 'table' : 'list', spalten: SPALTEN.filter((s) => v.columns.includes(s)) }
}

export const S = {
  ich: 0 as KontoId,
  geladen: false,
  angemeldet: true,
  buecher: [] as Buch[],
  etiketten: {} as Record<KontoId, Etikett[]>,
  kontakte: [] as Kontakt[],
  papierkorb: [] as Geloescht[],
  geraete: [] as Geraet[],
  quellen: [] as QuelleKonto[],
  doppelte: [] as { a: string; b: string; grund: string }[],
  /** Left from the mock-up's probe menu; only `leer` still changes (no contact yet). */
  probe: { leer: false, offline: false } as Probe,
  /** Where new contacts go when no address book is open, per account. */
  standardBuch: {} as Record<KontoId, string>,
  /** Whether nextime takes the birthdays through its connection (the server's word, N10), with the age in the title. */
  nextime: { an: false, alter: true },
  /** The first steps: hidden from the sidebar, and the last step ticked by hand (on this page only, until a reload). */
  einrichtung: { gesehen: false, icloudAus: false },
  ansicht: { ...ANSICHT_START } as Ansicht,
  version: 0,
}

const listeners = new Set<() => void>()
export function changed() {
  S.version++
  listeners.forEach((listener) => listener())
}
export function useFolk() {
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => S.version,
  )
  return S
}

// ---- Accounts and rights ---------------------------------------------------------------------------------------------

export const konto = (id: KontoId) => KONTEN[id] ?? { id, name: i18n.t('folk.store.unknown'), kurz: '?', farbe: 0, mail: '', rolle: 'member' as const }
export const vorname = (id: KontoId) => konto(id).name.split(' ')[0]
export const buch = (id: string) => S.buecher.find((b) => b.id === id)
export const sichtbar = (b: Buch) => b.besitzer === S.ich || b.freigaben.some((f) => f.konto === S.ich)
export const meineBuecher = () => S.buecher.filter(sichtbar)
export const eigeneBuecher = () => meineBuecher().filter((b) => !b.mitlesen)
export const mitgeleseneBuecher = () => meineBuecher().filter((b) => b.mitlesen)
export function recht(b: Buch | undefined): 'eigen' | 'aendern' | 'lesen' {
  if (!b) return 'lesen'
  if (b.besitzer === S.ich) return b.mitlesen && !b.mitlesen.schreiben ? 'lesen' : 'eigen'
  return b.freigaben.find((f) => f.konto === S.ich)?.recht ?? 'lesen'
}
export const darfAendern = (k: Kontakt) => !S.probe.offline && recht(buch(k.buch)) !== 'lesen'
export const schreibbareBuecher = () => meineBuecher().filter((b) => recht(b) !== 'lesen')
export const kontakt = (id: string) => S.kontakte.find((k) => k.id === id)
export function kontakteSichtbar(): Kontakt[] {
  if (S.probe.leer) return []
  const ids = new Set(meineBuecher().map((b) => b.id))
  return S.kontakte.filter((k) => ids.has(k.buch))
}
export function pers(k: Kontakt): Persoenlich {
  return (k.pers[S.ich] ??= { ideen: [], etiketten: [], favorit: false })
}
export const etiketten = () => (S.etiketten[S.ich] ??= [])
export const etikett = (id: string) => etiketten().find((e) => e.id === id)
export const QUELL_NAME: Record<string, string> = { icloud: 'iCloud', google: 'Google', carddav: 'CardDAV' }
export const quellName = (b: Buch | undefined) => (b ? QUELL_NAME[b.quelle] ?? 'nexfolk' : '')

// The stored kinds of numbers and addresses stay as they are; only their labels (`folk.view.kind.…`) are spoken in the
// set language, the same in the contact and in the table.
const ART: Record<string, string> = { handy: 'mobile', privat: 'home', arbeit: 'work', 'fax-privat': 'homeFax', 'fax-arbeit': 'workFax', pager: 'pager' }
export const artText = (art: string) => (ART[art] ? i18n.t(`folk.view.kind.${ART[art]}`) : art)

// ---- Names ----------------------------------------------------------------------------------------------------------

export const hatPerson = (k: Kontakt) => Boolean(k.vor || k.nach)
export function anzeigeName(k: Kontakt, voll = false): string {
  if (!hatPerson(k)) return k.firma || i18n.t('folk.store.noName')
  return [voll ? k.titel : '', k.vor, voll ? k.zweit : '', k.nach, voll ? k.zusatz : ''].filter(Boolean).join(' ')
}
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss')
export function sortName(k: Kontakt): string {
  if (!hatPerson(k)) return norm(k.firma)
  return norm(`${k.nach || k.vor} ${k.vor}`)
}
export function kuerzel(k: Kontakt): string {
  if (hatPerson(k)) return ((k.vor[0] ?? '') + (k.nach[0] ?? '')).toUpperCase() || '?'
  const w = k.firma.split(/\s+/).filter((x) => /^[A-Za-zÄÖÜäöü]/.test(x))
  return ((w[0]?.[0] ?? '?') + (w[1]?.[0] ?? '')).toUpperCase()
}
export function farbIdx(id: string): number {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 997
  return h % 6
}
export const sortiert = (ks: Kontakt[]) => [...ks].sort((a, b) => sortName(a).localeCompare(sortName(b), i18n.language))
export function suche(q: string): Kontakt[] {
  const w = norm(q).split(/\s+/).filter(Boolean)
  if (!w.length) return []
  return sortiert(
    kontakteSichtbar().filter((k) => {
      const text = norm(
        [anzeigeName(k, true), k.spitz, k.firma, k.position, ...k.tel.map((t) => t.nr.replace(/\s/g, '') + ' ' + t.nr + ' ' + telefonText(t.nr) + ' ' + telefonText(t.nr).replace(/\s/g, '')), ...k.mail.map((m) => m.adr), ...k.adr.map((a) => `${a.str} ${a.plz} ${a.ort}`), k.notiz, ...pers(k).etiketten.map((e) => etikett(e)?.name ?? '')].join(' | '),
      )
      return w.every((x) => text.includes(x))
    }),
  )
}

// ---- Days -----------------------------------------------------------------------------------------------------------

export const JETZT = new Date()

/** The page's language as the browser formats dates; English as the ui kit has it (day before month). */
function ort(): string {
  const language = i18n.language || 'en'
  return language === 'en' ? 'en-GB' : language
}
function datumIn(d: Date, form: Intl.DateTimeFormatOptions): string {
  try {
    return d.toLocaleDateString(ort(), form)
  } catch {
    return d.toLocaleDateString('en-GB', form)
  }
}
/** The name of a month (0 to 11) in the page's language: "März", "March". */
export const monatName = (monat: number) => datumIn(new Date(2000, monat, 1), { month: 'long' })
/** A short weekday (0 is Sunday) in the page's language, without a closing dot: "So", "Sun". */
export const wochentag = (tag: number) => datumIn(new Date(2000, 0, 2 + tag), { weekday: 'short' }).replace(/\.$/, '')
export type Datum = { jahr: number | null; monat: number; tag: number }
export function datumLesen(g: string): Datum | null {
  const m = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(g.replace(/^--/, '--'))
  if (!m) return null
  return { jahr: m[1] === '-' ? null : Number(m[1]), monat: Number(m[2]) - 1, tag: Number(m[3]) }
}
export type GebTeile = { tag: string; monat: string; jahr: string; ohneJahr: boolean }

/** The stored birthday from its three parts: `YYYY-MM-DD`, `--MM-DD` without a year, '' when all is empty. */
export function gebAus(x: GebTeile): { geb: string } | { fehler: 'incomplete' | 'year' | 'invalid' } {
  const jahr = x.ohneJahr ? '' : x.jahr
  if (!x.tag && !x.monat && !jahr) return { geb: '' }
  if (!x.tag || !x.monat) return { fehler: 'incomplete' }
  if (!x.ohneJahr && !/^\d{4}$/.test(jahr)) return { fehler: 'year' }
  const tag = Number(x.tag)
  const monat = Number(x.monat)
  const j = x.ohneJahr ? 2000 : Number(jahr) // 2000 is a leap year: the 29th of February stays possible without a year
  const d = new Date(j, monat - 1, tag)
  if (tag < 1 || d.getMonth() !== monat - 1 || d.getDate() !== tag) return { fehler: 'invalid' }
  const mt = `${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`
  return { geb: x.ohneJahr ? `--${mt}` : `${jahr}-${mt}` }
}

const tagAnfang = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export function naechster(d: Datum): Date {
  const heute = tagAnfang(JETZT)
  let x = new Date(heute.getFullYear(), d.monat, d.tag)
  if (x < heute) x = new Date(heute.getFullYear() + 1, d.monat, d.tag)
  return x
}
export const tageBis = (d: Date) => Math.round((tagAnfang(d).getTime() - tagAnfang(JETZT).getTime()) / 86400000)
/** "24. November 2026" or "24 November 2026"; without the year when there is none (a leap year holds the 29th). */
export const datumText = (d: Datum, mitJahr = true) =>
  mitJahr && d.jahr
    ? datumIn(new Date(d.jahr, d.monat, d.tag), { day: 'numeric', month: 'long', year: 'numeric' })
    : datumIn(new Date(2000, d.monat, d.tag), { day: 'numeric', month: 'long' })
export const abstand = (n: number) => (n === 0 ? i18n.t('folk.store.today') : n === 1 ? i18n.t('folk.store.tomorrow') : i18n.t('folk.store.inDays', { count: n }))
export function alterAm(d: Datum): number | null {
  return d.jahr ? naechster(d).getFullYear() - d.jahr : null
}

// ---- Collections ------------------------------------------------------------------------------------------------------

export type Filter = { art: 'alle' } | { art: 'fav' } | { art: 'buch'; id: string } | { art: 'etikett'; id: string } | { art: 'neu' }
export function filterVon(pfad: string): Filter {
  const m = /^\/(buch|etikett)\/([^/]+)/.exec(pfad)
  if (m) return { art: m[1] as 'buch' | 'etikett', id: decodeURIComponent(m[2]) }
  if (pfad.startsWith('/favoriten')) return { art: 'fav' }
  if (pfad.startsWith('/neu')) return { art: 'neu' }
  return { art: 'alle' }
}
export function filterPfad(f: Filter): string {
  if (f.art === 'buch') return `/buch/${f.id}`
  if (f.art === 'etikett') return `/etikett/${f.id}`
  if (f.art === 'fav') return '/favoriten'
  if (f.art === 'neu') return '/neu'
  return '/'
}
export function passt(k: Kontakt, f: Filter): boolean {
  if (f.art === 'fav') return pers(k).favorit
  if (f.art === 'buch') return k.buch === f.id
  if (f.art === 'etikett') return pers(k).etiketten.includes(f.id)
  if (f.art === 'neu') return Boolean(k.vomHandy) && recht(buch(k.buch)) !== 'lesen'
  return true
}
export function filterName(f: Filter): string {
  if (f.art === 'buch') return buch(f.id)?.name ?? i18n.t('folk.store.filter.book')
  if (f.art === 'etikett') return etikett(f.id)?.name ?? i18n.t('folk.store.filter.label')
  if (f.art === 'fav') return i18n.t('folk.store.filter.favourites')
  if (f.art === 'neu') return i18n.t('folk.store.filter.newFromPhone')
  return i18n.t('folk.store.filter.all')
}
export const zaehle = (f: Filter) => kontakteSichtbar().filter((k) => passt(k, f)).length
export const doppelteSichtbar = () => {
  const ids = new Set(kontakteSichtbar().map((k) => k.id))
  return S.doppelte.filter((d) => ids.has(d.a) && ids.has(d.b))
}
export const neuVomHandy = () => kontakteSichtbar().filter((k) => passt(k, { art: 'neu' }))

// ---- Loading ----------------------------------------------------------------------------------------------------------

let laufend: Promise<void> | null = null
/** Choices of the list's look sent and not yet answered (`ansichtSetzen`): a load in the meantime keeps them. */
let ansichtUnterwegs = 0
/** The trash was asked for once: a change of the language asks again. */
let papierkorbGeladen = false

/** Everything anew from the server; one load at a time, a second call waits for the running one. */
export function laden(): Promise<void> {
  laufend ??= (async () => {
    try {
      const st = await folkApi.state()
      S.ich = st.me
      for (const id of Object.keys(KONTEN)) delete KONTEN[Number(id)]
      st.people.forEach((p, i) => (KONTEN[p.id] = kontoVon(p, i)))
      S.buecher = st.books.map((b) => buchVon(b, st.me))
      S.quellen = quellenVon(S.buecher)
      S.etiketten = { [st.me]: st.labels.map(etikettVon) }
      S.kontakte = st.contacts.map((c) => kontaktVon(c, st.me))
      S.standardBuch = { [st.me]: st.default_book }
      S.doppelte = st.duplicates.map((d) => ({ a: d.a, b: d.b, grund: grundText(d) }))
      // A choice of this page still on its way to the server stays as chosen.
      if (!ansichtUnterwegs) S.ansicht = ansichtVon(st.view)
      S.nextime = { an: Boolean(st.nextime?.connected), alter: st.nextime?.age ?? true }
      S.probe.leer = S.kontakte.length === 0
      S.geladen = true
    } finally {
      laufend = null
      changed()
    }
  })()
  return laufend
}

/** Why two contacts look alike, in the page's language: the server names the kind ("number", "mail", "name") and what
 * they share; a server of before sent only its German sentence, shown as it is. */
export function grundText(d: { reason: string; kind?: string; value?: string }): string {
  if (d.kind === 'number') return i18n.t('folk.store.reason.sameNumber', { value: d.value ?? '' })
  if (d.kind === 'mail') return i18n.t('folk.store.reason.sameMail', { value: d.value ?? '' })
  if (d.kind === 'name') return i18n.t('folk.store.reason.sameName')
  return d.reason
}

// The texts laid into the state while loading (moments, "never", the reasons of duplicates) follow a change of the
// language: what was loaded is loaded anew, after a load that is running.
i18n.on('languageChanged', () => {
  const nochmal = () => void laden().catch(() => undefined)
  if (S.geladen) {
    if (laufend) void laufend.then(nochmal, nochmal)
    else nochmal()
  } else changed()
  if (papierkorbGeladen) void papierkorbLaden()
})

/** What other parts of the page keep of the account (the devices' overview), dropped on signing out. */
const beimAbmelden: (() => void)[] = []
export const beimVergessen = (weg: () => void) => void beimAbmelden.push(weg)

/** Signed out: nothing of the account stays in memory for the next one. */
export function vergessen() {
  papierkorbGeladen = false
  Object.assign(S, { ich: 0, geladen: false, buecher: [], etiketten: {}, kontakte: [], papierkorb: [], standardBuch: {}, geraete: [], quellen: [], doppelte: [], ansicht: ansichtVon(undefined), nextime: { an: false, alter: true } })
  for (const weg of beimAbmelden) weg()
  for (const id of Object.keys(KONTEN)) delete KONTEN[Number(id)]
  changed()
}

/** The accounts nexfolk takes contacts from, one row per book: moved (with when, and when last fetched or sent back)
 * or read along. */
export function quellenVon(buecher: Buch[]): QuelleKonto[] {
  return buecher.flatMap((b): QuelleKonto[] => {
    if (b.umzug) {
      const text = [
        i18n.t('folk.store.source.movedAt', { when: b.umzug.am }),
        b.umzug.geholt && i18n.t('folk.store.source.pulled', { when: b.umzug.geholt }),
        b.umzug.zurueck && i18n.t('folk.store.source.returned', { when: b.umzug.zurueck }),
      ].filter(Boolean).join(' · ')
      return [{ id: b.id, art: b.umzug.art, konto: b.umzug.konto, modus: 'umgezogen', buch: b.id, text, besitzer: b.besitzer }]
    }
    if (b.mitlesen && (b.quelle === 'icloud' || b.quelle === 'google' || b.quelle === 'carddav'))
      return [{ id: b.id, art: b.quelle, konto: b.mitlesen.konto, modus: 'mitlesen', buch: b.id, text: i18n.t('folk.store.source.synced', { when: b.mitlesen.stand }), besitzer: b.besitzer }]
    return []
  })
}

/** What an action answers when it went through: the server's answer, or `true` for a step that answers nothing (a
 * 204). Only a refusal answers `undefined`, so a caller can always tell the two apart. */
export type Erfolg<T> = [T] extends [void] ? true : T

/** A change on the server, then everything anew; a refusal shows its reason and answers `undefined`. */
async function tun<T>(schritt: () => Promise<T>, gut?: string): Promise<Erfolg<T> | undefined> {
  try {
    const out = await schritt()
    await laden()
    if (gut) notiz(gut)
    return (out === undefined ? true : out) as Erfolg<T>
  } catch (fehler) {
    notiz(problemText(fehler))
    await laden().catch(() => undefined)
    return undefined
  }
}

/** A change made from a dialog: a refusal is thrown on, for the dialog to show in itself. Once the server took it, a
 * load that fails afterwards only shows a notice, so the dialog still closes and nothing is sent twice. */
async function imDialog<T>(schritt: () => Promise<T>): Promise<T> {
  let out: T
  try {
    out = await schritt()
  } catch (fehler) {
    await laden().catch(() => undefined)
    throw fehler
  }
  await laden().catch((fehler: unknown) => notiz(problemText(fehler)))
  return out
}

// ---- Actions ----------------------------------------------------------------------------------------------------------

let n = 0
export const neueId = (p: string) => `${p}-${++n}-${Math.random().toString(36).slice(2, 6)}`

export function leererKontakt(buchId: string): Kontakt {
  return {
    id: '', buch: buchId, titel: '', vor: '', zweit: '', nach: '', zusatz: '', spitz: '', firma: '', abteilung: '', position: '',
    tel: [{ art: 'handy', nr: '' }], mail: [{ art: 'privat', adr: '' }], adr: [], web: [], geb: '', notiz: '', bez: [], tage: [], konto: null,
    pers: { [S.ich]: { ideen: [], etiketten: [], favorit: false } },
  }
}

/** A new contact, or the changes of one. Answers the contact as the server has it, `'konflikt'` when somebody changed
 * it in the meantime, or nothing when the server refused (its reason shows as a notice). */
/** Saves a contact; `bezSenden` false leaves its relations as the server has them (they were not touched). */
export async function kontaktSichern(k: Kontakt, orig?: Kontakt, trotz = false, bezSenden = true): Promise<Kontakt | 'konflikt' | undefined> {
  try {
    let antwort
    if (!orig) {
      antwort = await folkApi.create({ book: k.buch, fields: felderVon(k), ...gemeinsamVon(k), personal: persVon(k, S.ich) })
    } else {
      const darf = recht(buch(orig.buch)) !== 'lesen'
      const { relations, ...gemeinsam } = gemeinsamVon(k)
      const body = darf
        ? { fields: felderVon(k), ...gemeinsam, ...(bezSenden ? { relations } : {}), personal: persVon(k, S.ich), ...(k.buch !== orig.buch ? { book: k.buch } : {}) }
        : { personal: persVon(k, S.ich) }
      antwort = await folkApi.update(orig.id, body, trotz ? undefined : orig.etag)
    }
    await laden()
    return kontakt(antwort.id) ?? kontaktVon(antwort, S.ich)
  } catch (fehler) {
    if ((fehler as { code?: string }).code === 'contact_changed') return 'konflikt'
    notiz(problemText(fehler))
    return undefined
  }
}

/** Favourite, labels and gift ideas of one contact: the account's own, allowed in every book it sees. */
export const persoenlichSichern = (k: Kontakt) => tun(() => folkApi.update(k.id, { personal: persVon(k, S.ich) }))

/** A new photo of a contact, or none (`null`). True when the server took it; else its reason shows as a notice. */
export async function fotoSetzen(id: string, bild: Blob | null, ausschnitt?: Ausschnitt): Promise<boolean> {
  try {
    if (bild) await folkApi.setPhoto(id, bild, ausschnitt)
    else await folkApi.removePhoto(id)
    await laden()
    return true
  } catch (fehler) {
    notiz(problemText(fehler))
    return false
  }
}

export const verschieben = (ids: string[], ziel: string) => tun(() => folkApi.move(ids, ziel))
/** Copies into `ziel` (new card, new UID); those already in it the server skips. Also out of a book only read. */
export const kopieren = (ids: string[], ziel: string) => tun(() => folkApi.copy(ids, ziel))
export const einsortiert = (id: string) => tun(() => folkApi.sorted(id))
export const loeschen = (ids: string[]) => tun(() => folkApi.remove(ids))
export const etikettSetzen = (ids: string[], etikettId: string, an: boolean) => tun(() => folkApi.label(ids, etikettId, an))

/** A new address book; answers its id, a refusal is thrown (the dialog shows it). */
export const buchAnlegen = (name: string, farbe: string, icon = '') => imDialog(async () => (await folkApi.createBook(name, farbe, icon)).id)
/** Name, color and symbol of a book; `icon` left out stays as it is. A refusal is thrown (the dialog shows it). */
export const buchAendern = (id: string, name: string, farbe: string, icon?: string) =>
  imDialog(() => folkApi.updateBook(id, { name, color: farbe, ...(icon !== undefined ? { icon } : {}) }))
export const buchLoeschen = (id: string) => tun(() => folkApi.deleteBook(id))
/** Leave a book someone shared with oneself. */
export const verlassen = (b: Buch) => tun(() => folkApi.leave(b.id, S.ich))
export const zurueckschreiben = (b: Buch, an: boolean) => tun(() => folkApi.sourceWrite(b.id, an))
export const abgleichen = (b: Buch) => tun(() => folkApi.sourceSync(b.id))
export const standardSetzen = (id: string) => tun(() => folkApi.defaultBook(id))

export const etikettAnlegen = (name: string, farbe: string) => imDialog(async () => (await folkApi.createLabel(name, farbe)).id)
export const etikettAendern = (id: string, name: string, farbe: string) => imDialog(() => folkApi.updateLabel(id, { name, color: farbe }))
export const etikettLoeschen = (id: string) => tun(() => folkApi.deleteLabel(id))

export async function papierkorbLaden() {
  try {
    const t = await folkApi.trash()
    S.papierkorb = t.contacts.map((c) => {
      const tage = c.purge_at ? Math.max(0, Math.ceil((new Date(c.purge_at).getTime() - Date.now()) / 86400000)) : t.days
      const geloescht = formatDay(c.deleted_at ? new Date(c.deleted_at) : new Date(), i18n.language)
      return { ...kontaktVon(c, S.ich), geloescht, von: c.deleted_by ?? S.ich, bleibt: tage }
    })
    papierkorbGeladen = true
  } catch (fehler) {
    notiz(problemText(fehler))
  }
  changed()
}
export const wiederherstellen = (id: string) => tun(async () => { await folkApi.restore(id); await papierkorbLaden() })
export const endgueltig = (id: string) => tun(async () => { await folkApi.purge(id); await papierkorbLaden() })
export const leeren = () => tun(async () => { await folkApi.empty(); await papierkorbLaden() })

/** Of two contacts that are one person, the one that stays: the one in a book the account may change, else the first. */
export const welcherBleibt = (a: Kontakt, b: Kontakt) => (recht(buch(b.buch)) !== 'lesen' && recht(buch(a.buch)) === 'lesen' ? b : a)

/** Two contacts that are one person: the one in a book the account may change stays, the other goes into it. */
export async function zusammenfuehren(d: { a: string; b: string }): Promise<Kontakt | undefined> {
  const a = kontakt(d.a)
  const b = kontakt(d.b)
  if (!a || !b) return undefined
  const ziel = welcherBleibt(a, b)
  const weg = ziel === a ? b : a
  const ok = await tun(() => folkApi.merge(ziel.id, weg.id))
  return ok ? kontakt(ziel.id) : undefined
}

/** Two contacts that are two people: not offered again. */
export const verschiedene = (d: { a: string; b: string }) => tun(() => folkApi.dismiss(d.a, d.b))

// ---- The look of the list ---------------------------------------------------------------------------------------------

/** List or table, and the table's columns: at once on the page, saved for the account in the background. */
export async function ansichtSetzen(neu: Ansicht): Promise<boolean> {
  S.ansicht = { modus: neu.modus, spalten: SPALTEN.filter((s) => neu.spalten.includes(s)) }
  changed()
  ansichtUnterwegs++
  try {
    await folkApi.setView({ mode: S.ansicht.modus, columns: S.ansicht.spalten })
    return true
  } catch (fehler) {
    notiz(problemText(fehler))
    return false
  } finally {
    ansichtUnterwegs--
  }
}

export type { Persoenlich }
