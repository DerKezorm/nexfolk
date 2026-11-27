/**
 * The state of the contact pages: what the server sent last (`laden`), held in memory for the pages. Components read
 * with `useFolk()`; every change goes to the server through the actions below, which load anew afterwards.
 */
import { useSyncExternalStore } from 'react'

import { problemText } from '../lib/errors'
import { buchVon, etikettVon, felderVon, folkApi, gemeinsamVon, kontaktVon, kontoVon, persVon, RECHT_OUT } from './api'
import {
  KONTEN,
  type Buch, type Etikett, type Geraet, type Kontakt, type KontoId, type Persoenlich, type QuelleKonto, type Recht,
} from './data'
import { notiz } from './host'

export type Probe = { leer: boolean; konflikt: boolean; googleWeg: boolean; offline: boolean }
export type Geloescht = Kontakt & { geloescht: string; von: KontoId; bleibt: number }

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
  probe: { leer: false, konflikt: false, googleWeg: false, offline: false } as Probe,
  /** Where new contacts go when no address book is open, per account. */
  standardBuch: {} as Record<KontoId, string>,
  erinnern: { tag: true, woche: true, rund: true, tageAuch: true, uhr: '08:00', browser: true, mail: false },
  verbindungen: { nextime: { an: false, buecher: [] as string[], alter: true }, nextasks: { an: false }, nexpaper: { an: false }, nexdiary: { an: false } },
  einrichtung: { gesehen: false, schritte: { umzug: false, geteilt: false, handy: false, icloudAus: false } },
  freigabeNeu: 0,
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

export const konto = (id: KontoId) => KONTEN[id] ?? { id, name: 'Unbekannt', kurz: '?', farbe: 0, mail: '', rolle: 'member' as const }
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

// ---- Names ----------------------------------------------------------------------------------------------------------

export const hatPerson = (k: Kontakt) => Boolean(k.vor || k.nach)
export function anzeigeName(k: Kontakt, voll = false): string {
  if (!hatPerson(k)) return k.firma || 'Ohne Namen'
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
export const sortiert = (ks: Kontakt[]) => [...ks].sort((a, b) => sortName(a).localeCompare(sortName(b), 'de'))
export function suche(q: string): Kontakt[] {
  const w = norm(q).split(/\s+/).filter(Boolean)
  if (!w.length) return []
  return sortiert(
    kontakteSichtbar().filter((k) => {
      const text = norm(
        [anzeigeName(k, true), k.spitz, k.firma, k.position, ...k.tel.map((t) => t.nr.replace(/\s/g, '') + ' ' + t.nr), ...k.mail.map((m) => m.adr), ...k.adr.map((a) => `${a.str} ${a.plz} ${a.ort}`), k.notiz, ...pers(k).etiketten.map((e) => etikett(e)?.name ?? '')].join(' | '),
      )
      return w.every((x) => text.includes(x))
    }),
  )
}

// ---- Days -----------------------------------------------------------------------------------------------------------

export const JETZT = new Date()
export const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
export const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export type Datum = { jahr: number | null; monat: number; tag: number }
export function datumLesen(g: string): Datum | null {
  const m = /^(\d{4}|-)-(\d{2})-(\d{2})$/.exec(g.replace(/^--/, '--'))
  if (!m) return null
  return { jahr: m[1] === '-' ? null : Number(m[1]), monat: Number(m[2]) - 1, tag: Number(m[3]) }
}
const tagAnfang = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export function naechster(d: Datum): Date {
  const heute = tagAnfang(JETZT)
  let x = new Date(heute.getFullYear(), d.monat, d.tag)
  if (x < heute) x = new Date(heute.getFullYear() + 1, d.monat, d.tag)
  return x
}
export const tageBis = (d: Date) => Math.round((tagAnfang(d).getTime() - tagAnfang(JETZT).getTime()) / 86400000)
export const datumText = (d: Datum, mitJahr = true) => `${d.tag}. ${MON[d.monat]}${mitJahr && d.jahr ? ' ' + d.jahr : ''}`
export const abstand = (n: number) => (n === 0 ? 'heute' : n === 1 ? 'morgen' : `in ${n} Tagen`)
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
  if (f.art === 'buch') return buch(f.id)?.name ?? 'Adressbuch'
  if (f.art === 'etikett') return etikett(f.id)?.name ?? 'Etikett'
  if (f.art === 'fav') return 'Favoriten'
  if (f.art === 'neu') return 'Neu vom Handy'
  return 'Alle Kontakte'
}
export const zaehle = (f: Filter) => kontakteSichtbar().filter((k) => passt(k, f)).length
export const doppelteSichtbar = () => {
  const ids = new Set(kontakteSichtbar().map((k) => k.id))
  return S.doppelte.filter((d) => ids.has(d.a) && ids.has(d.b))
}
export const neuVomHandy = () => kontakteSichtbar().filter((k) => passt(k, { art: 'neu' }))

// ---- Loading ----------------------------------------------------------------------------------------------------------

let laufend: Promise<void> | null = null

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
      S.doppelte = st.duplicates.map((d) => ({ a: d.a, b: d.b, grund: d.reason }))
      S.probe.leer = S.kontakte.length === 0
      S.einrichtung.schritte.geteilt = S.buecher.some((b) => b.besitzer === st.me && b.freigaben.length > 0)
      S.geladen = true
    } finally {
      laufend = null
      changed()
    }
  })()
  return laufend
}

/** Signed out: nothing of the account stays in memory for the next one. */
export function vergessen() {
  Object.assign(S, { ich: 0, geladen: false, buecher: [], etiketten: {}, kontakte: [], papierkorb: [], standardBuch: {} })
  for (const id of Object.keys(KONTEN)) delete KONTEN[Number(id)]
  changed()
}

/** The accounts nexfolk takes contacts from, one row per book: moved (with when, and when last fetched or sent back)
 * or read along. */
export function quellenVon(buecher: Buch[]): QuelleKonto[] {
  return buecher.flatMap((b): QuelleKonto[] => {
    if (b.umzug) {
      const text = [`am ${b.umzug.am}`, b.umzug.geholt && `zuletzt Neues geholt ${b.umzug.geholt}`, b.umzug.zurueck && `zurückgeschickt ${b.umzug.zurueck}`].filter(Boolean).join(' · ')
      return [{ id: b.id, art: b.umzug.art, konto: b.umzug.konto, modus: 'umgezogen', buch: b.id, text, besitzer: b.besitzer }]
    }
    if (b.mitlesen && (b.quelle === 'icloud' || b.quelle === 'carddav'))
      return [{ id: b.id, art: b.quelle, konto: b.mitlesen.konto, modus: 'mitlesen', buch: b.id, text: `Stand ${b.mitlesen.stand}`, besitzer: b.besitzer }]
    return []
  })
}

/** A change on the server, then everything anew; a refusal shows its reason. */
async function tun<T>(schritt: () => Promise<T>, gut?: string): Promise<T | undefined> {
  try {
    const out = await schritt()
    await laden()
    if (gut) notiz(gut)
    return out
  } catch (fehler) {
    notiz(problemText(fehler))
    await laden().catch(() => undefined)
    return undefined
  }
}

// ---- Actions ----------------------------------------------------------------------------------------------------------

let n = 0
export const neueId = (p: string) => `${p}-${++n}-${Math.random().toString(36).slice(2, 6)}`

export function leererKontakt(buchId: string): Kontakt {
  return {
    id: '', buch: buchId, titel: '', vor: '', zweit: '', nach: '', zusatz: '', spitz: '', firma: '', abteilung: '', position: '',
    tel: [{ art: 'handy', nr: '' }], mail: [{ art: 'privat', adr: '' }], adr: [], web: [], geb: '', notiz: '', bez: [], tage: [], konto: null, apps: [],
    pers: { [S.ich]: { ideen: [], etiketten: [], favorit: false } },
  }
}

/** A new contact, or the changes of one. Answers the contact as the server has it, `'konflikt'` when somebody changed
 * it in the meantime, or nothing when the server refused (its reason shows as a notice). */
export async function kontaktSichern(k: Kontakt, orig?: Kontakt, trotz = false): Promise<Kontakt | 'konflikt' | undefined> {
  try {
    let antwort
    if (!orig) {
      antwort = await folkApi.create({ book: k.buch, fields: felderVon(k), ...gemeinsamVon(k), personal: persVon(k, S.ich) })
    } else {
      const darf = recht(buch(orig.buch)) !== 'lesen'
      const body = darf
        ? { fields: felderVon(k), ...gemeinsamVon(k), personal: persVon(k, S.ich), ...(k.buch !== orig.buch ? { book: k.buch } : {}) }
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
export async function fotoSetzen(id: string, bild: Blob | null): Promise<boolean> {
  try {
    if (bild) await folkApi.setPhoto(id, bild)
    else await folkApi.removePhoto(id)
    await laden()
    return true
  } catch (fehler) {
    notiz(problemText(fehler))
    return false
  }
}

export const verschieben = (ids: string[], ziel: string) => tun(() => folkApi.move(ids, ziel))
export const einsortiert = (id: string) => tun(() => folkApi.sorted(id))
export const loeschen = (ids: string[]) => tun(() => folkApi.remove(ids))
export const etikettSetzen = (ids: string[], etikettId: string, an: boolean) => tun(() => folkApi.label(ids, etikettId, an))

export const buchAnlegen = (name: string, farbe: string) => tun(async () => (await folkApi.createBook(name, farbe)).id)
export const buchAendern = (id: string, name: string, farbe: string) => tun(() => folkApi.updateBook(id, { name, color: farbe }))
export const buchLoeschen = (id: string) => tun(() => folkApi.deleteBook(id))
export const freigabeSetzen = (b: Buch, konto: KontoId, r: Recht) => tun(() => folkApi.share(b.id, konto, RECHT_OUT(r)))
export const freigabeWeg = (b: Buch, konto: KontoId) => tun(() => folkApi.unshare(b.id, konto))
export const zurueckschreiben = (b: Buch, an: boolean) => tun(() => folkApi.sourceWrite(b.id, an))
export const abgleichen = (b: Buch) => tun(() => folkApi.sourceSync(b.id))
export const standardSetzen = (id: string) => tun(() => folkApi.defaultBook(id))

export const etikettAnlegen = (name: string, farbe: string) => tun(async () => (await folkApi.createLabel(name, farbe)).id)
export const etikettAendern = (id: string, name: string, farbe: string) => tun(() => folkApi.updateLabel(id, { name, color: farbe }))
export const etikettLoeschen = (id: string) => tun(() => folkApi.deleteLabel(id))

export async function papierkorbLaden() {
  try {
    const t = await folkApi.trash()
    S.papierkorb = t.contacts.map((c) => {
      const tage = c.purge_at ? Math.max(0, Math.ceil((new Date(c.purge_at).getTime() - Date.now()) / 86400000)) : t.days
      const am = c.deleted_at ? new Date(c.deleted_at) : new Date()
      const geloescht = `${String(am.getDate()).padStart(2, '0')}.${String(am.getMonth() + 1).padStart(2, '0')}.${am.getFullYear()}`
      return { ...kontaktVon(c, S.ich), geloescht, von: c.deleted_by ?? S.ich, bleibt: tage }
    })
  } catch (fehler) {
    notiz(problemText(fehler))
  }
  changed()
}
export const wiederherstellen = (id: string) => tun(async () => { await folkApi.restore(id); await papierkorbLaden() })
export const endgueltig = (id: string) => tun(async () => { await folkApi.purge(id); await papierkorbLaden() })
export const leeren = () => tun(async () => { await folkApi.empty(); await papierkorbLaden() })

/** Two contacts that are one person: the one in a book the account may change stays, the other goes into it. */
export async function zusammenfuehren(d: { a: string; b: string }): Promise<Kontakt | undefined> {
  const a = kontakt(d.a)
  const b = kontakt(d.b)
  if (!a || !b) return undefined
  const ziel = recht(buch(b.buch)) !== 'lesen' && recht(buch(a.buch)) === 'lesen' ? b : a
  const weg = ziel === a ? b : a
  const ok = await tun(() => folkApi.merge(ziel.id, weg.id))
  return ok ? kontakt(ziel.id) : undefined
}

/** Two contacts that are two people: not offered again. */
export const verschiedene = (d: { a: string; b: string }) => tun(() => folkApi.dismiss(d.a, d.b))

export type { Persoenlich }
