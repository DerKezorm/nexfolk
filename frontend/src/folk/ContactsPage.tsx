/**
 * The contacts: the list in a column as wide as set on this device (nexfolk' `ColumnHandle`, "list"), the open contact
 * beside it; on a phone the list alone and the contact alone with the way back. "Auswählen" ticks several at once
 * (move, labels, edit, delete, Befund 5); in "Neu vom Handy" every row sorts with one click (Befund 10).
 *
 * On a wide screen the head switches to a table (N4, `KontaktTabelle`) as wide as list and contact together, the open
 * contact in a panel on its right. In both a right click opens the contact menu (N1, `KontaktMenu`) and rows drag into
 * the sidebar's books (N3). The selection only ever holds what is shown (N5, `auswahl.ts`).
 */
import i18n from 'i18next'
import { ArrowLeft, CheckSquare, LayoutList, Smartphone, Star, Table2, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useParams } from 'react-router-dom'

import { Check } from '../components/Check'
import { ColumnHandle } from '../components/ColumnHandle'
import { useColumnWidth } from '../lib/columns'
import { useTitle } from '../lib/title'
import { AuswahlLeiste } from './AuswahlLeiste'
import { sichtbareAuswahl, useAuswahl, ziehenBeginnen, zugIds } from './auswahl'
import { ContactEditor } from './ContactEditor'
import { ContactView } from './ContactView'
import type { Kontakt } from './data'
import { buchHinzu } from './dialogs'
import { notiz } from './host'
import { KontaktMenu } from './KontaktMenu'
import { KontaktTabelle } from './KontaktTabelle'
import {
  ansichtSetzen, buch, datumLesen, einsortiert, etikett, filterPfad, filterVon, kontakt, kontakteSichtbar, meineBuecher, naechster,
  pers, passt, recht, S, schreibbareBuecher, sortName, sortiert, tageBis, useFolk, verschieben, vorname, type Filter,
} from './store'
import { KontaktBild, BuchMark, useWide } from './ui'

/** The name of a collection in the set language; an address book or a label keeps the name it was given. */
function filterName(f: Filter): string {
  if (f.art === 'buch') return buch(f.id)?.name ?? i18n.t('folk.list.title.book')
  if (f.art === 'etikett') return etikett(f.id)?.name ?? i18n.t('folk.list.title.label')
  if (f.art === 'fav') return i18n.t('folk.list.title.favourites')
  if (f.art === 'neu') return i18n.t('folk.list.title.new')
  return i18n.t('folk.list.title.all')
}
/** "heute", "morgen", "in 12 Tagen" in the set language. */
const abstand = (n: number) => (n === 0 ? i18n.t('folk.list.soon.today') : n === 1 ? i18n.t('folk.list.soon.tomorrow') : i18n.t('folk.list.soon.inDays', { count: n }))

function buchstabe(k: Kontakt) {
  const c = sortName(k)[0] ?? '#'
  return /[a-z]/.test(c) ? c.toUpperCase() : '#'
}
function untertitel(k: Kontakt, f: Filter) {
  const teile: string[] = []
  if (k.position || (k.firma && k.vor)) teile.push([k.position, k.vor || k.nach ? k.firma : ''].filter(Boolean).join(', '))
  else if (k.bez[0] && kontakt(k.bez[0].kontakt)) {
    const z = kontakt(k.bez[0].kontakt)!
    teile.push(`${k.bez[0].art}: ${z.vor || z.firma} ${z.nach}`.trim())
  }
  if (f.art !== 'buch') teile.push(buch(k.buch)?.name ?? '')
  return teile.filter(Boolean).join(' · ')
}
function GebPlakette({ k }: { k: Kontakt }) {
  const d = datumLesen(k.geb)
  if (!d) return null
  const n = tageBis(naechster(d))
  if (n > 30) return null
  return <span className={'shrink-0 rounded-md px-1.5 py-px text-[11px] font-semibold ' + (n <= 7 ? 'bg-accent-500 text-on-accent' : 'border border-ink-700 text-accent-400')}>{abstand(n)}</span>
}

const KOPFKNOPF = 'flex h-[30px] w-[30px] items-center justify-center rounded-lg hover:bg-ink-800 '

/** List or table (wide screens only): switched at once, remembered for the account in the background. */
function AnsichtWahl() {
  const { t } = useTranslation()
  const knopf = (modus: 'list' | 'table', Icon: typeof LayoutList, label: string) => {
    const an = S.ansicht.modus === modus
    return (
      <button
        type="button"
        aria-pressed={an}
        aria-label={label}
        title={label}
        data-testid={`view-${modus}`}
        onClick={() => {
          if (!an) void ansichtSetzen({ ...S.ansicht, modus })
        }}
        className={KOPFKNOPF + (an ? 'text-accent-400' : 'text-mist-300 hover:text-mist-100')}
      >
        <Icon className="h-4 w-4" aria-hidden />
      </button>
    )
  }
  return (
    <span role="group" aria-label={t('folk.list.view.label')} className="flex items-center">
      {knopf('list', LayoutList, t('folk.list.view.list'))}
      {knopf('table', Table2, t('folk.list.view.table'))}
    </span>
  )
}

export function ContactsPage() {
  useFolk()
  const { t } = useTranslation()
  const location = useLocation()
  useParams()
  const wide = useWide()
  const [listWidth] = useColumnWidth('list')
  const f = filterVon(location.pathname)
  const q = new URLSearchParams(location.search)
  const offen = q.get('k')
  const neu = q.get('neu') === '1'
  const bearbeiten = q.get('bearbeiten') === '1'
  useTitle(filterName(f))

  const ks = sortiert(kontakteSichtbar().filter((k) => passt(k, f)))
  const [auswahl, setAuswahl] = useAuswahl(ks)
  const [menu, setMenu] = useState<{ x: number; y: number; ids: string[]; ausAuswahl: boolean } | null>(null)
  const tabelle = wide && f.art !== 'neu' && S.ansicht.modus === 'table'
  const aktuell = offen && kontakteSichtbar().some((k) => k.id === offen) ? offen : wide && !neu && !tabelle ? ks[0]?.id : undefined
  const hier = filterPfad(f)
  const zu = (id: string) => `${hier}?k=${encodeURIComponent(id)}`

  /** A right click on a row: the menu for the whole selection when the row is part of it, else for that contact. */
  const menuAuf = (e: React.MouseEvent, id: string) => {
    e.preventDefault()
    const ausAuswahl = Boolean(auswahl?.includes(id))
    setMenu({ x: e.clientX, y: e.clientY, ids: ausAuswahl && auswahl ? auswahl : [id], ausAuswahl })
  }
  /** Dragging a row into the sidebar (desktop only): the selection when the row is part of it, else that contact. */
  const ziehen = (e: React.DragEvent, id: string) => {
    if (!wide) return
    const ids = zugIds(id, auswahl)
    ziehenBeginnen(e, ids, t('folk.list.dragging', { count: ids.length }))
  }
  // The menu, too, acts only on what is still shown.
  const menuIds = menu ? (sichtbareAuswahl(menu.ids, ks) ?? []) : []
  const kontextMenu = menu && menuIds.length > 0 && (
    <KontaktMenu wo={menu} ids={menuIds} hier={hier} zu={() => setMenu(null)} fertig={menu.ausAuswahl ? () => setAuswahl(null) : () => undefined} />
  )

  const rechts = neu ? (
    <ContactEditor key="neu" vorgabeBuch={f.art === 'buch' && schreibbareBuecher().some((b) => b.id === f.id) ? f.id : S.standardBuch[S.ich] || schreibbareBuecher()[0]?.id} vorgabeEtikett={f.art === 'etikett' ? f.id : undefined} zurueck={hier} />
  ) : aktuell && bearbeiten ? (
    <ContactEditor key={aktuell + 'e'} id={aktuell} zurueck={zu(aktuell)} />
  ) : aktuell ? (
    <ContactView key={aktuell} k={kontakt(aktuell)!} zurueckPfad={hier} />
  ) : null

  const kopf = (
    <header className="sticky top-0 z-10 border-b border-ink-700 bg-ink-950 px-4 pt-4 pb-2.5">
      <div className="flex min-w-0 items-center gap-2">
        {f.art === 'buch' && buch(f.id) && <BuchMark b={buch(f.id)!} size={18} />}
        {f.art === 'neu' && <Smartphone aria-hidden className="h-[18px] w-[18px] text-accent-400" />}
        {f.art === 'fav' && <Star aria-hidden className="h-[18px] w-[18px] text-accent-400" />}
        <h1 className="min-w-0 truncate text-[22px] font-bold tracking-[-0.01em] text-mist-100">{filterName(f)}</h1>
        <span className="shrink-0 text-[13px] text-mist-600 tabular-nums">{ks.length}</span>
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-2">
        <p className="min-w-0 flex-1 truncate text-[12px] text-mist-600">{listenZeile(f)}</p>
        <span className="-my-1.5 flex shrink-0 items-center gap-1">
          {wide && f.art !== 'neu' && <AnsichtWahl />}
          {(ks.length > 0 || auswahl) && f.art !== 'neu' && (
            <button
              type="button"
              onClick={() => setAuswahl(auswahl ? null : [])}
              title={auswahl ? t('folk.list.select.end') : t('folk.list.select.start')}
              aria-label={auswahl ? t('folk.list.select.end') : t('folk.list.select.start')}
              className={KOPFKNOPF + (auswahl ? 'text-accent-400' : 'text-mist-300 hover:text-mist-100')}
            >
              {auswahl ? <X className="h-4 w-4" aria-hidden /> : <CheckSquare className="h-4 w-4" aria-hidden />}
            </button>
          )}
        </span>
      </div>
      {auswahl && <AuswahlLeiste auswahl={auswahl} alle={ks.map((k) => k.id)} setAuswahl={setAuswahl} />}
    </header>
  )

  if (tabelle)
    return (
      <div className="flex h-full min-h-0">
        <section aria-label={filterName(f)} className="flex min-h-0 min-w-0 flex-1 flex-col">
          {kopf}
          <div className="nn-scroll min-h-0 flex-1 overflow-auto">
            {ks.length === 0 ? (
              <Leer f={f} />
            ) : (
              <KontaktTabelle ks={ks} auswahl={auswahl} setAuswahl={setAuswahl} offen={rechts ? aktuell : undefined} hier={hier} ziehbar={wide} onMenu={menuAuf} onZiehen={ziehen} />
            )}
          </div>
        </section>
        {rechts && (
          <aside className="flex min-h-0 w-[min(560px,45%)] shrink-0 flex-col border-l border-ink-700" data-testid="table-detail">
            <div className="flex justify-end px-2 pt-2">
              <Link to={hier} aria-label={t('common.close')} title={t('common.close')} className={KOPFKNOPF + 'text-mist-300 hover:text-mist-100'}>
                <X className="h-4 w-4" aria-hidden />
              </Link>
            </div>
            <div className="nn-scroll min-h-0 flex-1 overflow-y-auto">{rechts}</div>
          </aside>
        )}
        {kontextMenu}
      </div>
    )

  const liste = (
    <section aria-label={filterName(f)} className="flex min-h-0 flex-col">
      {kopf}
      {ks.length === 0 ? (
        <Leer f={f} />
      ) : f.art === 'neu' ? (
        <NeuVomHandy ks={ks} />
      ) : (
        <ul className="pb-6">
          {ks.map((k, i) => {
            const b = buchstabe(k)
            const kopfZeile = i === 0 || buchstabe(ks[i - 1]) !== b
            const chosen = !auswahl && k.id === aktuell
            const tick = auswahl?.includes(k.id) ?? false
            return (
              <li key={k.id}>
                {kopfZeile && <div className="sticky top-[73px] z-[5] bg-ink-950 px-4 pt-2.5 pb-0.5 text-[11px] font-semibold tracking-[0.06em] text-mist-600">{b}</div>}
                <div
                  data-testid="list-row"
                  data-id={k.id}
                  draggable={wide}
                  onDragStart={(e) => ziehen(e, k.id)}
                  onContextMenu={(e) => menuAuf(e, k.id)}
                  className={'group relative flex items-center gap-2.5 px-4 ' + (chosen ? 'bg-[var(--color-accent-wash)]' : 'hover:bg-ink-850')}
                >
                  {chosen && <span aria-hidden className="absolute top-2 bottom-2 left-0 w-[3px] rounded-r-[3px] bg-accent-500" />}
                  {auswahl && <Check checked={tick} onChange={(an) => setAuswahl(an ? [...auswahl, k.id] : auswahl.filter((x) => x !== k.id))} aria-label={`${k.vor} ${k.nach} ${k.firma}`.trim()} />}
                  <Link
                    to={zu(k.id)}
                    onClick={(e) => {
                      if (auswahl) {
                        e.preventDefault()
                        setAuswahl(tick ? auswahl.filter((x) => x !== k.id) : [...auswahl, k.id])
                      }
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 py-2 focus-visible:outline-none"
                  >
                    <KontaktBild k={k} />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className={'flex min-w-0 items-center gap-1.5 truncate text-[14px] font-semibold ' + (chosen ? 'text-accent-400' : 'text-mist-100')}>
                        <span className="truncate">{k.vor || k.nach ? `${k.titel ? k.titel + ' ' : ''}${k.vor} ${k.nach}`.trim() : k.firma}</span>
                        {pers(k).favorit && <Star aria-label={t('folk.list.favourite')} className="h-3 w-3 shrink-0 fill-current text-warn-500" />}
                      </span>
                      <span className="truncate text-[12.5px] text-mist-500">{untertitel(k, f)}</span>
                    </span>
                    <GebPlakette k={k} />
                    {f.art !== 'buch' && <span aria-hidden className="h-2 w-2 shrink-0 rounded-sm" style={{ background: buch(k.buch)?.farbe }} title={buch(k.buch)?.name} />}
                  </Link>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {kontextMenu}
    </section>
  )

  if (!wide) {
    if (rechts)
      return (
        <div className="flex min-h-full flex-col">
          <Link to={hier} className="flex min-h-11 w-fit items-center gap-1.5 px-4 pt-1.5 text-[15px] text-accent-400">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {filterName(f)}
          </Link>
          {rechts}
        </div>
      )
    return liste
  }
  return (
    <div className="flex h-full min-h-0">
      <div className="relative flex shrink-0 border-r border-ink-700" style={{ width: listWidth }}>
        <div className="nn-scroll min-h-0 w-full overflow-y-auto">{liste}</div>
        <ColumnHandle column="list" />
      </div>
      <div className="nn-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">{rechts ?? <p className="p-8 text-sm text-mist-500">{ks.length ? t('folk.list.choose') : ''}</p>}</div>
    </div>
  )
}

function listenZeile(f: Filter): string {
  if (f.art === 'buch') {
    const b = buch(f.id)
    if (!b) return ''
    const r = recht(b)
    if (b.mitlesen)
      return [
        i18n.t('folk.list.line.readAlong', { source: b.quelle === 'icloud' ? 'iCloud' : b.quelle === 'google' ? 'Google' : 'CardDAV' }),
        i18n.t('folk.list.line.asOf', { time: b.mitlesen.stand }),
        b.mitlesen.fehler ? i18n.t('folk.list.line.syncBroken') : '',
        b.mitlesen.schreiben ? i18n.t('folk.list.line.changesGoBack') : i18n.t('folk.list.line.readOnly'),
      ].filter(Boolean).join(' · ')
    if (r !== 'eigen') return i18n.t(r === 'lesen' ? 'folk.list.line.sharedByRead' : 'folk.list.line.sharedByWrite', { name: vorname(b.besitzer) })
    return [b.herkunft, b.freigaben.length ? i18n.t('folk.list.line.sharedWith', { names: b.freigaben.map((x) => vorname(x.konto)).join(', ') }) : i18n.t('folk.list.line.onlyYou')].filter(Boolean).join(' · ')
  }
  if (f.art === 'etikett') return i18n.t('folk.list.line.label')
  if (f.art === 'neu') return i18n.t('folk.list.line.new')
  if (f.art === 'fav') return i18n.t('folk.list.line.favourites')
  return i18n.t('folk.list.line.books', { count: meineBuecher().length })
}

function Leer({ f }: { f: Filter }) {
  const { t } = useTranslation()
  if (S.probe.leer)
    return (
      <div className="m-4 flex flex-col items-center gap-3 rounded-[12px] border border-dashed border-ink-600 px-6 py-10 text-center">
        <p className="font-semibold text-mist-100">{t('folk.list.empty.title')}</p>
        <p className="max-w-sm text-sm text-mist-400">{t('folk.list.empty.text')}</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link className="nn-btn nn-btn-accent" to="/erste-schritte">{t('folk.list.empty.firstSteps')}</Link>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={buchHinzu}>{t('folk.list.empty.addBook')}</button>
        </div>
      </div>
    )
  const text = f.art === 'fav' ? t('folk.list.empty.favourites') : f.art === 'etikett' ? t('folk.list.empty.label') : f.art === 'neu' ? t('folk.list.empty.new') : t('folk.list.empty.all')
  return <p className="m-4 rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">{text}</p>
}

function NeuVomHandy({ ks }: { ks: Kontakt[] }) {
  const { t } = useTranslation()
  const geteilt = schreibbareBuecher().filter((b) => b.freigaben.length)
  return (
    <ul className="space-y-2 p-4">
      {ks.map((k) => (
        <li key={k.id} className="rounded-[12px] border border-ink-700 bg-ink-850 p-3">
          <div className="flex items-center gap-2.5">
            <KontaktBild k={k} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-mist-100">{k.vor || k.nach ? `${k.vor} ${k.nach}` : k.firma}</span>
              <span className="block truncate text-[12.5px] text-mist-500">{k.vomHandy?.geraet} · {k.vomHandy?.am} · {t('folk.list.fromPhone.liesIn', { book: buch(k.buch)?.name })}</span>
            </span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" className="nn-btn nn-btn-ghost h-8 px-3 text-[13px]" onClick={() => { einsortiert(k.id); notiz(t('folk.list.fromPhone.stays', { name: k.vor || k.firma, book: buch(k.buch)?.name })) }}>
              {t('folk.list.fromPhone.leave', { book: buch(k.buch)?.name })}
            </button>
            {geteilt.filter((b) => b.id !== k.buch).map((b) => (
              <button key={b.id} type="button" className="nn-btn nn-btn-accent h-8 px-3 text-[13px]" onClick={async () => { if ((await verschieben([k.id], b.id)) === undefined) return; notiz(t('folk.list.fromPhone.moved', { name: k.vor || k.firma, book: b.name, names: b.freigaben.map((x) => vorname(x.konto)).join(', ') })) }}>
                → {b.name}
              </button>
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}
