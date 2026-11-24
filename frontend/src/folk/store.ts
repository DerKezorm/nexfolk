/**
 * The mock-up's state: everything in memory, nothing leaves the browser. A reload starts again from `data.ts`.
 * Components read with `useFolk()` and change through the actions below, each of which calls `changed()`.
 */
import { useSyncExternalStore } from 'react'

import {
  BUECHER, DOPPELTE, ETIKETTEN, GERAETE, KONTAKTE, KONTEN, PAPIERKORB, QUELLEN,
  type Buch, type Etikett, type Geraet, type Kontakt, type KontoId, type Persoenlich, type QuelleKonto,
} from './data'

const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export type Probe = { leer: boolean; konflikt: boolean; googleWeg: boolean; offline: boolean }

export const S = {
  ich: 'sam' as KontoId,
  angemeldet: true,
  buecher: copy(BUECHER) as Buch[],
  etiketten: copy(ETIKETTEN) as Record<KontoId, Etikett[]>,
  kontakte: copy(KONTAKTE) as Kontakt[],
  papierkorb: copy(PAPIERKORB),
  geraete: copy(GERAETE) as Geraet[],
  quellen: copy(QUELLEN) as QuelleKonto[],
  doppelte: copy(DOPPELTE),
  probe: { leer: false, konflikt: false, googleWeg: false, offline: false } as Probe,
  /** Where new contacts go when no address book is open (Befund 3), per account. */
  standardBuch: { sam: 'privat', nora: 'noraprivat', leo: '' } as Record<KontoId, string>,
  erinnern: { tag: true, woche: true, rund: true, tageAuch: true, uhr: '08:00', browser: true, mail: false },
  verbindungen: { nextime: { an: true, buecher: ['familie', 'privat'], alter: true }, nextasks: { an: true }, nexpaper: { an: false }, nexdiary: { an: false } },
  einrichtung: { gesehen: false, schritte: { umzug: true, geteilt: true, handy: true, icloudAus: false } },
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

export const konto = (id: KontoId) => KONTEN[id]
export const vorname = (id: KontoId) => KONTEN[id].name.split(' ')[0]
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
export const etiketten = () => S.etiketten[S.ich]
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

// ---- Actions ----------------------------------------------------------------------------------------------------------

let n = 0
export const neueId = (p: string) => `${p}-${++n}-${Math.random().toString(36).slice(2, 6)}`

export function leererKontakt(buchId: string): Kontakt {
  return {
    id: neueId('k'), buch: buchId, titel: '', vor: '', zweit: '', nach: '', zusatz: '', spitz: '', firma: '', abteilung: '', position: '',
    tel: [{ art: 'handy', nr: '' }], mail: [{ art: 'privat', adr: '' }], adr: [], web: [], geb: '', notiz: '', bez: [], tage: [], konto: null, apps: [],
    pers: { [S.ich]: { ideen: [], etiketten: [], favorit: false } },
  }
}

export function verschieben(ids: string[], ziel: string) {
  for (const id of ids) {
    const k = kontakt(id)
    if (k && recht(buch(k.buch)) !== 'lesen') {
      k.buch = ziel
      delete k.vomHandy
    }
  }
  changed()
}
export function einsortiert(id: string) {
  const k = kontakt(id)
  if (k) delete k.vomHandy
  changed()
}
export function loeschen(ids: string[]) {
  for (const id of ids) {
    const k = kontakt(id)
    if (!k || recht(buch(k.buch)) === 'lesen') continue
    S.kontakte = S.kontakte.filter((x) => x !== k)
    S.papierkorb.unshift({ ...k, geloescht: '24.11.2026', von: S.ich, bleibt: 30 })
    S.doppelte = S.doppelte.filter((d) => d.a !== id && d.b !== id)
  }
  changed()
}
export function etikettSetzen(ids: string[], etikettId: string, an: boolean) {
  for (const id of ids) {
    const k = kontakt(id)
    if (!k) continue
    const p = pers(k)
    p.etiketten = an ? [...new Set([...p.etiketten, etikettId])] : p.etiketten.filter((e) => e !== etikettId)
  }
  changed()
}

export function zusammenfuehren(d: { a: string; b: string }): Kontakt | undefined {
  const a = kontakt(d.a)
  const b = kontakt(d.b)
  if (!a || !b) return
  const schreibA = recht(buch(a.buch)) !== 'lesen'
  const schreibB = recht(buch(b.buch)) !== 'lesen'
  const ziel = schreibB && !schreibA ? b : a
  const weg = ziel === a ? b : a
  const gleich = (x: object, y: object) => JSON.stringify(Object.values(x).slice(1)) === JSON.stringify(Object.values(y).slice(1))
  for (const feld of ['tel', 'mail', 'adr', 'web'] as const) {
    for (const x of weg[feld] as object[]) if (!(ziel[feld] as object[]).some((y) => gleich(x, y))) (ziel[feld] as object[]).push(x)
  }
  if (!ziel.geb && weg.geb) ziel.geb = weg.geb
  const pz = pers(ziel)
  const pw = pers(weg)
  pz.ideen.push(...pw.ideen)
  pz.etiketten = [...new Set([...pz.etiketten, ...pw.etiketten])]
  pz.favorit = pz.favorit || pw.favorit
  if (recht(buch(weg.buch)) !== 'lesen') S.kontakte = S.kontakte.filter((x) => x !== weg)
  S.doppelte = S.doppelte.filter((x) => x !== d)
  if (!doppelteSichtbar().length) S.freigabeNeu = 0
  changed()
  return ziel
}

/** Probe: Sam shares "Freunde und Familie" anew with Nora, and Nora signs in (she has two of them already). */
export function probeTeilen() {
  const b = buch('familie')!
  b.freigaben = [{ konto: 'nora', recht: 'aendern' }]
  S.doppelte = S.doppelte.filter((d) => !['nruth', 'nsophie'].includes(d.b))
  S.doppelte.push({ a: 'ruth', b: 'nruth', grund: 'Gleiche Handynummer 0151 2345 6789' }, { a: 'sophie', b: 'nsophie', grund: 'Gleiche Handynummer 0176 5566 778' })
  S.freigabeNeu = 2
  S.ich = 'nora'
  changed()
}
