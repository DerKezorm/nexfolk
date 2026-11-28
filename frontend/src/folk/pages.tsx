/** The other pages of nexfolk: birthdays, duplicates, trash, search and the first steps (Befund 6). */
import { Cake, CalendarHeart, Check as Haken, Search } from 'lucide-react'
import i18n from 'i18next'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Check } from '../components/Check'
import { useTitle } from '../lib/title'
import { formatDay } from '../vendor/nexui'
import { folkApi, type ApiRemindersState } from './api'
import { KONTEN, type Kontakt } from './data'
import { bestaetigen, buchHinzu, quelleDialog, teilenDialog } from './dialogs'
import { notiz } from './host'
import {
  abstand, alterAm, anzeigeName, buch, changed, datumLesen, doppelteSichtbar, eigeneBuecher, etikett, JETZT, kontakt, kontakteSichtbar, meineBuecher, monatName,
  leeren, naechster, papierkorbLaden, pers, recht, S, sortName, suche, tageBis, useFolk, verschiedene, wiederherstellen, wochentag, zusammenfuehren,
} from './store'
import { BuchMark, KontaktBild } from './ui'

function Seite({ titel, text, rechts, children, breit = false }: { titel: string; text?: string; rechts?: ReactNode; children: ReactNode; breit?: boolean }) {
  useTitle(titel)
  return (
    <div className={'mx-auto w-full px-4 py-6 sm:px-6 sm:py-8 ' + (breit ? 'max-w-6xl' : 'max-w-4xl')}>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-mist-100">{titel}</h1>
          {text && <p className="mt-1 text-sm text-mist-400">{text}</p>}
        </div>
        {rechts}
      </div>
      {children}
    </div>
  )
}

// ---- Birthdays ---------------------------------------------------------------------------------------------------------

type Eintrag = { k: Kontakt; d: Date; art: string; alter: number | null; tag: boolean; partner?: Kontakt }
function eintraege(mitTagen: boolean): Eintrag[] {
  const out: Eintrag[] = []
  const gesehen = new Set<string>()
  for (const k of kontakteSichtbar()) {
    const g = datumLesen(k.geb)
    if (g) out.push({ k, d: naechster(g), art: '', alter: alterAm(g), tag: false })
    if (!mitTagen) continue
    for (const t of k.tage) {
      const d = datumLesen(t.datum)
      if (!d) continue
      const pid = k.bez.find((b) => /^Ehe|Partner/.test(b.art))?.kontakt
      const schl = [k.id, pid ?? ''].sort().join('|') + t.art
      if (gesehen.has(schl)) continue
      gesehen.add(schl)
      out.push({ k, d: naechster(d), art: t.art, alter: alterAm(d), tag: true, partner: pid ? kontakt(pid) : undefined })
    }
  }
  return out.sort((a, b) => a.d.getTime() - b.d.getTime() || sortName(a.k).localeCompare(sortName(b.k), i18n.language))
}
const rund = (n: number | null) => n !== null && (n % 10 === 0 || n === 18)

/** What the card "Benachrichtigungen" says: the days and the hour the account chose, and the ways (in the browser, by
 * mail; a mail without an address of the account says so). */
function Erinnerungen({ stand }: { stand: ApiRemindersState }) {
  const { t } = useTranslation()
  const e = stand.reminders
  const tage = [e.day ? t('folk.pages.birthdays.onTheDay', { time: e.hour }) : '', e.week ? t('folk.pages.birthdays.weekBefore') : '', e.round ? t('folk.pages.birthdays.roundTwoWeeks') : ''].filter(Boolean)
  const wege = [e.push ? t('folk.pages.birthdays.browser') : '', e.mail ? (stand.mail ? t('folk.pages.birthdays.mail') : t('folk.pages.birthdays.mailMissing')) : ''].filter(Boolean)
  return (
    <>
      <p className="mt-1 text-mist-300" data-testid="reminders-days">
        {tage.length ? tage.join(', ') : t('folk.pages.birthdays.off')}
        {tage.length > 0 && e.anniversaries && (e.day || e.week) ? ` · ${t('folk.pages.birthdays.anniversariesToo')}` : ''}
      </p>
      {tage.length > 0 && (
        <p className="text-xs text-mist-500" data-testid="reminders-ways">
          {wege.join(` ${t('folk.pages.birthdays.and')} `) || t('folk.pages.birthdays.noWay')}
        </p>
      )}
    </>
  )
}

export function BirthdaysPage() {
  useFolk()
  const { t } = useTranslation()
  const [spanne, setSpanne] = useState<'8' | 'jahr'>('8')
  const [tage, setTage] = useState(true)
  const grenze = spanne === '8' ? 56 : 366
  const es = eintraege(tage).filter((x) => tageBis(x.d) < grenze)
  const ohneJahr = kontakteSichtbar().filter((k) => datumLesen(k.geb) && !datumLesen(k.geb)!.jahr)
  // The reminders as chosen under Mein Konto › Benachrichtigungen, read anew each time the page opens.
  const [erinnern, setErinnern] = useState<ApiRemindersState | null>(null)
  useEffect(() => {
    folkApi.reminders().then(setErinnern, () => undefined)
  }, [])
  let monat = -1
  return (
    <Seite
      titel={t('folk.pages.birthdays.title')}
      text={t('folk.pages.birthdays.text')}
      breit
      rechts={
        <div className="inline-flex rounded-[9px] border border-ink-700 p-0.5 text-[13px]" role="group" aria-label={t('folk.pages.birthdays.span')}>
          {(['8', 'jahr'] as const).map((w) => (
            <button key={w} type="button" aria-pressed={spanne === w} onClick={() => setSpanne(w)} className={'rounded-[7px] px-3 py-1.5 ' + (spanne === w ? 'nn-chosen font-semibold' : 'text-mist-400 hover:text-mist-100')}>
              {w === '8' ? t('folk.pages.birthdays.next8') : t('folk.pages.birthdays.year')}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <section className="rounded-[12px] border border-ink-700 bg-ink-850 pb-2">
          {es.length === 0 && <p className="px-4 py-6 text-sm text-mist-500">{S.probe.leer ? t('folk.pages.birthdays.noContacts') : t('folk.pages.birthdays.nobody')}</p>}
          {es.map((x, i) => {
            const m = x.d.getFullYear() * 12 + x.d.getMonth()
            const kopf = m !== monat
            monat = m
            const n = tageBis(x.d)
            const ideen = pers(x.k).ideen.filter((y) => !y.erledigt).length
            const unter = [x.tag ? x.art : x.k.bez[0] && kontakt(x.k.bez[0].kontakt) ? `${x.k.bez[0].art}: ${anzeigeName(kontakt(x.k.bez[0].kontakt)!)}` : '', buch(x.k.buch)?.name, !x.tag && ideen ? t('folk.pages.birthdays.giftIdeas', { count: ideen }) : ''].filter(Boolean).join(' · ')
            return (
              <div key={i}>
                {kopf && <h2 className="px-4 pt-4 pb-1 text-[11px] font-semibold tracking-[0.06em] text-mist-500 uppercase">{monatName(x.d.getMonth())} {x.d.getFullYear()}</h2>}
                <Link to={`/?k=${x.k.id}`} className="flex items-center gap-3 px-4 py-2 hover:bg-ink-800">
                  <span className="w-10 shrink-0 text-center leading-tight">
                    <b className={'block text-lg font-extrabold tabular-nums ' + (n <= 7 ? 'text-accent-400' : 'text-mist-100')}>{x.d.getDate()}</b>
                    <span className="text-[10.5px] font-semibold text-mist-500 uppercase">{wochentag(x.d.getDay())}</span>
                  </span>
                  {x.tag ? <CalendarHeart className="h-[34px] w-[34px] shrink-0 rounded-full bg-[var(--color-accent-wash)] p-2 text-accent-400" aria-hidden /> : <KontaktBild k={x.k} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-mist-100">{x.partner ? t('folk.pages.birthdays.couple', { first: x.k.vor, second: anzeigeName(x.partner) }) : anzeigeName(x.k)}</span>
                    <span className="block truncate text-xs text-mist-500">{unter}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    {x.alter !== null ? <span className={'text-xs font-bold ' + (rund(x.alter) && !x.tag ? 'rounded-md bg-accent-500 px-2 py-0.5 text-on-accent' : 'text-accent-400')}>{x.tag ? t('folk.pages.birthdays.years', { age: x.alter }) : t('folk.pages.birthdays.turns', { age: x.alter })}</span> : <span className="text-xs text-mist-500">{t('folk.pages.birthdays.noYear')}</span>}
                    <span className="text-xs text-mist-500">{abstand(n)}</span>
                  </span>
                </Link>
              </div>
            )
          })}
        </section>
        <div className="space-y-4">
          <section className="rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
            <h2 className="font-semibold text-mist-100">{t('folk.pages.birthdays.notifications')}</h2>
            {erinnern && <Erinnerungen stand={erinnern} />}
            <Link to="/settings/notifications" className="nn-btn-quiet mt-2 inline-block text-[13px]">{t('folk.pages.birthdays.change')}</Link>
          </section>
          <section className="rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
            <h2 className="font-semibold text-mist-100">{t('folk.pages.birthdays.inNextime')}</h2>
            {S.nextime.an ? (
              <p className="mt-1 text-mist-300">{S.nextime.alter ? t('folk.pages.birthdays.nextimeOnAge') : t('folk.pages.birthdays.nextimeOn')}</p>
            ) : (
              <p className="mt-1 text-mist-500">{t('folk.pages.birthdays.nextimeOff')}</p>
            )}
            <Link to="/settings/connections" className="nn-btn-quiet mt-2 inline-block text-[13px]">{t('folk.pages.birthdays.connections')}</Link>
          </section>
          <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
            <span><span className="font-medium text-mist-100">{t('folk.pages.birthdays.showDays')}</span><span className="block text-xs text-mist-500">{t('folk.pages.birthdays.showDaysHint')}</span></span>
            <Check checked={tage} onChange={setTage} aria-label={t('folk.pages.birthdays.showDays')} />
          </label>
          {ohneJahr.length > 0 && (
            <section className="rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
              <h2 className="font-semibold text-mist-100">{t('folk.pages.birthdays.withoutYear')}</h2>
              <p className="mt-1">{ohneJahr.map((k, i) => <span key={k.id}>{i > 0 && ', '}<Link className="text-accent-400 hover:underline" to={`/?k=${k.id}`}>{anzeigeName(k)}</Link></span>)}</p>
              <p className="text-xs text-mist-500">{t('folk.pages.birthdays.withoutYearHint')}</p>
            </section>
          )}
        </div>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-mist-600"><Cake className="h-3 w-3" aria-hidden />{t('folk.pages.birthdays.asOf', { date: formatDay(JETZT, i18n.language) })}</p>
    </Seite>
  )
}

// ---- Duplicates ---------------------------------------------------------------------------------------------------------

// The rows of the comparison, by the end of their label's key (`folk.pages.duplicates.field.…`).
const FELDER: [string, (k: Kontakt) => string][] = [
  ['name', (k) => anzeigeName(k, true)],
  ['company', (k) => [k.firma, k.position].filter(Boolean).join(', ')],
  ['phone', (k) => k.tel.map((t) => t.nr).join('\n')],
  ['mail', (k) => k.mail.map((m) => m.adr).join('\n')],
  ['address', (k) => k.adr.map((a) => `${a.str}, ${a.plz} ${a.ort}`).join('\n')],
  ['birthday', (k) => k.geb],
  ['note', (k) => k.notiz],
]
export function DuplicatesPage() {
  useFolk()
  const { t } = useTranslation()
  const ds = doppelteSichtbar()
  return (
    <Seite
      titel={t('folk.pages.duplicates.title')}
      text={t('folk.pages.duplicates.text')}
      rechts={ds.length > 1 ? <button type="button" className="nn-btn nn-btn-ghost" disabled={S.probe.offline} onClick={async () => { const n = ds.length; for (const d of ds) await zusammenfuehren(d); notiz(t('folk.pages.duplicates.mergedAll', { count: n })) }}>{t('folk.pages.duplicates.mergeAll')}</button> : null}
    >
      {ds.length === 0 && <p className="rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">{t('folk.pages.duplicates.none')}</p>}
      <div className="space-y-4">
        {ds.map((d) => {
          const a = kontakt(d.a)!
          const b = kontakt(d.b)!
          const sa = recht(buch(a.buch)) !== 'lesen'
          const sb = recht(buch(b.buch)) !== 'lesen'
          const ziel = sb && !sa ? b : a
          const weg = ziel === a ? b : a
          const kannWeg = recht(buch(weg.buch)) !== 'lesen'
          return (
            <section key={d.a + d.b} className="rounded-[12px] border border-ink-700 bg-ink-850 p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2.5">
                <KontaktBild k={a} />
                <strong className="flex-1 text-mist-100">{anzeigeName(a)}</strong>
                <span className="text-xs text-mist-500">{d.grund}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-mist-500">
                      <th className="w-24 py-1 font-normal" />
                      {[a, b].map((k) => <th key={k.id} className="py-1 font-semibold text-mist-200"><span className="inline-flex items-center gap-1.5"><BuchMark b={buch(k.buch)!} size={12} />{buch(k.buch)?.name}{recht(buch(k.buch)) === 'lesen' ? ` · ${t('folk.pages.duplicates.readOnly')}` : ''}</span></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {FELDER.map(([l, f]) => {
                      const va = f(a)
                      const vb = f(b)
                      if (!va && !vb) return null
                      const anders = va !== vb
                      return (
                        <tr key={l} className="border-t border-ink-700/60 align-top">
                          <td className="py-1.5 text-mist-500">{t(`folk.pages.duplicates.field.${l}`)}</td>
                          {[va, vb].map((v, i) => <td key={i} className="py-1.5 pr-3 whitespace-pre-line text-mist-100"><span className={anders ? 'rounded bg-[rgb(251_146_60/0.14)] px-1' : ''}>{v || '–'}</span></td>)}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-mist-500">{t(kannWeg ? 'folk.pages.duplicates.mergeHint' : 'folk.pages.duplicates.takeHint', { keep: buch(ziel.buch)?.name, drop: buch(weg.buch)?.name })}</p>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <button type="button" className="nn-btn nn-btn-ghost" onClick={async () => { if ((await verschiedene(d)) !== undefined) notiz(t('folk.pages.duplicates.remembered')) }}>{t('folk.pages.duplicates.twoPeople')}</button>
                <button type="button" className="nn-btn nn-btn-accent" onClick={async () => { const z = await zusammenfuehren(d); if (z) notiz(t('folk.pages.duplicates.merged', { name: anzeigeName(z), book: buch(z.buch)?.name })) }}>{kannWeg ? t('folk.pages.duplicates.merge') : t('folk.pages.duplicates.takeMissing')}</button>
              </div>
            </section>
          )
        })}
      </div>
    </Seite>
  )
}

// ---- Trash -------------------------------------------------------------------------------------------------------------

export function TrashPage() {
  useFolk()
  const { t } = useTranslation()
  useEffect(() => {
    void papierkorbLaden()
  }, [])
  const ids = new Set(meineBuecher().map((b) => b.id))
  const ps = S.papierkorb.filter((k) => ids.has(k.buch))
  return (
    <Seite
      titel={t('folk.pages.trash.title')}
      text={t('folk.pages.trash.text')}
      rechts={
        ps.length ? (
          <button
            type="button"
            className="nn-btn nn-btn-ghost"
            onClick={() => bestaetigen({ titel: t('folk.pages.trash.emptyAsk'), text: t('folk.pages.trash.emptyText'), ja: t('folk.pages.trash.deleteForGood'), gefahr: true, beiJa: () => void leeren() })}
          >
            {t('folk.pages.trash.empty')}
          </button>
        ) : null
      }
    >
      {ps.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">{t('folk.pages.trash.isEmpty')}</p>
      ) : (
        <ul className="divide-y divide-ink-700 rounded-[12px] border border-ink-700 bg-ink-850">
          {ps.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <KontaktBild k={k} />
              <span className="min-w-0 flex-1"><span className="block font-semibold text-mist-100">{anzeigeName(k)}</span><span className="block text-xs text-mist-500">{buch(k.buch)?.name} · {t('folk.pages.trash.deleted', { date: k.geloescht, who: k.von === S.ich ? t('folk.pages.trash.byYou') : (KONTEN[k.von]?.name ?? t('folk.pages.trash.bySomeone')) })} · {t('folk.pages.trash.daysLeft', { count: k.bleibt })}</span></span>
              <button type="button" className="nn-btn nn-btn-ghost" disabled={recht(buch(k.buch)) === 'lesen'} onClick={async () => { if ((await wiederherstellen(k.id)) !== undefined) notiz(t('folk.pages.trash.restored', { name: anzeigeName(k), book: buch(k.buch)?.name })) }}>{t('folk.pages.trash.restore')}</button>
            </li>
          ))}
        </ul>
      )}
    </Seite>
  )
}

// ---- Search -------------------------------------------------------------------------------------------------------------

export function SearchPage() {
  useFolk()
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const treffer = suche(q)
  return (
    <Seite titel={t('folk.pages.search.title')} text={t('folk.pages.search.text')}>
      <label className="mb-4 flex h-11 items-center gap-2 rounded-[9px] border border-edge bg-ink-900 px-3 focus-within:border-accent-700">
        <Search className="h-4 w-4 text-mist-500" aria-hidden />
        <input autoFocus className="h-full flex-1 bg-transparent text-[15px] text-mist-100 outline-none placeholder:text-mist-600" placeholder={t('folk.pages.search.placeholder')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('folk.pages.search.title')} />
      </label>
      {q.trim() && (
        treffer.length ? (
          <ul className="divide-y divide-ink-700 rounded-[12px] border border-ink-700 bg-ink-850">
            {treffer.map((k) => (
              <li key={k.id}>
                <Link to={`/?k=${k.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-ink-800">
                  <KontaktBild k={k} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-mist-100">{anzeigeName(k)}</span><span className="block truncate text-xs text-mist-500">{[k.tel[0]?.nr, k.adr[0]?.ort, ...pers(k).etiketten.map((e) => etikett(e)?.name)].filter(Boolean).join(' · ')} · {buch(k.buch)?.name}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">{t('folk.pages.search.nothing', { query: q })}</p>
        )
      )}
    </Seite>
  )
}

// ---- First steps (Befund 6) ---------------------------------------------------------------------------------------------

function Schritt({ nr, fertig, titel, children }: { nr: number; fertig: boolean; titel: string; children: ReactNode }) {
  return (
    <li className="flex gap-4 rounded-[12px] border border-ink-700 bg-ink-850 p-4">
      <span className={'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ' + (fertig ? 'bg-ok-500 text-white' : 'bg-[var(--color-accent-wash)] text-accent-400')}>{fertig ? <Haken className="h-4 w-4" aria-hidden /> : nr}</span>
      <div className="min-w-0 flex-1 space-y-2 text-sm">
        <h2 className={'font-semibold ' + (fertig ? 'text-mist-400 line-through' : 'text-mist-100')}>{titel}</h2>
        {children}
      </div>
    </li>
  )
}
export function SetupPage() {
  useFolk()
  const { t } = useTranslation()
  const s = S.einrichtung
  const umgezogen = S.quellen.some((q) => q.besitzer === S.ich && q.modus === 'umgezogen')
  const geteilt = eigeneBuecher().some((b) => b.besitzer === S.ich && b.freigaben.length)
  const handy = S.geraete.some((g) => g.besitzer === S.ich)
  const familie = eigeneBuecher().find((b) => b.besitzer === S.ich && b.freigaben.length) ?? eigeneBuecher().find((b) => b.besitzer === S.ich)
  return (
    <Seite titel={t('folk.pages.setup.title')} text={t('folk.pages.setup.text')}>
      <ol className="space-y-3">
        <Schritt nr={1} fertig={umgezogen} titel={t('folk.pages.setup.move.title')}>
          <p className="text-mist-400">{t('folk.pages.setup.move.text')}</p>
          {!umgezogen && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="nn-btn nn-btn-accent" onClick={() => quelleDialog('icloud')}>{t('folk.pages.setup.move.icloud')}</button>
              <button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('google')}>{t('folk.pages.setup.move.google')}</button>
            </div>
          )}
        </Schritt>
        <Schritt nr={2} fertig={geteilt} titel={t('folk.pages.setup.share.title')}>
          <p className="text-mist-400">{t('folk.pages.setup.share.text')}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="nn-btn nn-btn-ghost" onClick={buchHinzu}>{t('folk.pages.setup.share.create')}</button>
            {familie && <button type="button" className="nn-btn nn-btn-ghost" onClick={() => teilenDialog(familie)}>{t('folk.pages.setup.share.book', { name: familie.name })}</button>}
          </div>
        </Schritt>
        <Schritt nr={3} fertig={geteilt} titel={t('folk.pages.setup.sort.title')}>
          <p className="text-mist-400">{t('folk.pages.setup.sort.text')}</p>
          <Link className="nn-btn nn-btn-ghost inline-flex" to="/buch/privat">{t('folk.pages.setup.sort.open')}</Link>
        </Schritt>
        <Schritt nr={4} fertig={handy} titel={t('folk.pages.setup.phone.title')}>
          <p className="text-mist-400">{t('folk.pages.setup.phone.text')}</p>
          <Link className="nn-btn nn-btn-ghost inline-flex" to="/settings/devices">{t('folk.pages.setup.phone.open')}</Link>
        </Schritt>
        <Schritt nr={5} fertig={s.icloudAus} titel={t('folk.pages.setup.off.title')}>
          <p className="text-mist-400">{t('folk.pages.setup.off.text')}</p>
          <label className="flex items-center gap-2 text-mist-200"><Check checked={s.icloudAus} onChange={(an) => { s.icloudAus = an; changed() }} />{t('folk.pages.setup.off.done')}</label>
        </Schritt>
      </ol>
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <p className="text-xs text-mist-500">{t('folk.pages.setup.back')}</p>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={() => { S.einrichtung.gesehen = true; changed(); notiz(t('folk.pages.setup.hidden')) }}>{t('folk.pages.setup.hide')}</button>
      </div>
    </Seite>
  )
}
