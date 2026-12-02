/** Small pieces of nexfolk's pages, built from nexfolk' look (tokens, `nn-` classes). */
import { BookUser, Cloud, Users } from 'lucide-react'
import { createElement, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { isSymbol, SymbolMark } from '../vendor/nexui'
import { ausschnittLage, type Ausschnitt } from './ausschnitt'
import type { Buch, Kontakt } from './data'
import { farbeZeigen } from './farben'
import { farbIdx, hatPerson, kuerzel, recht, S, vorname } from './store'

/** Beside a column (md and wider) or alone on a phone, as nexfolk' sidebar does it. */
export function useWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const mq = window.matchMedia('(min-width: 768px)')
      mq.addEventListener('change', listener)
      return () => mq.removeEventListener('change', listener)
    },
    () => window.matchMedia('(min-width: 768px)').matches,
  )
}

const AV = [
  ['#f3dcea', '#8a3f70', '#3a2032', '#f0c6e0'],
  ['#d8eef0', '#2d6f77', '#163236', '#bfe6ea'],
  ['#fde5cf', '#9a5214', '#3a2212', '#fed7aa'],
  ['#e3dcf6', '#5f43a3', '#2a2142', '#d9cdfa'],
  ['#d8f0e2', '#2c6e49', '#17301f', '#bde8cd'],
  ['#fbeec2', '#7d600b', '#342a0c', '#f3dd9a'],
]

/** A contact's picture: its photo where the card has one, else initials on a soft color; round for people, square
 * for firms. `bild` shows another picture instead (the editor's choice before saving), `null` none at all. */
export function KontaktBild({ k, size = 34, bild, schnitt }: { k: Kontakt; size?: number; bild?: string | null; schnitt?: { a: Ausschnitt; breite: number; hoehe: number } }) {
  const [lb, lf, db, df] = AV[farbIdx(k.id)]
  const adresse = bild !== undefined ? bild : k.foto && k.id ? `/api/contacts/${encodeURIComponent(k.id)}/photo?v=${encodeURIComponent(k.etag ?? '')}` : null
  const [kaputt, setKaputt] = useState('')
  const zeigen = adresse && kaputt !== adresse
  return (
    <span
      aria-hidden
      className="folk-av inline-flex shrink-0 items-center justify-center overflow-hidden font-bold"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.37), borderRadius: hatPerson(k) ? '50%' : Math.round(size * 0.26), ['--lb' as string]: lb, ['--lf' as string]: lf, ['--db' as string]: db, ['--df' as string]: df }}
    >
      {zeigen && schnitt ? (
        // A photo chosen in the editor: the square chosen in it, as the card will carry it.
        <span className="relative block h-full w-full overflow-hidden">
          <img src={adresse} alt="" className="absolute max-w-none" style={ausschnittLage(schnitt.a, schnitt.breite, schnitt.hoehe)} onError={() => setKaputt(adresse)} />
        </span>
      ) : zeigen ? (
        <img src={adresse} alt="" className="h-full w-full object-cover" loading="lazy" onError={() => setKaputt(adresse)} />
      ) : (
        kuerzel(k)
      )}
    </span>
  )
}

/** An address book's mark: its chosen symbol in its color (the kit's `SymbolMark`, a lucide name of its catalogue, as
 * nexnotes' folders); without one, or with a name the catalogue does not know, the book, or a cloud for one read
 * along from iCloud, Google or a CardDAV server. */
export function BuchMark({ b, size = 14 }: { b: Pick<Buch, 'icon' | 'farbe' | 'mitlesen'>; size?: number }) {
  if (isSymbol(b.icon)) return <SymbolMark name={b.icon} color={farbeZeigen(b.farbe)} size={size} />
  return createElement(b.mitlesen ? Cloud : BookUser, {
    'aria-hidden': true,
    className: 'shrink-0',
    style: { width: size, height: size, color: farbeZeigen(b.farbe) },
    strokeWidth: 2,
    'data-symbol': b.mitlesen ? 'cloud' : 'book-user',
  } as Parameters<typeof createElement>[1])
}

/** Who else sees an address book, as a small sign after its name (Befund 1 and 2: the count stays on the right). */
export function BuchZusatz({ b }: { b: Buch }) {
  const { t } = useTranslation()
  const r = recht(b)
  if (b.besitzer !== S.ich) {
    return (
      <span className="shrink-0 text-[11px] text-mist-500" title={t(r === 'lesen' ? 'folk.ui.sharedByRead' : 'folk.ui.sharedByWrite', { name: vorname(b.besitzer) })}>
        {t('folk.ui.from', { name: vorname(b.besitzer) })}
      </span>
    )
  }
  if (b.freigaben.length)
    return (
      <span title={t('folk.ui.sharedWith', { names: b.freigaben.map((f) => vorname(f.konto)).join(', ') })} className="inline-flex shrink-0">
        <Users aria-label={t('folk.ui.shared')} className="h-3 w-3 text-mist-500" strokeWidth={2.2} />
      </span>
    )
  return null
}

/** A section heading of the sidebar, with an optional "+" on the right (as nexfolk' "Ordner"). */
export function SidebarHead({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mt-3 flex items-center justify-between rounded-lg pr-1 pl-2.5">
      <h2 className="py-1 text-[11px] font-semibold tracking-[0.06em] text-mist-500 uppercase">{title}</h2>
      {action}
    </div>
  )
}

/** A small marker "only in nexfolk" for fields that reach no phone. */
export function NurApp() {
  const { t } = useTranslation()
  return (
    <span className="rounded-md border border-dashed border-accent-700 px-1.5 text-[10.5px] font-semibold text-accent-400" title={t('folk.ui.onlyHereHint')}>
      {t('folk.ui.onlyHere')}
    </span>
  )
}

/** A heading inside a card on the contact page. */
export function Unterkopf({ children }: { children: ReactNode }) {
  return <h3 className="px-4 pt-3 pb-1 text-[11px] font-semibold tracking-[0.06em] text-mist-500 uppercase">{children}</h3>
}
