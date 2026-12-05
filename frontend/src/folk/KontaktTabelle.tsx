/**
 * The contacts as a table (N4), on wide screens: a box to tick in front while selecting ("Auswählen" in the head, N9,
 * as in the list), the name always first, then the columns the account chose (the menu at the end of the head ticks
 * them on and off, remembered on the server). A click on a column's head sorts by it, a second click the other way
 * round. A click on a row opens the contact beside the table (while selecting it ticks the row instead, as in the
 * list), a right click its menu; rows drag into the sidebar's
 * books like the list's. Company, department, position, every number and mail address and the note change in place
 * (N7): a pencil beside the value opens a small field over it. The rows only render again when their own contact or
 * their tick changes, so hundreds of contacts stay quick.
 */
import i18n from 'i18next'
import { ArrowDown, ArrowUp, Check as Haken, Columns3, Pencil, Star } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Check } from '../components/Check'
import { Menu } from '../components/Menu'
import { formatDay } from '../vendor/nexui'
import type { Kontakt } from './data'
import { notiz } from './host'
import {
  anzeigeName, ansichtSetzen, artText, buch, darfAendern, datumLesen, datumText, etikett, kontaktSichern, laden, pers, S, sortName, SPALTEN, type Spalte,
} from './store'
import { BuchMark, KontaktBild } from './ui'
import { telefonText } from './telefon'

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

function Zelle({ k, s, darf, aendern }: { k: Kontakt; s: Spalte; darf: boolean; aendern: (an: boolean) => void }) {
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
    // Every number and address, one under the other, each with its kind as the contact shows it (N8), each with its
    // own pencil (N7); an empty cell has one that adds the first.
    const eintraege = s === 'phone' ? k.tel.map((x) => ({ wert: x.nr, art: x.art })) : k.mail.map((x) => ({ wert: x.adr, art: x.art }))
    if (!eintraege.length) return darf ? <Feld k={k} s={s} i={-1} start="" aendern={aendern} /> : null
    return (
      <span className="flex flex-col">
        {eintraege.map((x, i) => (
          <Feld key={i} k={k} s={s} i={i} start={x.wert} darf={darf} aendern={aendern}>
            <span className="truncate" title={s === 'phone' ? telefonText(x.wert) : x.wert}>
              {s === 'phone' ? telefonText(x.wert) : x.wert}
            </span>
            <span className="shrink-0 text-[11px] text-mist-500">{artText(x.art)}</span>
          </Feld>
        ))}
      </span>
    )
  }
  const wert = spaltenWert(k, s)
  const inhalt = wert ? (
    <span className={text} title={wert}>
      {wert}
    </span>
  ) : null
  if (einfach(s) && darf) {
    const feld = EINFACH[s]
    return (
      <Feld k={k} s={s} i={0} start={k[feld]} aendern={aendern}>
        {inhalt}
      </Feld>
    )
  }
  return inhalt
}

// ---- Changing one field in place (N7) -------------------------------------------------------------------------------

/** The columns of one value that change in place, and the field of the contact each stands for. The note shows its
 * first line but changes as a whole. */
const EINFACH = { org: 'firma', department: 'abteilung', title: 'position', note: 'notiz' } as const
type Bearbeitbar = keyof typeof EINFACH | 'phone' | 'email'
const einfach = (s: Spalte): s is keyof typeof EINFACH => Object.hasOwn(EINFACH, s)

/** The name of each pencil (literal keys, so the language tests find them). */
const STIFT: Record<Bearbeitbar, string> = {
  org: 'folk.table.edit.org',
  department: 'folk.table.edit.department',
  title: 'folk.table.edit.title',
  note: 'folk.table.edit.note',
  phone: 'folk.table.edit.phone',
  email: 'folk.table.edit.email',
}
const DAZU: Record<'phone' | 'email', string> = { phone: 'folk.table.edit.addPhone', email: 'folk.table.edit.addEmail' }

const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** The contact with only that one value changed: the `i`th number or address (`-1` adds one, of the kind the editor
 * starts with; an empty one is left out when saving, so clearing removes it), or the field of the column. */
function mitWert(k: Kontakt, s: Bearbeitbar, i: number, wert: string): Kontakt {
  if (s === 'phone') return { ...k, tel: i < 0 ? [...k.tel, { art: 'handy', nr: wert }] : k.tel.map((x, j) => (j === i ? { ...x, nr: wert } : x)) }
  if (s === 'email') return { ...k, mail: i < 0 ? [...k.mail, { art: 'privat', adr: wert }] : k.mail.map((x, j) => (j === i ? { ...x, adr: wert } : x)) }
  return { ...k, [EINFACH[s]]: wert }
}

/**
 * A value of a cell with its pencil, shown on hover and on keyboard focus (only where the account may change the
 * contact). The pencil opens a small field over the value, filled and focused: Enter or the tick saves through
 * `kontaktSichern` with that one value changed (the server checks the etag); Esc or a click elsewhere drops it.
 */
function Feld({ k, s, i, start, darf = true, aendern, children }: { k: Kontakt; s: Bearbeitbar; i: number; start: string; darf?: boolean; aendern: (an: boolean) => void; children?: ReactNode }) {
  const { t } = useTranslation()
  const [offen, setOffen] = useState(false)
  const stift = useRef<HTMLButtonElement>(null)
  const auf = (an: boolean, fokus = false) => {
    setOffen(an)
    aendern(an)
    if (fokus) stift.current?.focus()
  }
  const label = i < 0 && (s === 'phone' || s === 'email') ? t(DAZU[s]) : t(STIFT[s], { value: start })
  const liste = s === 'phone' || s === 'email'
  return (
    <span className={'group/feld relative flex min-w-0 items-baseline gap-1.5 ' + (liste ? 'max-w-[20rem]' : 'max-w-[17.5rem]')} data-entry={liste && i >= 0 ? i : undefined}>
      {children}
      {darf && (
        <button
          ref={stift}
          type="button"
          aria-label={label}
          title={label}
          data-edit={s}
          draggable={false}
          onDragStart={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onClick={(e) => {
            e.stopPropagation()
            auf(true)
          }}
          className={
            'inline-flex h-5 w-5 shrink-0 items-center justify-center self-center rounded-md text-mist-400 opacity-0 group-hover/feld:opacity-100 hover:bg-ink-700 hover:text-mist-100 focus-visible:opacity-100 ' +
            (i < 0 || !start ? 'group-hover/zelle:opacity-100' : '')
          }
        >
          <Pencil className="h-3 w-3" aria-hidden />
        </button>
      )}
      {offen && <Eingabe k={k} s={s} i={i} start={start} zu={(fokus) => auf(false, fokus)} />}
    </span>
  )
}

function Eingabe({ k, s, i, start, zu }: { k: Kontakt; s: Bearbeitbar; i: number; start: string; zu: (fokus: boolean) => void }) {
  const { t } = useTranslation()
  const [wert, setWert] = useState(start)
  const [laeuft, setLaeuft] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const feld = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const notizFeld = s === 'note'
  // Read by the listener below, which is set once.
  const jetzt = useRef({ zu, laeuft })
  useEffect(() => {
    jetzt.current = { zu, laeuft }
  })

  useEffect(() => {
    const f = feld.current
    f?.focus()
    // The caret at the end; a field for a mail address has no caret to set (the browser refuses).
    try {
      f?.setSelectionRange(f.value.length, f.value.length)
    } catch {
      // nothing to do
    }
    // A press anywhere else drops the change; not while it is being saved.
    const draussen = (e: MouseEvent) => {
      if (!form.current?.contains(e.target as Node) && !jetzt.current.laeuft) jetzt.current.zu(false)
    }
    document.addEventListener('mousedown', draussen)
    return () => document.removeEventListener('mousedown', draussen)
  }, [])

  const sichern = async () => {
    if (laeuft) return
    const neu = notizFeld ? wert : wert.trim()
    if (neu === start || (i < 0 && !neu)) return zu(true)
    if (s === 'email' && neu && !MAIL.test(neu)) return notiz(t('folk.editor.error.badMail', { address: neu }))
    setLaeuft(true)
    const aus = await kontaktSichern(mitWert(k, s, i, neu), k)
    if (aus === 'konflikt') {
      // Somebody changed the contact meanwhile: say so, close, and show their version.
      notiz(t('folk.table.edit.conflict', { name: anzeigeName(k) }))
      zu(false)
      await laden().catch(() => undefined)
      return
    }
    if (aus) return zu(true)
    // Refused: the notice says why (`kontaktSichern`), the field stays open with what was typed.
    setLaeuft(false)
  }

  const taste = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      zu(true)
    } else if (e.key === 'Enter' && notizFeld && !e.shiftKey) {
      // In the note a new line is Shift+Enter; Enter saves, as everywhere in the table.
      e.preventDefault()
      void sichern()
    }
  }
  const spalte = t(`folk.table.col.${s}`)
  // The note's box shows its four lines: `nn-field` alone is one line high (40 px), `h-auto` lets `rows` count.
  return (
    <form
      ref={form}
      noValidate
      data-testid="table-edit"
      onSubmit={(e) => {
        e.preventDefault()
        void sichern()
      }}
      // Nothing of the row's own: no opening, no menu, no dragging from here.
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      onDragStart={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      className={
        'absolute left-[-6px] z-20 flex w-[max(calc(100%+12px),17rem)] items-start gap-1 rounded-lg border border-ink-600 bg-ink-900 p-1 shadow-lg shadow-black/30 ' +
        (notizFeld ? 'top-[-5px]' : 'top-1/2 -translate-y-1/2')
      }
    >
      {notizFeld ? (
        <textarea ref={feld} rows={4} className="nn-field h-auto min-h-0 flex-1 px-2 py-1 text-[13px] whitespace-pre-wrap" value={wert} disabled={laeuft} onChange={(e) => setWert(e.target.value)} onKeyDown={taste} aria-label={spalte} />
      ) : (
        <input
          ref={feld}
          type={s === 'email' ? 'email' : s === 'phone' ? 'tel' : 'text'}
          className="nn-field h-7 min-w-0 flex-1 px-2 text-[13px]"
          value={wert}
          disabled={laeuft}
          onChange={(e) => setWert(e.target.value)}
          onKeyDown={taste}
          aria-label={spalte}
        />
      )}
      <button type="submit" disabled={laeuft} aria-label={t('folk.table.edit.save')} title={t('folk.table.edit.save')} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent-500 text-on-accent hover:opacity-90 disabled:opacity-50">
        <Haken className="h-3.5 w-3.5" aria-hidden />
      </button>
    </form>
  )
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
  const darf = darfAendern(k)
  // While a value is changed in place the row does not drag, so the field's text can be marked with the mouse.
  const [bearbeitet, setBearbeitet] = useState(false)
  return (
    <tr
      data-testid="table-row"
      data-id={k.id}
      aria-selected={tick}
      draggable={ziehbar && !bearbeitet}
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
        <Link
          to={r.pfad(k.id)}
          // While selecting the name does not open the contact: the click goes on to the row, which ticks it.
          onClick={(e) => {
            if (waehlen) e.preventDefault()
          }}
          className={'flex max-w-[20rem] min-w-[10rem] items-center gap-2 font-semibold focus-visible:outline-none ' + (offen ? 'text-accent-400' : 'text-mist-100')}>
          <KontaktBild k={k} size={24} />
          <span className="truncate">{name}</span>
          {pers(k).favorit && <Star aria-label={t('folk.list.favourite')} className="h-3 w-3 shrink-0 fill-current text-warn-500" />}
        </Link>
      </td>
      {spalten.map((s) => (
        <td key={s} className="group/zelle py-1.5 pr-3 whitespace-nowrap text-mist-300" data-column={s}>
          <Zelle k={k} s={s} darf={darf} aendern={setBearbeitet} />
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
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        const ziel = e.target as HTMLElement
        const { auswahl: a, setAuswahl: setzen } = jetzt.current
        if (a) {
          // While selecting, a click on the row (its name too) ticks it or takes the tick off, as in the list; the box,
          // the pencils and an open field do their own. Nothing opens beside the table.
          if (ziel.closest('button, input, textarea, label, form')) return
          setzen(a.includes(id) ? a.filter((x) => x !== id) : [...a, id])
          return
        }
        // The name's link and the buttons do their own; a plain click elsewhere in the row opens the contact.
        if (ziel.closest('a, button, input, label')) return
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
            <Zeile key={k.id} k={k} spalten={spalten} waehlen={Boolean(auswahl)} tick={an.has(k.id)} offen={!auswahl && k.id === offen} ziehbar={ziehbar} r={r} />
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
