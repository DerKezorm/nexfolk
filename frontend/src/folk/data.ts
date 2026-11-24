/** The made-up family Hollis: every name, number and address is invented. */

export type KontoId = 'sam' | 'nora' | 'leo'
export type Konto = { id: number; name: string; kurz: string; farbe: number; mail: string; rolle: 'operator' | 'member' }

export const KONTEN: Record<KontoId, Konto> = {
  sam: { id: 1, name: 'Sam Hollis', kurz: 'S', farbe: 3, mail: '', rolle: 'operator' },
  nora: { id: 2, name: 'Nora Hollis', kurz: 'N', farbe: 1, mail: '', rolle: 'member' },
  leo: { id: 3, name: 'Leo Hollis', kurz: 'L', farbe: 2, mail: '', rolle: 'member' },
}

export type Quelle = 'eigen' | 'icloud' | 'google' | 'carddav'
export type Recht = 'lesen' | 'aendern'
export type Buch = {
  id: string
  name: string
  farbe: string
  besitzer: KontoId
  quelle: Quelle
  /** Read along from a source: the source stays the source, the phone takes it from there. */
  mitlesen?: { konto: string; schreiben: boolean; stand: string }
  herkunft?: string
  freigaben: { konto: KontoId; recht: Recht }[]
}

export type TelArt = 'handy' | 'privat' | 'arbeit' | 'fax-privat' | 'fax-arbeit' | 'pager'
export type PaArt = 'privat' | 'arbeit'
export type Tel = { art: TelArt; nr: string }
export type Mail = { art: PaArt; adr: string }
export type Adr = { art: PaArt; str: string; plz: string; ort: string; region: string; land: string }
export type Web = { art: PaArt; url: string }
export type Bez = { art: string; kontakt: string }
export type Tag = { art: string; datum: string }
export type Idee = { text: string; erledigt: boolean; jahr?: number }
export type Persoenlich = { ideen: Idee[]; etiketten: string[]; favorit: boolean }
export type AppLink = { app: 'nextime' | 'nextasks' | 'nexmail' | 'nexpaper'; text: string; zusatz: string; rechts: string }

export type Kontakt = {
  id: string
  buch: string
  titel: string
  vor: string
  zweit: string
  nach: string
  zusatz: string
  spitz: string
  firma: string
  abteilung: string
  position: string
  tel: Tel[]
  mail: Mail[]
  adr: Adr[]
  web: Web[]
  /** "YYYY-MM-DD", or "--MM-DD" without a year. */
  geb: string
  notiz: string
  /** Only in nexfolk, shared with everyone who sees the address book. */
  bez: Bez[]
  tage: Tag[]
  konto: KontoId | null
  apps: AppLink[]
  /** Only for one account: gift ideas, labels, favourite. */
  pers: Partial<Record<KontoId, Persoenlich>>
  geaendert?: { von: KontoId; am: string }
  /** Made on a phone and not sorted yet ("Neu vom Handy"). */
  vomHandy?: { geraet: string; am: string }
}

export type Etikett = { id: string; name: string; farbe: string }

export type Geraet = { id: string; name: string; art: 'iphone' | 'ipad' | 'mac' | 'android' | 'thunderbird' | 'outlook' | 'andere'; buecher: string[]; zuletzt: string; besitzer: KontoId }
export type QuelleKonto = { id: string; art: 'icloud' | 'google' | 'carddav'; konto: string; modus: 'umgezogen' | 'mitlesen'; buch: string; text: string; besitzer: KontoId; neu?: number }

// The real app starts empty: everything below comes from the server (from stage 2 on).
export const BUECHER: Buch[] = []
export const ETIKETTEN: Record<KontoId, Etikett[]> = { sam: [], nora: [], leo: [] }
export const KONTAKTE: Kontakt[] = []
export const PAPIERKORB: (Kontakt & { geloescht: string; von: KontoId; bleibt: number })[] = []
export const GERAETE: Geraet[] = []
export const QUELLEN: QuelleKonto[] = []
export const DOPPELTE: { a: string; b: string; grund: string }[] = []
