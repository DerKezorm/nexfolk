/** The other pages of nexfolk: birthdays, duplicates, trash, search and the first steps (Befund 6). */
import { Cake, CalendarHeart, Check as Haken, Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { Check } from '../components/Check'
import { useTitle } from '../lib/title'
import type { Kontakt } from './data'
import { bestaetigen, buchHinzu, quelleDialog, teilenDialog } from './dialogs'
import { notiz } from './host'
import {
  abstand, alterAm, anzeigeName, buch, changed, datumLesen, doppelteSichtbar, eigeneBuecher, etikett, JETZT, kontakt, kontakteSichtbar, meineBuecher, MON,
  naechster, pers, recht, S, sortName, suche, tageBis, useFolk, WT, zusammenfuehren,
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
    if (g) out.push({ k, d: naechster(g), art: 'Geburtstag', alter: alterAm(g), tag: false })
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
  return out.sort((a, b) => a.d.getTime() - b.d.getTime() || sortName(a.k).localeCompare(sortName(b.k), 'de'))
}
const rund = (n: number | null) => n !== null && (n % 10 === 0 || n === 18)

export function BirthdaysPage() {
  useFolk()
  const [spanne, setSpanne] = useState<'8' | 'jahr'>('8')
  const [tage, setTage] = useState(true)
  const grenze = spanne === '8' ? 56 : 366
  const es = eintraege(tage).filter((x) => tageBis(x.d) < grenze)
  const ohneJahr = kontakteSichtbar().filter((k) => datumLesen(k.geb) && !datumLesen(k.geb)!.jahr)
  const e = S.erinnern
  let monat = -1
  return (
    <Seite
      titel="Geburtstage"
      text="Aus allen Adressbüchern, die du siehst. Runde Geburtstage stehen hervor."
      breit
      rechts={
        <div className="inline-flex rounded-[9px] border border-ink-700 p-0.5 text-[13px]" role="group" aria-label="Zeitraum">
          {(['8', 'jahr'] as const).map((w) => (
            <button key={w} type="button" aria-pressed={spanne === w} onClick={() => setSpanne(w)} className={'rounded-[7px] px-3 py-1.5 ' + (spanne === w ? 'nn-chosen font-semibold' : 'text-mist-400 hover:text-mist-100')}>
              {w === '8' ? 'Nächste 8 Wochen' : 'Ganzes Jahr'}
            </button>
          ))}
        </div>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start">
        <section className="rounded-[12px] border border-ink-700 bg-ink-850 pb-2">
          {es.length === 0 && <p className="px-4 py-6 text-sm text-mist-500">{S.probe.leer ? 'Noch keine Kontakte.' : 'In dieser Zeit hat niemand Geburtstag.'}</p>}
          {es.map((x, i) => {
            const m = x.d.getFullYear() * 12 + x.d.getMonth()
            const kopf = m !== monat
            monat = m
            const n = tageBis(x.d)
            const ideen = pers(x.k).ideen.filter((y) => !y.erledigt).length
            const unter = [x.tag ? x.art : x.k.bez[0] && kontakt(x.k.bez[0].kontakt) ? `${x.k.bez[0].art}: ${anzeigeName(kontakt(x.k.bez[0].kontakt)!)}` : '', buch(x.k.buch)?.name, !x.tag && ideen ? `${ideen} ${ideen === 1 ? 'Geschenkidee' : 'Geschenkideen'}` : ''].filter(Boolean).join(' · ')
            return (
              <div key={i}>
                {kopf && <h2 className="px-4 pt-4 pb-1 text-[11px] font-semibold tracking-[0.06em] text-mist-500 uppercase">{MON[x.d.getMonth()]} {x.d.getFullYear()}</h2>}
                <Link to={`/?k=${x.k.id}`} className="flex items-center gap-3 px-4 py-2 hover:bg-ink-800">
                  <span className="w-10 shrink-0 text-center leading-tight">
                    <b className={'block text-lg font-extrabold tabular-nums ' + (n <= 7 ? 'text-accent-400' : 'text-mist-100')}>{x.d.getDate()}</b>
                    <span className="text-[10.5px] font-semibold text-mist-500 uppercase">{WT[x.d.getDay()]}</span>
                  </span>
                  {x.tag ? <CalendarHeart className="h-[34px] w-[34px] shrink-0 rounded-full bg-[var(--color-accent-wash)] p-2 text-accent-400" aria-hidden /> : <KontaktBild k={x.k} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-mist-100">{x.partner ? `${x.k.vor} und ${anzeigeName(x.partner)}` : anzeigeName(x.k)}</span>
                    <span className="block truncate text-xs text-mist-500">{unter}</span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    {x.alter !== null ? <span className={'text-xs font-bold ' + (rund(x.alter) && !x.tag ? 'rounded-md bg-accent-500 px-2 py-0.5 text-on-accent' : 'text-accent-400')}>{x.tag ? `${x.alter}.` : `wird ${x.alter}`}</span> : <span className="text-xs text-mist-500">ohne Jahr</span>}
                    <span className="text-xs text-mist-500">{abstand(n)}</span>
                  </span>
                </Link>
              </div>
            )
          })}
        </section>
        <div className="space-y-4">
          <section className="rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
            <h2 className="font-semibold text-mist-100">Erinnerungen</h2>
            <p className="mt-1 text-mist-300">{[e.tag ? `am Tag um ${e.uhr}` : '', e.woche ? 'eine Woche vorher' : '', e.rund ? 'runde zwei Wochen vorher' : ''].filter(Boolean).join(', ') || 'aus'}</p>
            <p className="text-xs text-mist-500">{[e.browser ? 'Mitteilung im Browser' : '', e.mail ? 'Mail' : ''].filter(Boolean).join(' und ') || 'Kein Weg gewählt'}</p>
            <Link to="/settings/reminders" className="nn-btn-quiet mt-2 inline-block text-[13px]">Ändern</Link>
          </section>
          <section className="rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
            <h2 className="font-semibold text-mist-100">In nextime</h2>
            {S.verbindungen.nextime.an ? (
              <p className="mt-1 text-mist-300">Kalender „Geburtstage“ ist verbunden{S.verbindungen.nextime.alter ? ', mit Alter im Titel' : ''}. So stehen sie auch im Kalender auf dem Handy.</p>
            ) : (
              <p className="mt-1 text-mist-500">Nicht verbunden.</p>
            )}
            <Link to="/settings/connections" className="nn-btn-quiet mt-2 inline-block text-[13px]">Verbindungen</Link>
          </section>
          <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
            <span><span className="font-medium text-mist-100">Jahrestage zeigen</span><span className="block text-xs text-mist-500">Hochzeitstage und andere Tage aus „Nur in nexfolk“</span></span>
            <Check checked={tage} onChange={setTage} aria-label="Jahrestage zeigen" />
          </label>
          {ohneJahr.length > 0 && (
            <section className="rounded-[12px] border border-ink-700 bg-ink-850 p-4 text-sm">
              <h2 className="font-semibold text-mist-100">Ohne Jahr</h2>
              <p className="mt-1">{ohneJahr.map((k, i) => <span key={k.id}>{i > 0 && ', '}<Link className="text-accent-400 hover:underline" to={`/?k=${k.id}`}>{anzeigeName(k)}</Link></span>)}</p>
              <p className="text-xs text-mist-500">Erscheint ohne Alter. Aufs Handy kommt ein Geburtstag ohne Jahr nicht.</p>
            </section>
          )}
        </div>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-mist-600"><Cake className="h-3 w-3" aria-hidden />Stand {JETZT.toLocaleDateString('de-DE')}</p>
    </Seite>
  )
}

// ---- Duplicates ---------------------------------------------------------------------------------------------------------

const FELDER: [string, (k: Kontakt) => string][] = [
  ['Name', (k) => anzeigeName(k, true)],
  ['Firma', (k) => [k.firma, k.position].filter(Boolean).join(', ')],
  ['Telefon', (k) => k.tel.map((t) => t.nr).join('\n')],
  ['Mail', (k) => k.mail.map((m) => m.adr).join('\n')],
  ['Adresse', (k) => k.adr.map((a) => `${a.str}, ${a.plz} ${a.ort}`).join('\n')],
  ['Geburtstag', (k) => k.geb],
  ['Notiz', (k) => k.notiz],
]
export function DuplicatesPage() {
  useFolk()
  const ds = doppelteSichtbar()
  return (
    <Seite
      titel="Doppelte"
      text="Dieselbe Person in zwei Adressbüchern steht auf jedem Handy, das beide hat, zweimal. nexfolk erkennt das an gleicher Nummer, gleicher Mailadresse oder gleichem Namen mit gleicher Firma."
      rechts={ds.length > 1 ? <button type="button" className="nn-btn nn-btn-ghost" disabled={S.probe.offline} onClick={() => { const n = ds.length; ds.forEach(zusammenfuehren); notiz(`${n} Kontakte zusammengeführt.`) }}>Alle zusammenführen</button> : null}
    >
      {S.freigabeNeu > 0 && S.ich === 'nora' && (
        <p className="mb-4 rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-3 text-sm text-mist-200">Sam teilt „Freunde und Familie“ mit dir. Zwei Kontakte daraus hast du auch in „Nora privat“. Zusammengeführt bleiben sie im geteilten Adressbuch und verschwinden aus deinem eigenen.</p>
      )}
      {ds.length === 0 && <p className="rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">Keine Doppelten. Jeder Kontakt steht nur einmal in deinen Adressbüchern.</p>}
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
                      {[a, b].map((k) => <th key={k.id} className="py-1 font-semibold text-mist-200"><span className="inline-flex items-center gap-1.5"><BuchMark b={buch(k.buch)!} size={12} />{buch(k.buch)?.name}{recht(buch(k.buch)) === 'lesen' ? ' · nur lesen' : ''}</span></th>)}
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
                          <td className="py-1.5 text-mist-500">{l}</td>
                          {[va, vb].map((v, i) => <td key={i} className="py-1.5 pr-3 whitespace-pre-line text-mist-100"><span className={anders ? 'rounded bg-[rgb(251_146_60/0.14)] px-1' : ''}>{v || '–'}</span></td>)}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-3 text-xs text-mist-500">{kannWeg ? `Zusammenführen behält den Kontakt in „${buch(ziel.buch)?.name}“, ergänzt fehlende Nummern und Adressen aus „${buch(weg.buch)?.name}“ und nimmt ihn dort heraus.` : `„${buch(weg.buch)?.name}“ darfst du nicht ändern. Fehlendes kommt nach „${buch(ziel.buch)?.name}“.`}</p>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <button type="button" className="nn-btn nn-btn-ghost" onClick={() => { S.doppelte = S.doppelte.filter((x) => x !== d); if (!doppelteSichtbar().length) S.freigabeNeu = 0; changed(); notiz('Gemerkt. nexfolk schlägt die beiden nicht wieder vor.') }}>Sind zwei Verschiedene</button>
                <button type="button" className="nn-btn nn-btn-accent" disabled={S.probe.offline} onClick={() => { const z = zusammenfuehren(d); if (z) notiz(`${anzeigeName(z)} steht jetzt nur noch in „${buch(z.buch)?.name}“.`) }}>{kannWeg ? 'Zusammenführen' : 'Fehlendes übernehmen'}</button>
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
  const ids = new Set(meineBuecher().map((b) => b.id))
  const ps = S.papierkorb.filter((k) => ids.has(k.buch))
  return (
    <Seite
      titel="Papierkorb"
      text="Gelöschte Kontakte bleiben 30 Tage. Wiederhergestellt kommen sie auch auf die Geräte zurück."
      rechts={ps.length ? <button type="button" className="nn-btn nn-btn-ghost" onClick={() => bestaetigen({ titel: 'Papierkorb leeren?', text: 'Die Kontakte sind dann endgültig weg und lassen sich nicht wiederherstellen.', ja: 'Endgültig löschen', gefahr: true, beiJa: () => { S.papierkorb = S.papierkorb.filter((k) => !ids.has(k.buch) || recht(buch(k.buch)) === 'lesen'); changed() } })}>Papierkorb leeren</button> : null}
    >
      {ps.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">Der Papierkorb ist leer.</p>
      ) : (
        <ul className="divide-y divide-ink-700 rounded-[12px] border border-ink-700 bg-ink-850">
          {ps.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <KontaktBild k={k} />
              <span className="min-w-0 flex-1"><span className="block font-semibold text-mist-100">{anzeigeName(k)}</span><span className="block text-xs text-mist-500">{buch(k.buch)?.name} · gelöscht am {k.geloescht} von {k.von === S.ich ? 'dir' : k.von === 'nora' ? 'Nora' : k.von} · noch {k.bleibt} Tage</span></span>
              <button type="button" className="nn-btn nn-btn-ghost" disabled={recht(buch(k.buch)) === 'lesen' || S.probe.offline} onClick={() => { S.papierkorb = S.papierkorb.filter((x) => x !== k); const { geloescht: _g, von: _v, bleibt: _b, ...rest } = k; void _g; void _v; void _b; S.kontakte.push(rest); changed(); notiz(`${anzeigeName(k)} ist wieder in „${buch(k.buch)?.name}“.`) }}>Wiederherstellen</button>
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
  const [q, setQ] = useState('')
  const t = suche(q)
  return (
    <Seite titel="Suchen" text="In allen Adressbüchern, die du siehst: Namen, Nummern auch ohne Leerzeichen, Mailadressen, Orte, Notizen und deine Etiketten.">
      <label className="mb-4 flex h-11 items-center gap-2 rounded-[9px] border border-edge bg-ink-900 px-3 focus-within:border-accent-700">
        <Search className="h-4 w-4 text-mist-500" aria-hidden />
        <input autoFocus className="h-full flex-1 bg-transparent text-[15px] text-mist-100 outline-none placeholder:text-mist-600" placeholder="Name, Nummer, Mail, Ort, Etikett" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Suchen" />
      </label>
      {q.trim() && (
        t.length ? (
          <ul className="divide-y divide-ink-700 rounded-[12px] border border-ink-700 bg-ink-850">
            {t.map((k) => (
              <li key={k.id}>
                <Link to={`/?k=${k.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-ink-800">
                  <KontaktBild k={k} />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-mist-100">{anzeigeName(k)}</span><span className="block truncate text-xs text-mist-500">{[k.tel[0]?.nr, k.adr[0]?.ort, ...pers(k).etiketten.map((e) => etikett(e)?.name)].filter(Boolean).join(' · ')} · {buch(k.buch)?.name}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[12px] border border-dashed border-ink-600 px-6 py-8 text-center text-sm text-mist-400">Nichts gefunden für „{q}“.</p>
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
  const s = S.einrichtung.schritte
  const umgezogen = S.quellen.some((q) => q.besitzer === S.ich && q.modus === 'umgezogen')
  const geteilt = eigeneBuecher().some((b) => b.besitzer === S.ich && b.freigaben.length)
  const handy = S.geraete.some((g) => g.besitzer === S.ich)
  const familie = eigeneBuecher().find((b) => b.besitzer === S.ich && b.freigaben.length) ?? eigeneBuecher().find((b) => b.besitzer === S.ich)
  return (
    <Seite titel="Erste Schritte" text="Von iCloud oder Google zu nexfolk, in fünf Schritten. Du kannst jederzeit zurück, nichts wird in iCloud oder Google gelöscht.">
      <ol className="space-y-3">
        <Schritt nr={1} fertig={umgezogen} titel="Kontakte umziehen">
          <p className="text-mist-400">nexfolk holt alle Kontakte einmal aus iCloud oder Google in ein eigenes Adressbuch, zum Beispiel „Privat“. Listen werden Etiketten.</p>
          {!umgezogen && <div className="flex flex-wrap gap-2"><button type="button" className="nn-btn nn-btn-accent" onClick={() => quelleDialog('icloud')}>Aus iCloud</button><button type="button" className="nn-btn nn-btn-ghost" onClick={() => quelleDialog('google')}>Aus Google</button></div>}
        </Schritt>
        <Schritt nr={2} fertig={geteilt} titel="Ein Adressbuch zum Teilen anlegen">
          <p className="text-mist-400">Zum Beispiel „Freunde und Familie“. Teile es mit deiner Familie oder deinem Team, darf ändern oder nur lesen.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="nn-btn nn-btn-ghost" onClick={buchHinzu}>Adressbuch anlegen</button>
            {familie && <button type="button" className="nn-btn nn-btn-ghost" onClick={() => teilenDialog(familie)}>„{familie.name}“ teilen</button>}
          </div>
        </Schritt>
        <Schritt nr={3} fertig={geteilt && s.geteilt} titel="Gemeinsame Kontakte hineinschieben">
          <p className="text-mist-400">In „Alle Kontakte“ oder „Privat“ oben rechts „Mehrere auswählen“, ankreuzen, „Verschieben“. Was du nicht verschiebst, bleibt privat. Haben andere dieselben Kontakte, führt nexfolk sie unter „Doppelte“ zusammen.</p>
          <Link className="nn-btn nn-btn-ghost inline-flex" to="/buch/privat">Privat öffnen</Link>
        </Schritt>
        <Schritt nr={4} fertig={handy} titel="nexfolk aufs Handy holen">
          <p className="text-mist-400">Unter „Auf iPhone und Co“ ein Gerät hinzufügen und die Adressbücher wählen. iPhone und Mac per QR-Code und Profil, Android mit DAVx5, Outlook mit CalDav Synchronizer.</p>
          <Link className="nn-btn nn-btn-ghost inline-flex" to="/settings/devices">Auf iPhone und Co</Link>
        </Schritt>
        <Schritt nr={5} fertig={s.icloudAus} titel="iCloud- oder Google-Kontakte auf dem Handy ausschalten">
          <p className="text-mist-400">Erst wenn nexfolk auf dem Handy alles zeigt: iPhone › Einstellungen › [dein Name] › iCloud › Kontakte aus und „Vom iPhone löschen“. Android: im Google-Konto den Kontakte-Abgleich aus. Danach steht jeder Kontakt nur noch einmal da. In iCloud bleiben die Kontakte als Sicherung liegen.</p>
          <label className="flex items-center gap-2 text-mist-200"><Check checked={s.icloudAus} onChange={(an) => { s.icloudAus = an; changed() }} />Erledigt</label>
        </Schritt>
      </ol>
      <div className="mt-5 flex flex-wrap justify-between gap-2">
        <p className="text-xs text-mist-500">Zurück geht jederzeit: unter „Adressbücher und Konten“ an der Quelle „Zurück nach iCloud“.</p>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={() => { S.einrichtung.gesehen = true; changed(); notiz('„Erste Schritte“ ist aus der Seitenleiste verschwunden. Du findest sie unter „Mitnehmen und umziehen“.') }}>Aus der Seitenleiste nehmen</button>
      </div>
    </Seite>
  )
}
