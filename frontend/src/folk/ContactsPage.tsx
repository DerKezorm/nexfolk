/**
 * The contacts: the list in a column as wide as set on this device (nexfolk' `ColumnHandle`, "list"), the open contact
 * beside it; on a phone the list alone and the contact alone with the way back. "Auswählen" ticks several at once
 * (move, labels, delete, Befund 5); in "Neu vom Handy" every row sorts with one click (Befund 10).
 */
import { ArrowLeft, CheckSquare, Smartphone, Star, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'

import { Check } from '../components/Check'
import { ColumnHandle } from '../components/ColumnHandle'
import { useColumnWidth } from '../lib/columns'
import { useTitle } from '../lib/title'
import { ContactEditor } from './ContactEditor'
import { ContactView } from './ContactView'
import type { Kontakt } from './data'
import { bestaetigen, buchHinzu, etikettWahl, verschiebenDialog } from './dialogs'
import { notiz } from './host'
import {
  buch, datumLesen, abstand, einsortiert, filterName, filterPfad, filterVon, kontakt, kontakteSichtbar, loeschen, meineBuecher, naechster,
  pers, passt, recht, S, schreibbareBuecher, sortName, sortiert, tageBis, useFolk, verschieben, vorname, type Filter,
} from './store'
import { KontaktBild, BuchMark, useWide } from './ui'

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

export function ContactsPage() {
  useFolk()
  const location = useLocation()
  useParams()
  const wide = useWide()
  const [listWidth] = useColumnWidth('list')
  const f = filterVon(location.pathname)
  const q = new URLSearchParams(location.search)
  const offen = q.get('k')
  const neu = q.get('neu') === '1'
  const bearbeiten = q.get('bearbeiten') === '1'
  const [auswahl, setAuswahl] = useState<string[] | null>(null)
  useTitle(filterName(f))

  const ks = sortiert(kontakteSichtbar().filter((k) => passt(k, f)))
  const aktuell = offen && kontakteSichtbar().some((k) => k.id === offen) ? offen : wide && !neu ? ks[0]?.id : undefined
  const hier = filterPfad(f)
  const zu = (id: string) => `${hier}?k=${encodeURIComponent(id)}`

  const rechts = neu ? (
    <ContactEditor key="neu" vorgabeBuch={f.art === 'buch' && schreibbareBuecher().some((b) => b.id === f.id) ? f.id : S.standardBuch[S.ich] || schreibbareBuecher()[0]?.id} vorgabeEtikett={f.art === 'etikett' ? f.id : undefined} zurueck={hier} />
  ) : aktuell && bearbeiten ? (
    <ContactEditor key={aktuell + 'e'} id={aktuell} zurueck={zu(aktuell)} />
  ) : aktuell ? (
    <ContactView key={aktuell} k={kontakt(aktuell)!} zurueckPfad={hier} />
  ) : null

  const liste = (
    <section aria-label={filterName(f)} className="flex min-h-0 flex-col">
      <header className="sticky top-0 z-10 border-b border-ink-700 bg-ink-950 px-4 pt-4 pb-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {f.art === 'buch' && buch(f.id) && <BuchMark b={buch(f.id)!} size={18} />}
          {f.art === 'neu' && <Smartphone aria-hidden className="h-[18px] w-[18px] text-accent-400" />}
          {f.art === 'fav' && <Star aria-hidden className="h-[18px] w-[18px] text-accent-400" />}
          <h1 className="min-w-0 truncate text-[22px] font-bold tracking-[-0.01em] text-mist-100">{filterName(f)}</h1>
          <span className="shrink-0 text-[13px] text-mist-600 tabular-nums">{ks.length}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {ks.length > 0 && f.art !== 'neu' && (
              <button
                type="button"
                onClick={() => setAuswahl(auswahl ? null : [])}
                title={auswahl ? 'Auswahl beenden' : 'Mehrere auswählen'}
                aria-label={auswahl ? 'Auswahl beenden' : 'Mehrere auswählen'}
                className={'flex h-[30px] w-[30px] items-center justify-center rounded-lg hover:bg-ink-800 ' + (auswahl ? 'text-accent-400' : 'text-mist-300 hover:text-mist-100')}
              >
                {auswahl ? <X className="h-4 w-4" aria-hidden /> : <CheckSquare className="h-4 w-4" aria-hidden />}
              </button>
            )}
          </span>
        </div>
        <p className="mt-1 min-w-0 truncate text-[12px] text-mist-600">{listenZeile(f)}</p>
        {auswahl && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <label className="mr-auto flex items-center gap-2 text-[13px] text-mist-300">
              <Check checked={auswahl.length === ks.length && ks.length > 0} onChange={(an) => setAuswahl(an ? ks.map((k) => k.id) : [])} aria-label="Alle auswählen" />
              {auswahl.length} ausgewählt
            </label>
            <button type="button" className="nn-btn nn-btn-ghost h-8 px-3 text-[13px]" disabled={!auswahl.length || S.probe.offline} onClick={() => verschiebenDialog(auswahl, () => setAuswahl(null))}>Verschieben …</button>
            <button type="button" className="nn-btn nn-btn-ghost h-8 px-3 text-[13px]" disabled={!auswahl.length} onClick={() => etikettWahl(auswahl)}>Etiketten …</button>
            <button
              type="button"
              className="nn-btn nn-btn-ghost h-8 px-3 text-[13px] text-bad-500"
              disabled={!auswahl.length || S.probe.offline}
              onClick={() => bestaetigen({ titel: `${auswahl.length} ${auswahl.length === 1 ? 'Kontakt' : 'Kontakte'} löschen?`, text: 'Sie verschwinden aus ihren Adressbüchern und von allen Geräten. Im Papierkorb bleiben sie 30 Tage. Was du nur lesen darfst, bleibt.', ja: 'Löschen', gefahr: true, beiJa: () => { loeschen(auswahl); setAuswahl(null); notiz('In den Papierkorb gelegt.') } })}
            >
              Löschen …
            </button>
          </div>
        )}
      </header>
      {ks.length === 0 ? (
        <Leer f={f} />
      ) : f.art === 'neu' ? (
        <NeuVomHandy ks={ks} />
      ) : (
        <ul className="pb-6">
          {ks.map((k, i) => {
            const b = buchstabe(k)
            const kopf = i === 0 || buchstabe(ks[i - 1]) !== b
            const chosen = !auswahl && k.id === aktuell
            const tick = auswahl?.includes(k.id) ?? false
            return (
              <li key={k.id}>
                {kopf && <div className="sticky top-[73px] z-[5] bg-ink-950 px-4 pt-2.5 pb-0.5 text-[11px] font-semibold tracking-[0.06em] text-mist-600">{b}</div>}
                <div className={'group relative flex items-center gap-2.5 px-4 ' + (chosen ? 'bg-[var(--color-accent-wash)]' : 'hover:bg-ink-850')}>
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
                        {pers(k).favorit && <Star aria-label="Favorit" className="h-3 w-3 shrink-0 fill-current text-warn-500" />}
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
      <div className="nn-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">{rechts ?? <p className="p-8 text-sm text-mist-500">{ks.length ? 'Wähle links einen Kontakt.' : ''}</p>}</div>
    </div>
  )
}

function listenZeile(f: Filter): string {
  if (f.art === 'buch') {
    const b = buch(f.id)
    if (!b) return ''
    const r = recht(b)
    if (b.mitlesen) return `Mitgelesen aus ${b.quelle === 'icloud' ? 'iCloud' : b.quelle === 'google' ? 'Google' : 'CardDAV'} · Stand ${b.mitlesen.stand}${b.mitlesen.fehler ? ' · Abgleich gestört' : ''} · ${b.mitlesen.schreiben ? 'Änderungen gehen zurück' : 'nur lesen'}`
    if (r !== 'eigen') return `Von ${vorname(b.besitzer)} geteilt · du darfst ${r === 'lesen' ? 'lesen' : 'ändern'}`
    return [b.herkunft, b.freigaben.length ? 'geteilt mit ' + b.freigaben.map((x) => vorname(x.konto)).join(', ') : 'nur du'].filter(Boolean).join(' · ')
  }
  if (f.art === 'etikett') return 'Etikett · nur für dich, kommt auf kein Handy'
  if (f.art === 'neu') return 'Auf einem Handy angelegt. Mit einem Klick dorthin, wo sie hingehören.'
  if (f.art === 'fav') return 'Nur für dich'
  return `aus ${meineBuecher().length} Adressbüchern`
}

function Leer({ f }: { f: Filter }) {
  if (S.probe.leer)
    return (
      <div className="m-4 flex flex-col items-center gap-3 rounded-[12px] border border-dashed border-ink-600 px-6 py-10 text-center">
        <p className="font-semibold text-mist-100">Noch keine Kontakte.</p>
        <p className="max-w-sm text-sm text-mist-400">Zieh deine Kontakte aus iCloud oder Google um, lade eine vCard-Datei oder fang mit einem leeren Adressbuch an.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Link className="nn-btn nn-btn-accent" to="/erste-schritte">Erste Schritte</Link>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={buchHinzu}>Adressbuch hinzufügen</button>
        </div>
      </div>
    )
  const text = f.art === 'fav' ? 'Noch keine Favoriten. Markiere einen Kontakt mit dem Stern.' : f.art === 'etikett' ? 'Noch niemand mit diesem Etikett. Öffne einen Kontakt und wähle unter „Etiketten“ dieses.' : f.art === 'neu' ? 'Alles einsortiert.' : 'Hier ist noch niemand.'
  return <p className="m-4 rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">{text}</p>
}

function NeuVomHandy({ ks }: { ks: Kontakt[] }) {
  const geteilt = schreibbareBuecher().filter((b) => b.freigaben.length)
  return (
    <ul className="space-y-2 p-4">
      {ks.map((k) => (
        <li key={k.id} className="rounded-[12px] border border-ink-700 bg-ink-850 p-3">
          <div className="flex items-center gap-2.5">
            <KontaktBild k={k} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-mist-100">{k.vor || k.nach ? `${k.vor} ${k.nach}` : k.firma}</span>
              <span className="block truncate text-[12.5px] text-mist-500">{k.vomHandy?.geraet} · {k.vomHandy?.am} · liegt in {buch(k.buch)?.name}</span>
            </span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button type="button" className="nn-btn nn-btn-ghost h-8 px-3 text-[13px]" onClick={() => { einsortiert(k.id); notiz(`${k.vor || k.firma} bleibt in „${buch(k.buch)?.name}“.`) }}>
              In {buch(k.buch)?.name} lassen
            </button>
            {geteilt.filter((b) => b.id !== k.buch).map((b) => (
              <button key={b.id} type="button" className="nn-btn nn-btn-accent h-8 px-3 text-[13px]" onClick={async () => { if ((await verschieben([k.id], b.id)) === undefined) return; notiz(`${k.vor || k.firma} liegt jetzt in „${b.name}“ und ist auch bei ${b.freigaben.map((x) => vorname(x.konto)).join(', ')}.`) }}>
                → {b.name}
              </button>
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}
