/**
 * One contact: what reaches every phone ("Auf dem Handy", only the standard fields of a vCard) and what stays in
 * nexfolk ("Nur in nexfolk": relations, anniversaries, the link to an account; "Nur für dich": favourite, labels, gift
 * ideas). Cards as nexfolk' settings draw them.
 */
import i18n from 'i18next'
import { Cake, CalendarHeart, Gift, Globe, Link2, Lock, Mail, MapPin, MoreHorizontal, Phone, Smartphone, Star, StickyNote, Tag } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Check } from '../components/Check'
import { Logo } from '../components/Logo'
import { Menu } from '../components/Menu'
import { KONTEN, type Kontakt, type KontoId } from './data'
import { bestaetigen, etikettWahl, verschiebenDialog } from './dialogs'
import { notiz } from './host'
import {
  alterAm, anzeigeName, buch, changed, darfAendern, datumLesen, etikett, hatPerson, kontakt, kontakteSichtbar, kontaktSichern, loeschen, naechster, pers, persoenlichSichern,
  quellName, recht, S, schreibbareBuecher, tageBis, vorname, type Datum,
} from './store'
import { BuchMark, KontaktBild } from './ui'

// The stored kinds stay as they are; only their labels (`folk.view.kind.…`) are spoken in the set language.
const ART: Record<string, string> = { handy: 'mobile', privat: 'home', arbeit: 'work', 'fax-privat': 'homeFax', 'fax-arbeit': 'workFax', pager: 'pager' }
const artText = (art: string) => (ART[art] ? i18n.t(`folk.view.kind.${ART[art]}`) : art)

/** "heute", "morgen", "in 12 Tagen" in the set language. */
const abstand = (n: number) => (n === 0 ? i18n.t('folk.view.soon.today') : n === 1 ? i18n.t('folk.view.soon.tomorrow') : i18n.t('folk.view.soon.inDays', { count: n }))

/** A day of a birthday or anniversary, with its year where it has one: "3. März 1980", "3 March 1980". */
function datumText(d: Datum): string {
  const day = new Date(2000, d.monat, d.tag)
  if (d.jahr) day.setFullYear(d.jahr)
  const locale = i18n.language.startsWith('de') ? 'de-DE' : 'en-GB'
  return day.toLocaleDateString(locale, d.jahr ? { day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long' })
}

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
  const { t } = useTranslation()
  const name = (x: Kontakt, voll = false) => (hatPerson(x) || x.firma ? anzeigeName(x, voll) : t('folk.view.noName'))
  const kontoName = (id: KontoId) => KONTEN[id]?.name ?? t('folk.view.unknown')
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
          <h1 className="text-2xl font-bold tracking-tight text-mist-100">{name(k, true)}</h1>
          {zusatz && <p className="text-sm text-mist-400">{zusatz}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Link to={`/buch/${b.id}`} className="inline-flex items-center gap-1.5 rounded-md bg-ink-800 px-2 py-0.5 text-[12px] font-semibold text-mist-200 hover:bg-ink-700">
              <BuchMark b={b} size={12} />
              {b.name}
              {b.freigaben.length > 0 && r === 'eigen' && <span className="font-normal text-mist-500">· {t('folk.view.sharedWith', { names: b.freigaben.map((f) => vorname(f.konto)).join(', ') })}</span>}
              {b.besitzer !== S.ich && <span className="font-normal text-mist-500">· {t('folk.view.from', { name: vorname(b.besitzer) })}</span>}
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
            aria-label={p.favorit ? t('folk.view.favourite.remove') : t('folk.view.favourite.add')}
            title={t('folk.view.favourite.title')}
            onClick={() => {
              p.favorit = !p.favorit
              changed()
              void persoenlichSichern(k)
            }}
          >
            <Star className={'h-4 w-4 ' + (p.favorit ? 'fill-current' : '')} aria-hidden />
          </button>
          <Link to={bearbeitenPfad} className={'nn-btn nn-btn-ghost ' + (S.probe.offline ? 'pointer-events-none opacity-40' : '')}>{t('folk.view.edit')}</Link>
          <button type="button" className="nn-btn nn-btn-ghost w-10 px-0" aria-label={t('folk.view.more')} onClick={(e) => setMenu(e.currentTarget)}>
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
      {menu && (
        <Menu anchor={menu} onClose={() => setMenu(null)} label={t('folk.view.more')}>
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { setMenu(null); etikettWahl([k.id]) }}>{t('folk.view.menu.labels')}</button>
          <button type="button" role="menuitem" className="nn-menu-item" disabled={!darf || schreibbareBuecher().length < 2} onClick={() => { setMenu(null); verschiebenDialog([k.id], () => undefined) }}>{t('folk.view.menu.move')}</button>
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
              if (await kontaktSichern(c)) notiz(t('folk.view.menu.copied', { book: ziel.name }))
            }}
          >
            {t('folk.view.menu.copy')}
          </button>
          <button type="button" role="menuitem" className="nn-menu-item" onClick={() => { setMenu(null); window.location.assign(`/api/contacts/${encodeURIComponent(k.id)}/vcard`) }}>{t('folk.view.menu.vcard')}</button>
          <div className="my-1 h-px bg-ink-700" />
          <button
            type="button"
            role="menuitem"
            className="nn-menu-item text-bad-500"
            disabled={!darf}
            onClick={() => {
              setMenu(null)
              bestaetigen({ titel: t('folk.view.menu.deleteTitle', { name: name(k) }), text: t(b.freigaben.length ? 'folk.view.menu.deleteTextShared' : 'folk.view.menu.deleteText', { book: b.name }), ja: t('folk.view.menu.deleteYes'), gefahr: true, beiJa: () => { loeschen([k.id]); navigate(zurueckPfad) } })
            }}
          >
            {t('folk.view.menu.delete')}
          </button>
          {!darf && <p className="px-2.5 py-1 text-xs text-mist-500">{b.mitlesen ? t('folk.view.menu.readAlong', { source: quellName(b) }) : t('folk.view.menu.readOnly', { name: vorname(b.besitzer) })}</p>}
        </Menu>
      )}

      {r === 'lesen' && (
        <p className="flex items-start gap-2 rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-2.5 text-sm text-mist-200">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {b.mitlesen ? t('folk.view.banner.source', { book: b.name, source: quellName(b) }) : t('folk.view.banner.owner', { book: b.name, name: kontoName(b.besitzer) })} {t('folk.view.banner.yours')}
        </p>
      )}

      <div className="grid gap-4 @min-[760px]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] @min-[760px]:items-start">
        <Karte icon={<Smartphone className={I} aria-hidden />} titel={t('folk.view.onPhone.title')} fuss={b.mitlesen ? t('folk.view.onPhone.fromSource', { source: quellName(b) }) : t('folk.view.onPhone.fromBook', { book: b.name })}>
          {handyLeer && <p className="px-4 pb-3 text-sm text-mist-500">{t('folk.view.onPhone.empty')}</p>}
          {k.spitz && <Zeile art={t('folk.view.onPhone.nickname')}>{k.spitz}</Zeile>}
          {k.tel.map((nr, i) => <Zeile key={'t' + i} art={artText(nr.art)} icon={<Phone className={I} aria-hidden />}><a className="font-medium text-accent-400 hover:underline" href={`tel:${nr.nr.replace(/\s/g, '')}`}>{nr.nr}</a></Zeile>)}
          {k.mail.map((m, i) => <Zeile key={'m' + i} art={artText(m.art)} icon={<Mail className={I} aria-hidden />}><a className="font-medium text-accent-400 hover:underline" href={`mailto:${m.adr}`}>{m.adr}</a></Zeile>)}
          {k.adr.map((a, i) => <Zeile key={'a' + i} art={artText(a.art)} icon={<MapPin className={I} aria-hidden />}>{a.str}<br />{a.plz} {a.ort}{a.land !== 'Deutschland' && <><br />{a.land}</>}</Zeile>)}
          {k.web.map((w, i) => <Zeile key={'w' + i} art={artText(w.art)} icon={<Globe className={I} aria-hidden />}><a className="font-medium text-accent-400 hover:underline" href={w.url} target="_blank" rel="noreferrer">{w.url.replace(/^https?:\/\//, '')}</a></Zeile>)}
          {g && (
            <Zeile art={t('folk.view.birthday.title')} icon={<Cake className={I} aria-hidden />}>
              {g.jahr ? (
                <>
                  {datumText(g)} · <strong className="text-accent-400">{t('folk.view.birthday.turns', { age: alterAm(g) })}</strong>{' '}
                  {tageBis(naechster(g)) <= 60 && <span className="text-mist-500">({abstand(tageBis(naechster(g)))})</span>}
                  {S.verbindungen.nextime.an && <span className="block text-xs text-mist-500">{t('folk.view.birthday.inNextime')}</span>}
                </>
              ) : (
                <>
                  {datumText(g)} <span className="text-mist-500">· {t('folk.view.birthday.yearUnknown')}</span>
                  <span className="block text-xs text-warn-500">{t('folk.view.birthday.noYear')}</span>
                </>
              )}
            </Zeile>
          )}
          {k.notiz && <Zeile art={t('folk.view.onPhone.note')} icon={<StickyNote className={I} aria-hidden />}><span className="whitespace-pre-line">{k.notiz}</span></Zeile>}
        </Karte>

        <div className="space-y-4">
          <Karte icon={<Logo size={14} />} titel={t('folk.view.onlyHere.title')} rechts={darf ? <Link to={bearbeitenPfad} className="text-[12.5px] font-semibold tracking-normal text-accent-400 normal-case hover:underline">{t('folk.view.onlyHere.add')}</Link> : null}>
            {k.bez.length === 0 && k.tage.length === 0 && !k.konto && <p className="px-4 pb-3 text-sm text-mist-500">{t('folk.view.onlyHere.empty')}</p>}
            {k.bez.map((x, i) => {
              const z = kontakt(x.kontakt)
              const sieht = z && kontakteSichtbar().includes(z)
              return (
                <div key={i} className="flex items-center gap-2.5 px-4 py-1.5 text-sm">
                  {z ? <KontaktBild k={z} size={26} /> : null}
                  <span className="min-w-0 flex-1 truncate">{sieht ? <Link className="font-semibold text-mist-100 hover:text-accent-400" to={`/?k=${z!.id}`}>{name(z!)}</Link> : <span className="text-mist-300">{z ? name(z) : '?'}</span>}</span>
                  <span className="text-mist-500">{x.art}</span>
                </div>
              )
            })}
            {k.tage.map((tag, i) => {
              const d = datumLesen(tag.datum)
              if (!d) return null
              return (
                <div key={'j' + i} className="flex items-center gap-2.5 px-4 py-1.5 text-sm">
                  <CalendarHeart className="h-4 w-4 text-accent-400" aria-hidden />
                  <span className="flex-1 text-mist-100">{tag.art} · {datumText(d)}</span>
                  <span className="text-mist-500">{d.jahr ? `${t('folk.view.onlyHere.nth', { count: alterAm(d) ?? 0 })} · ` : ''}{abstand(tageBis(naechster(d)))}</span>
                </div>
              )
            })}
            {k.konto && (
              <div className="px-4 py-2 text-sm">
                <p className="text-mist-100">{t('folk.view.onlyHere.accountStart')} <strong>{kontoName(k.konto)}</strong> {t('folk.view.onlyHere.accountEnd')}</p>
                <p className="text-xs text-mist-500">{t('folk.view.onlyHere.accountHint')}</p>
              </div>
            )}
            <div className="h-2" />
          </Karte>

          <Karte icon={<Gift className={I} aria-hidden />} titel={t('folk.view.gifts.title')} rechts={<span className="flex items-center gap-1 text-[11px] font-semibold tracking-normal normal-case"><Lock className="h-3 w-3" aria-hidden />{t('folk.view.gifts.onlyYou')}</span>}>
            {p.ideen.length === 0 && <p className="px-4 pb-1 text-sm text-mist-500">{t('folk.view.gifts.empty')}</p>}
            {p.ideen.map((x, i) => (
              <label key={i} className="flex items-center gap-2.5 px-4 py-1.5 text-sm">
                <Check checked={x.erledigt} onChange={(an) => { x.erledigt = an; x.jahr = an ? new Date().getFullYear() : undefined; changed(); void persoenlichSichern(k) }} aria-label={x.erledigt ? t('folk.view.gifts.reopen') : t('folk.view.gifts.given')} />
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
              <input className="nn-field h-9" placeholder={t('folk.view.gifts.placeholder')} value={idee} onChange={(e) => setIdee(e.target.value)} aria-label={t('folk.view.gifts.new')} />
              <button className="nn-btn nn-btn-ghost h-9 px-3">{t('folk.view.gifts.add')}</button>
            </form>
          </Karte>

          <Karte icon={<Tag className={I} aria-hidden />} titel={t('folk.view.labels.title')} rechts={<button type="button" className="text-[12.5px] font-semibold tracking-normal text-accent-400 normal-case hover:underline" onClick={() => etikettWahl([k.id])}>{t('folk.view.labels.change')}</button>}>
            <p className="px-4 pb-3 text-sm text-mist-300">{p.etiketten.length ? p.etiketten.map((id) => etikett(id)?.name).filter(Boolean).join(', ') : t('folk.view.labels.none')}</p>
          </Karte>

          {k.apps.some((a) => a.app === 'nexmail' || (S.verbindungen as Record<string, { an: boolean }>)[a.app]?.an) && (
            <Karte icon={<Link2 className={I} aria-hidden />} titel={t('folk.view.apps.title')}>
              {k.apps.filter((a) => a.app === 'nexmail' || (S.verbindungen as Record<string, { an: boolean }>)[a.app]?.an).map((a, i) => (
                <div key={i} className="flex items-center gap-2.5 border-t border-ink-700/60 px-4 py-2 text-sm first-of-type:border-t-0">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold text-white" style={{ background: { nextime: '#4a6491', nextasks: '#38a9c4', nexmail: '#0f766e', nexpaper: '#9a6a3a' }[a.app] }}>{a.app[3].toUpperCase()}</span>
                  <span className="min-w-0 flex-1"><span className="block text-mist-100">{a.text}</span><span className="block text-xs text-mist-500">{a.app} · {a.zusatz}</span></span>
                  <button type="button" className="nn-btn-quiet text-[13px]" onClick={() => notiz(t('folk.view.apps.mockOpen', { app: a.app }))}>{a.rechts}</button>
                </div>
              ))}
            </Karte>
          )}
        </div>
      </div>
      <p className="px-1 text-xs text-mist-600">
        {b.name}
        {k.geaendert ? ' · ' + t('folk.view.changedBy', { name: kontoName(k.geaendert.von), day: k.geaendert.am }) : ''}
      </p>
    </div>
  )
}
