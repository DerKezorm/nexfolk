/** The shapes the contact pages work with. The server's answers are translated into them in `api.ts`. */

/** An account of this server, by its number. */
export type KontoId = number
export type Konto = { id: number; name: string; kurz: string; farbe: number; mail: string; rolle: 'operator' | 'member' }

/** The accounts of this server, filled from the server (`store.ts`, `laden`). */
export const KONTEN: Record<KontoId, Konto> = {}

export type Quelle = 'eigen' | 'icloud' | 'google' | 'carddav'
export type Recht = 'lesen' | 'aendern'
export type Buch = {
  id: string
  name: string
  farbe: string
  /** A lucide name of the kit's catalogue (ui 1.6.0, `vendor/nexui`); "" shows the book's default look (`BuchMark`). Only in nexfolk. */
  icon: string
  besitzer: KontoId
  quelle: Quelle
  /** Read along from a source: the source stays the source, the phone takes it from there. */
  mitlesen?: { konto: string; schreiben: boolean; stand: string; fehler?: string }
  herkunft?: string
  /** Moved from iCloud, Google or a CardDAV server (only its owner sees it): where "Neue holen" and "Zurück" ask. */
  umzug?: { art: 'icloud' | 'google' | 'carddav'; konto: string; url: string; href: string; am: string; geholt?: string; zurueck?: string; kennwort?: boolean }
  freigaben: { konto: KontoId; recht: Recht }[]
  /** How many contacts the book holds (the server counts them). */
  anzahl?: number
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
  /** Only for one account: gift ideas, labels, favourite. */
  pers: Partial<Record<KontoId, Persoenlich>>
  geaendert?: { von: KontoId; am: string }
  /** Made on a phone and not sorted yet ("Neu vom Handy"). */
  vomHandy?: { geraet: string; am: string }
  /** The server's version of the contact: a change on top of another one is refused. */
  etag?: string
  /** The card has a photo (`/api/contacts/<id>/photo`). */
  foto?: boolean
  /** When the card was changed last, as the server says it (ISO): the table's column "Geändert" sorts by it. */
  stand?: string
}

export type Etikett = { id: string; name: string; farbe: string }

export type Geraet = { id: string; name: string; art: 'iphone' | 'ipad' | 'mac' | 'android' | 'thunderbird' | 'outlook' | 'andere'; buecher: string[]; zuletzt: string; besitzer: KontoId; alle?: boolean; programm?: string }
export type QuelleKonto = { id: string; art: 'icloud' | 'google' | 'carddav'; konto: string; modus: 'umgezogen' | 'mitlesen'; buch: string; text: string; besitzer: KontoId }

// The real app starts empty: everything below comes from the server (from stage 2 on).
export const BUECHER: Buch[] = []
export const ETIKETTEN: Record<KontoId, Etikett[]> = {}
export const KONTAKTE: Kontakt[] = []
export const PAPIERKORB: (Kontakt & { geloescht: string; von: KontoId; bleibt: number })[] = []
export const GERAETE: Geraet[] = []
export const QUELLEN: QuelleKonto[] = []
export const DOPPELTE: { a: string; b: string; grund: string }[] = []
