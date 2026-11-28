/**
 * The contacts as a table (N4), on wide screens: a box to tick in front while selecting ("Auswählen" in the head, N9,
 * as in the list), the name always first, then the columns the account chose (the menu at the end of the head ticks them on and off, remembered on the server). A click on a
 * column's head sorts by it, a second click the other way round. A click on a row opens the contact beside the table,
 * a right click its menu; rows drag into the sidebar's books like the list's. The rows only render again when their
 * own contact or their tick changes, so hundreds of contacts stay quick.
 */
import i18n from 'i18next'
import { ArrowDown, ArrowUp, Check as Haken, Columns3, Star } from 'lucide-react'
import { memo, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Check } from '../components/Check'
import { Menu } from '../components/Menu'
import { formatDay } from '../vendor/nexui'
import type { Kontakt } from './data'
import { anzeigeName, ansichtSetzen, artText, buch, datumLesen, datumText, etikett, pers, S, sortName, SPALTEN, type Spalte } from './store'
import { BuchMark, KontaktBild } from './ui'

export type Sortierung = { nach: 'name' | Spalte; ab: boolean }

const ersteZeile = (text: string) => text.split('\n').find((z) => z.trim())?.trim() ?? ''
const zwei = (n: number) => String(n).padStart(2, '0')

/** What a column says of a contact as text: what it sorts by (empty sorts last). */
export function spaltenWert(k: Kontakt, s: 'name' | Spalte): string {
  switch (s) {
    case 'name':
      return sortName(k)
    case 'org':
      return k.firma
    case 'department':
      return k.abteilung
    case 'title':
      return k.position
    case 'phone':
      return k.tel[0]?.nr ?? ''
    case 'email':
      return k.mail[0]?.adr ?? ''
    case 'city':
      return k.adr[0]?.ort ?? ''
    case 'birthday': {
      // By the day in the year, as a calendar reads it; the year only after that.
      const d = datumLesen(k.geb)
      return d ? `${zwei(d.monat + 1)}-${zwei(d.tag)}-${d.jahr ?? ''}` : ''
    }
    case 'book':
      return buch(k.buch)?.name ?? ''
    case 'labels':
      return pers(k).etiketten.map((id) => etikett(id)?.name ?? '').filter(Boolean).sort().join(', ')
    case 'note':
      return ersteZeile(k.notiz)
    case 'updated':
      return k.stand ?? ''
  }
}

/** The rows in the order of a column, empty values last either way; equal ones by name. */
export function tabellenSortiert(ks: readonly Kontakt[], sort: Sortierung): Kontakt[] {
  const vergleich = new Intl.Collator(i18n.language, { numeric: true, sensitivity: 'base' })
  const werte = new Map(ks.map((k) => [k.id, spaltenWert(k, sort.nach)]))
  return [...ks].sort((a, b) => {
    const x = werte.get(a.id) ?? ''
    const y = werte.get(b.id) ?? ''
    if (!x !== !y) return x ? -1 : 1
    const r = vergleich.compare(x, y) || vergleich.compare(sortName(a), sortName(b))
    return sort.ab ? -r : r
  })
}

function Zelle({ k, s }: { k: Kontakt; s: Spalte }) {
  const text = 'block max-w-[16rem] truncate'
  if (s === 'book') {
    const b = buch(k.buch)
    return b ? (
      <span className="flex max-w-[14rem] items-center gap-1.5">
        <BuchMark b={b} size={13} />
        <span className="truncate">{b.name}</span>
      </span>
    ) : null
  }
  if (s === 'labels')
    return (
      <span className="flex max-w-[18rem] flex-wrap gap-1">
        {pers(k).etiketten.map((id) => {
          const e = etikett(id)
          return e ? (
            <span key={id} className="inline-flex items-center gap-1 rounded-md bg-ink-800 px-1.5 py-px text-[11.5px] text-mist-200">
              <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: e.farbe }} />
              {e.name}
            </span>
          ) : null
        })}
      </span>
    )
  if (s === 'birthday') {
    const d = datumLesen(k.geb)
    return d ? <span className={text}>{datumText(d)}</span> : null
  }
  if (s === 'updated') return k.stand ? <span className={text}>{formatDay(k.stand, i18n.language)}</span> : null
  if (s === 'phone' || s === 'email') {
    // Every number and address, one under the other, each with its kind as the contact shows it (N8).
    const eintraege = s === 'phone' ? k.tel.map((x) => ({ wert: x.nr, art: x.art })) : k.mail.map((x) => ({ wert: x.adr, art: x.art }))
    return eintraege.length ? (
      <span className="flex flex-col">
        {eintraege.map((x, i) => (
          <span key={i} className="flex max-w-[20rem] items-baseline gap-1.5" data-entry={i}>
            <span className="truncate" title={x.wert}>
              {x.wert}
            </span>
            <span className="shrink-0 text-[11px] text-mist-500">{artText(x.art)}</span>
          </span>
        ))}
      </span>
    ) : null
  }
  const wert = spaltenWert(k, s)
  return wert ? (
    <span className={text} title={wert}>
      {wert}
    </span>
  ) : null
}

/** What every row calls back: the same object for the table's whole life, so the memoised rows stay as they are. */
type Rueckrufe = {
  tick: (id: string, an: boolean) => void
  klick: (e: React.MouseEvent, id: string) => void
  menu: (e: React.MouseEvent, id: string) => void
  ziehen: (e: React.DragEvent, id: string) => void
  pfad: (id: string) => string
}

const Zeile = memo(function Zeile({ k, spalten, waehlen, tick, offen, ziehbar, r }: { k: Kontakt; spalten: readonly Spalte[]; waehlen: boolean; tick: boolean; offen: boolean; ziehbar: boolean; r: Rueckrufe }) {
  const { t } = useTranslation()
  const name = anzeigeName(k, true)
  return (
    <tr
      data-testid="table-row"
      data-id={k.id}
      aria-selected={tick}
      draggable={ziehbar}
      onDragStart={(e) => r.ziehen(e, k.id)}
      onClick={(e) => r.klick(e, k.id)}
      onContextMenu={(e) => r.menu(e, k.id)}
      className={'cursor-default border-b border-ink-800 ' + (offen ? 'bg-[var(--color-accent-wash)]' : tick ? 'bg-ink-850' : 'hover:bg-ink-850')}
    >
      {waehlen && (
        <td className="w-10 py-1.5 pr-1 pl-4">
          <Check checked={tick} onChange={(an) => r.tick(k.id, an)} aria-label={name} />
        </td>
      )}
      <td className={'py-1.5 pr-3 ' + (waehlen ? '' : 'pl-4')}>
        <Link to={r.pfad(k.id)} className={'flex max-w-[20rem] min-w-[10rem] items-center gap-2 font-semibold focus-visible:outline-none ' + (offen ? 'text-accent-400' : 'text-mist-100')}>
          <KontaktBild k={k} size={24} />
          <span className="truncate">{name}</span>
          {pers(k).favorit && <Star aria-label={t('folk.list.favourite')} className="h-3 w-3 shrink-0 fill-current text-warn-500" />}
        </Link>
      </td>
      {spalten.map((s) => (
        <td key={s} className="py-1.5 pr-3 whitespace-nowrap text-mist-300" data-column={s}>
          <Zelle k={k} s={s} />
        </td>
      ))}
      <td aria-hidden />
    </tr>
  )
})

export function KontaktTabelle({
  ks,
  auswahl,
  setAuswahl,
  offen,
  hier,
  ziehbar,
  onMenu,
  onZiehen,
}: {
  ks: readonly Kontakt[]
  auswahl: string[] | null
  setAuswahl: (ids: string[] | null) => void
  offen: string | undefined
  hier: string
  ziehbar: boolean
  onMenu: (e: React.MouseEvent, id: string) => void
  onZiehen: (e: React.DragEvent, id: string) => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [sort, setSort] = useState<Sortierung>({ nach: 'name', ab: false })
  const [spaltenMenu, setSpaltenMenu] = useState<HTMLElement | null>(null)
  const spalten = S.ansicht.spalten
  const zeilen = tabellenSortiert(ks, sort)
  const an = new Set(auswahl ?? [])

  // The rows keep one set of callbacks; these read what is current through the ref.
  const jetzt = useRef({ auswahl, setAuswahl, hier, onMenu, onZiehen, navigate })
  jetzt.current = { auswahl, setAuswahl, hier, onMenu, onZiehen, navigate }
  const r = useMemo<Rueckrufe>(
    () => ({
      tick: (id, ja) => {
        const { auswahl: a, setAuswahl: setzen } = jetzt.current
        setzen(ja ? [...(a ?? []), id] : (a ?? []).filter((x) => x !== id))
      },
      klick: (e, id) => {
        // The box, the name's link and the buttons do their own; a plain click elsewhere in the row opens the contact.
        if ((e.target as HTMLElement).closest('a, button, input, label') || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        jetzt.current.navigate(`${jetzt.current.hier}?k=${encodeURIComponent(id)}`)
      },
      menu: (e, id) => jetzt.current.onMenu(e, id),
      ziehen: (e, id) => jetzt.current.onZiehen(e, id),
      pfad: (id) => `${jetzt.current.hier}?k=${encodeURIComponent(id)}`,
    }),
    [],
  )

  const kopf = (nach: 'name' | Spalte, label: string) => {
    const aktiv = sort.nach === nach
    return (
      <th key={nach} scope="col" aria-sort={aktiv ? (sort.ab ? 'descending' : 'ascending') : 'none'} className={'py-2 pr-3 text-left font-semibold whitespace-nowrap ' + (nach === 'name' && !auswahl ? 'pl-4' : '')}>
        <button
          type="button"
          onClick={() => setSort({ nach, ab: aktiv ? !sort.ab : false })}
          className={'inline-flex items-center gap-1 tracking-[0.06em] uppercase hover:text-mist-100 ' + (aktiv ? 'text-mist-100' : '')}
          title={t('folk.table.sortBy', { column: label })}
          data-column={nach}
        >
          {label}
          {aktiv && (sort.ab ? <ArrowDown className="h-3 w-3" aria-hidden /> : <ArrowUp className="h-3 w-3" aria-hidden />)}
        </button>
      </th>
    )
  }

  const alleAn = ks.length > 0 && ks.every((k) => an.has(k.id))
  return (
    <>
      <table className="w-full border-collapse text-[13px]" data-testid="contact-table">
        <thead className="sticky top-0 z-[5] bg-ink-950 text-[11px] text-mist-500">
          <tr className="border-b border-ink-700">
            {auswahl && (
              <th scope="col" className="w-10 py-2 pr-1 pl-4 text-left">
                <Check checked={alleAn} onChange={(ja) => setAuswahl(ja ? ks.map((k) => k.id) : [])} aria-label={t('folk.list.select.all')} />
              </th>
            )}
            {kopf('name', t('folk.table.col.name'))}
            {spalten.map((s) => kopf(s, t(`folk.table.col.${s}`)))}
            <th scope="col" className="w-10 py-1 pr-2 text-right">
              <button
                type="button"
                className="inline-flex h-[28px] w-[28px] items-center justify-center rounded-lg text-mist-300 hover:bg-ink-800 hover:text-mist-100"
                aria-label={t('folk.table.columns')}
                title={t('folk.table.columns')}
                aria-haspopup="menu"
                aria-expanded={Boolean(spaltenMenu)}
                onClick={(e) => setSpaltenMenu(spaltenMenu ? null : e.currentTarget)}
                data-testid="table-columns"
              >
                <Columns3 className="h-4 w-4" aria-hidden />
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          {zeilen.map((k) => (
            <Zeile key={k.id} k={k} spalten={spalten} waehlen={Boolean(auswahl)} tick={an.has(k.id)} offen={k.id === offen} ziehbar={ziehbar} r={r} />
          ))}
        </tbody>
      </table>
      {spaltenMenu && (
        <Menu anchor={spaltenMenu} onClose={() => setSpaltenMenu(null)} label={t('folk.table.columns')} testId="table-columns-menu">
          {SPALTEN.map((s) => {
            const gewaehlt = spalten.includes(s)
            return (
              <button
                key={s}
                type="button"
                role="menuitemcheckbox"
                aria-checked={gewaehlt}
                className="nn-menu-item"
                data-column={s}
                onClick={() => void ansichtSetzen({ ...S.ansicht, spalten: gewaehlt ? spalten.filter((x) => x !== s) : [...spalten, s] })}
              >
                <Haken aria-hidden className={'h-4 w-4 shrink-0 text-accent-400 ' + (gewaehlt ? '' : 'invisible')} />
                {t(`folk.table.col.${s}`)}
              </button>
            )
          })}
        </Menu>
      )}
    </>
  )
}
