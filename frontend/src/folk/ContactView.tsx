/**
 * One contact: what reaches every phone ("Auf dem Handy", only the standard fields of a vCard) and what stays in
 * nexfolk ("Nur in nexfolk": relations, anniversaries, the link to an account; "Nur für dich": favourite, labels, gift
 * ideas). Cards as nexfolk' settings draw them.
 */
import { Cake, CalendarHeart, Gift, Globe, Link2, Lock, Mail, MapPin, MoreHorizontal, Phone, Smartphone, Star, StickyNote, Tag } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { Check } from '../components/Check'
import { Logo } from '../components/Logo'
import { Menu } from '../components/Menu'
import { KONTEN, type Kontakt } from './data'
import { bestaetigen, etikettWahl, verschiebenDialog } from './dialogs'
import { notiz } from './host'
import {
  abstand, alterAm, anzeigeName, buch, changed, darfAendern, datumLesen, datumText, etikett, kontakt, kontakteSichtbar, kontaktSichern, loeschen, naechster, pers, persoenlichSichern,
  quellName, recht, S, schreibbareBuecher, tageBis, vorname,
} from './store'
import { BuchMark, KontaktBild } from './ui'

const TEL_ART: Record<string, string> = { handy: 'Handy', privat: 'privat', arbeit: 'Arbeit', 'fax-privat': 'Fax privat', 'fax-arbeit': 'Fax Arbeit', pager: 'Pager' }
const PA: Record<string, string> = { privat: 'privat', arbeit: 'Arbeit' }

function Karte({ icon, titel, rechts, children, fuss }: { icon: ReactNode; titel: string; rechts?: ReactNode; children: ReactNode; fuss?: ReactNode }) {
  return (
    <section className="rounded-[12px] border border-ink-700 bg-ink-850">
      <div className="flex items-center gap-2 px-4 pt-3 pb-1.5 text-[11.5px] font-semibold tracking-[0.06em] text-mist-500 uppercase">
        {icon}
        <span className="flex-1">{titel}</span>
        {rechts}
      </div>
      {children}
      {fuss && <div className="border-t border-ink-700 px-4 py-2 text-xs text-mist-500">{fuss}</div>}
    </section>
  )
}
function Zeile({ art, children, icon }: { art: string; children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-3 border-t border-ink-700/60 px-4 py-2 text-sm first-of-type:border-t-0">
      <span className="flex items-center gap-1.5 text-[12.5px] text-mist-500">{icon}{art}</span>
      <span className="min-w-0 text-mist-100 [overflow-wrap:anywhere]">{children}</span>
    </div>
  )
}
const I = 'h-3.5 w-3.5 shrink-0'

export function ContactView({ k, zurueckPfad }: { k: Kontakt; zurueckPfad: string }) {
  const navigate = useNavigate()
  const [menu, setMenu] = useState<HTMLElement | null>(null)
  const [idee, setIdee] = useState('')
  const b = buch(k.buch)!
  const r = recht(b)
  const p = pers(k)
  const darf = darfAendern(k)
  const g = datumLesen(k.geb)
  const zusatz = [k.position, k.vor || k.nach ? k.firma : '', k.abteilung].filter(Boolean).join(' · ')
  const bearbeitenPfad = `${zurueckPfad}?k=${encodeURIComponent(k.id)}&bearbeiten=1`
  const handyLeer = !(k.tel.length || k.mail.length || k.adr.length || k.web.length || g || k.notiz || k.spitz)

  return (
    <div className="@container mx-auto w-full max-w-5xl space-y-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-start gap-4">
        <KontaktBild k={k} size={64} />
        <div className="min-w-[200px] flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-mist-100">{anzeigeName(k, true)}</h1>
          {zusatz && <p className="text-sm text-mist-400">{zusatz}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Link to={`/buch/${b.id}`} className="inline-flex items-center gap-1.5 rounded-md bg-ink-800 px-2 py-0.5 text-[12px] font-semibold text-mist-200 hover:bg-ink-700">
              <BuchMark b={b} size={12} />
              {b.name}
              {b.freigaben.length > 0 && r === 'eigen' && <span className="font-normal text-mist-500">· geteilt mit {b.freigaben.map((f) => vorname(f.konto)).join(', ')}</span>}
              {b.besitzer !== S.ich && <span className="font-normal text-mist-500">· von {vorname(b.besitzer)}</span>}
            </Link>
            {p.etiketten.map((id) =>
              etikett(id) ? (
                <Link key={id} to={`/etikett/${id}`} className="inline-flex items-center gap-1.5 rounded-md bg-ink-800 px-2 py-0.5 text-[12px] text-accent-400 hover:bg-ink-700">
                  <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: etikett(id)!.farbe }} />
                  {etikett(id)!.name}
                </Link>
              ) : null,
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={'nn-btn nn-btn-ghost w-10 px-0 ' + (p.favorit ? 'border-warn-500 text-warn-500' : '')}
            aria-pressed={p.favorit}
            aria-label={p.favorit ? 'Kein Favorit mehr' : 'Zu Favoriten'}
            title="Favorit · nur für dich"
            onClick={() => {
              p.favorit = !p.favorit
              changed()
              void persoenlichSichern(k)
            }}
          >
            <Star className={'h-4 w-4 ' + (p.favorit ? 'fill-current' : '')} aria-hidden />
          </button>
          <Link to={bearbeitenPfad} className={'nn-btn nn-btn-ghost ' + (S.probe.offline ? 'pointer-events-none opacity-40' : '')}>Bearbeiten</Link>
          <button type="button" className="nn-btn nn-btn-ghost w-10 px-0" aria-label="Mehr" onClick={(e) => setMenu(e.currentTarget)}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)} label="Mehr">
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { setMenu(null); etikettWahl([k.id]) }}>Etiketten …</button>
          <button type="button" role="menuitem" className="nn-menu-item" disabled={!darf || schreibbareBuecher().length < 2} onClick={() => { setMenu(null); verschiebenDialog([k.id], () => undefined) }}>In anderes Adressbuch verschieben …</button>
          <button
            type="button"
            role="menuitem"
            className="nn-menu-item"
            disabled={schreibbareBuecher().length < 2}
            onClick={async () => {
              setMenu(null)
              const ziel = schreibbareBuecher().find((x) => x.id !== k.buch)
              if (!ziel) return
              const c: Kontakt = { ...JSON.parse(JSON.stringify(k)), id: '', buch: ziel.id }
              if (await kontaktSichern(c)) notiz(`Kopie in „${ziel.name}“. Auf Geräten mit beiden Adressbüchern steht der Kontakt jetzt zweimal.`)
            }}
          >
            In anderes Adressbuch kopieren
          </button>
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { setMenu(null); window.location.assign(`/api/contacts/${encodeURIComponent(k.id)}/vcard`) }}>Als vCard laden</button>
          <div className="my-1 h-px bg-ink-700" />
          <button
            type="button"
            role="menuitem"
            className="nn-menu-item text-bad-500"
            disabled={!darf}
            onClick={() => {
              setMenu(null)
              bestaetigen({ titel: `${anzeigeName(k)} löschen?`, text: `Der Kontakt verschwindet aus „${b.name}“${b.freigaben.length ? ' für alle, mit denen es geteilt ist,' : ''} und von allen Geräten. Im Papierkorb bleibt er 30 Tage.`, ja: 'Löschen', gefahr: true, beiJa: () => { loeschen([k.id]); navigate(zurueckPfad) } })
            }}
          >
            Löschen …
          </button>
          {!darf && <p className="px-2.5 py-1 text-xs text-mist-500">{b.mitlesen ? `Aus ${quellName(b)} mitgelesen, nur lesen.` : `Nur lesen: Ändern darf ${vorname(b.besitzer)}.`}</p>}
        </Menu>
      )}

      {r === 'lesen' && (
        <p className="flex items-start gap-2 rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-2.5 text-sm text-mist-200">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {b.mitlesen ? `„${b.name}“ wird aus ${quellName(b)} nur gelesen. Ändern geht in ${quellName(b)}.` : `„${b.name}“ gehört ${(KONTEN[b.besitzer]?.name ?? 'Unbekannt')}. Du darfst lesen.`} Favorit, Etiketten und Geschenkideen gehören dir und lassen sich trotzdem setzen.
        </p>
      )}

      <div className="grid gap-4 @min-[760px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @min-[760px]:items-start">
        <Karte icon={<Smartphone className={I} aria-hidden />} titel="Auf dem Handy" fuss={b.mitlesen ? `Kommt direkt von ${quellName(b)} aufs Handy, nicht über nexfolk.` : `Kommt auf jedes Gerät, das „${b.name}“ hat.`}>
          {handyLeer && <p className="px-4 pb-3 text-sm text-mist-500">Keine Felder fürs Handy.</p>}
          {k.spitz && <Zeile art="Spitzname">{k.spitz}</Zeile>}
          {k.tel.map((t, i) => <Zeile key={'t' + i} art={TEL_ART[t.art]} icon={<Phone className={I} aria-hidden />}><a className="font-medium text-accent-400 hover:underline" href={`tel:${t.nr.replace(/\s/g, '')}`}>{t.nr}</a></Zeile>)}
          {k.mail.map((m, i) => <Zeile key={'m' + i} art={PA[m.art]} icon={<Mail className={I} aria-hidden />}><a className="font-medium text-accent-400 hover:underline" href={`mailto:${m.adr}`}>{m.adr}</a></Zeile>)}
          {k.adr.map((a, i) => <Zeile key={'a' + i} art={PA[a.art]} icon={<MapPin className={I} aria-hidden />}>{a.str}<br />{a.plz} {a.ort}{a.land !== 'Deutschland' && <><br />{a.land}</>}</Zeile>)}
          {k.web.map((w, i) => <Zeile key={'w' + i} art={PA[w.art]} icon={<Globe className={I} aria-hidden />}><a className="font-medium text-accent-400 hover:underline" href={w.url} target="_blank" rel="noreferrer">{w.url.replace(/^https?:\/\//, '')}</a></Zeile>)}
          {g && (
            <Zeile art="Geburtstag" icon={<Cake className={I} aria-hidden />}>
              {g.jahr ? (
                <>
                  {datumText(g)} · <strong className="text-accent-400">wird {alterAm(g)}</strong>{' '}
                  {tageBis(naechster(g)) <= 60 && <span className="text-mist-500">({abstand(tageBis(naechster(g)))})</span>}
                  {S.verbindungen.nextime.an && <span className="block text-xs text-mist-500">steht in nextime im Kalender „Geburtstage“</span>}
                </>
              ) : (
                <>
                  {datumText(g)} <span className="text-mist-500">· Jahr unbekannt</span>
                  <span className="block text-xs text-warn-500">Ohne Jahr bleibt der Geburtstag in nexfolk. Aufs Handy kommt er nicht, weil jedes Gerät ihn anders schreibt.</span>
                </>
              )}
            </Zeile>
          )}
          {k.notiz && <Zeile art="Notiz" icon={<StickyNote className={I} aria-hidden />}><span className="whitespace-pre-line">{k.notiz}</span></Zeile>}
        </Karte>

        <div className="space-y-4">
          <Karte icon={<Logo size={14} />} titel="Nur in nexfolk" rechts={darf ? <Link to={bearbeitenPfad} className="text-[12.5px] font-semibold tracking-normal text-accent-400 normal-case hover:underline">Ergänzen</Link> : null}>
            {k.bez.length === 0 && k.tage.length === 0 && !k.konto && <p className="px-4 pb-3 text-sm text-mist-500">Noch keine Beziehungen und Jahrestage.</p>}
            {k.bez.map((x, i) => {
              const z = kontakt(x.kontakt)
              const sieht = z && kontakteSichtbar().includes(z)
              return (
                <div key={i} className="flex items-center gap-2.5 px-4 py-1.5 text-sm">
                  {z ? <KontaktBild k={z} size={26} /> : null}
                  <span className="min-w-0 flex-1 truncate">{sieht ? <Link className="font-semibold text-mist-100 hover:text-accent-400" to={`/?k=${z!.id}`}>{anzeigeName(z!)}</Link> : <span className="text-mist-300">{z ? anzeigeName(z) : '?'}</span>}</span>
                  <span className="text-mist-500">{x.art}</span>
                </div>
              )
            })}
            {k.tage.map((t, i) => {
              const d = datumLesen(t.datum)
              if (!d) return null
              return (
                <div key={'j' + i} className="flex items-center gap-2.5 px-4 py-1.5 text-sm">
                  <CalendarHeart className="h-4 w-4 text-accent-400" aria-hidden />
                  <span className="flex-1 text-mist-100">{t.art} · {datumText(d)}</span>
                  <span className="text-mist-500">{d.jahr ? `${alterAm(d)}. · ` : ''}{abstand(tageBis(naechster(d)))}</span>
                </div>
              )
            })}
            {k.konto && (
              <div className="px-4 py-2 text-sm">
                <p className="text-mist-100">Ist das Konto von <strong>{(KONTEN[k.konto]?.name ?? 'Unbekannt')}</strong> in nexfolk.</p>
                <p className="text-xs text-mist-500">Nur ein Hinweis, wer wer ist. Erwähnungen und Mitteilungen laufen in jeder App über ihre eigenen Konten.</p>
              </div>
            )}
            <div className="h-2" />
          </Karte>

          <Karte icon={<Gift className={I} aria-hidden />} titel="Geschenkideen" rechts={<span className="flex items-center gap-1 text-[11px] font-semibold tracking-normal normal-case"><Lock className="h-3 w-3" aria-hidden />nur für dich</span>}>
            {p.ideen.length === 0 && <p className="px-4 pb-1 text-sm text-mist-500">Noch keine Ideen.</p>}
            {p.ideen.map((x, i) => (
              <label key={i} className="flex items-center gap-2.5 px-4 py-1.5 text-sm">
                <Check checked={x.erledigt} onChange={(an) => { x.erledigt = an; x.jahr = an ? new Date().getFullYear() : undefined; changed(); void persoenlichSichern(k) }} aria-label={x.erledigt ? 'Wieder offen' : 'Verschenkt'} />
                <span className={x.erledigt ? 'text-mist-500 line-through' : 'text-mist-100'}>{x.text}{x.jahr ? ` · ${x.jahr}` : ''}</span>
              </label>
            ))}
            <form
              className="flex gap-2 px-4 pt-1.5 pb-3"
              onSubmit={(e) => {
                e.preventDefault()
                if (!idee.trim()) return
                p.ideen.push({ text: idee.trim(), erledigt: false })
                setIdee('')
                changed()
                void persoenlichSichern(k)
              }}
            >
              <input className="nn-field h-9" placeholder="Idee notieren" value={idee} onChange={(e) => setIdee(e.target.value)} aria-label="Neue Geschenkidee" />
              <button className="nn-btn nn-btn-ghost h-9 px-3">Hinzufügen</button>
            </form>
          </Karte>

          <Karte icon={<Tag className={I} aria-hidden />} titel="Etiketten" rechts={<button type="button" className="text-[12.5px] font-semibold tracking-normal text-accent-400 normal-case hover:underline" onClick={() => etikettWahl([k.id])}>Ändern</button>}>
            <p className="px-4 pb-3 text-sm text-mist-300">{p.etiketten.length ? p.etiketten.map((id) => etikett(id)?.name).filter(Boolean).join(', ') : 'Keine. Etiketten gehören nur dir und kommen auf kein Handy.'}</p>
          </Karte>

          {k.apps.some((a) => a.app === 'nexmail' || (S.verbindungen as Record<string, { an: boolean }>)[a.app]?.an) && (
            <Karte icon={<Link2 className={I} aria-hidden />} titel="In den anderen Apps">
              {k.apps.filter((a) => a.app === 'nexmail' || (S.verbindungen as Record<string, { an: boolean }>)[a.app]?.an).map((a, i) => (
                <div key={i} className="flex items-center gap-2.5 border-t border-ink-700/60 px-4 py-2 text-sm first-of-type:border-t-0">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white" style={{ background: { nextime: '#4a6491', nextasks: '#38a9c4', nexmail: '#0f766e', nexpaper: '#9a6a3a' }[a.app] }}>{a.app[3].toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><span className="block text-mist-100">{a.text}</span><span className="block text-xs text-mist-500">{a.app} · {a.zusatz}</span></span>
                  <button type="button" className="nn-btn-quiet text-[13px]" onClick={() => notiz(`Attrappe: würde ${a.app} an dieser Stelle öffnen.`)}>{a.rechts}</button>
                </div>
              ))}
            </Karte>
          )}
        </div>
      </div>
      <p className="px-1 text-xs text-mist-600">
        {b.name}
        {k.geaendert ? ` · zuletzt geändert von ${(KONTEN[k.geaendert.von]?.name ?? 'Unbekannt')} am ${k.geaendert.am}` : ''}
      </p>
    </div>
  )
}
