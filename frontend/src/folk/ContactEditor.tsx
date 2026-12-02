/**
 * A contact to make or change, in three parts: "Auf dem Handy" (only the standard fields of a vCard), "Nur in nexfolk"
 * (relations, anniversaries, account) and "Nur für dich" (favourite, labels, gift ideas). What someone may not change
 * stays locked, with the reason above it. A relation reads "<person> ist <kind>": what the other person is to this
 * contact; the line under it says what the other person will say back (`beziehungen.ts`).
 */
import { Crop, Lock, Smartphone, Star, X } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Check } from '../components/Check'
import { Dialog } from '../components/Dialog'
import { Logo } from '../components/Logo'
import { fotoAusImmich, immichRequest, useImmich } from '../immich/api'
import { problemText } from '../lib/errors'
import { ImmichMark, ImmichPicker } from '../vendor/neximmich'
import { type Ausschnitt, type Bildvorlage } from './ausschnitt'
import { alsBlob, Bildausschnitt } from './Bildausschnitt'
import { KONTEN, type Adr, type Kontakt, type KontoId, type Mail, type PaArt, type Persoenlich, type Tel, type TelArt, type Web } from './data'
import { notiz, oeffnen } from './host'
import { adrGefuellt, folkApi } from './api'
import { bezGeaendert, geschlechtVon, hatLuecke, spracheVon, vorschau as bezVorschau, vorschlaege } from './beziehungen'
import { anzeigeName, buch, datumLesen, gebAus, type GebTeile, hatPerson, etiketten, fotoSetzen, kontakt, kontakteSichtbar, kontaktSichern, leererKontakt, quellName, recht, S, schreibbareBuecher, sortName, vorname } from './store'
import { KontaktBild } from './ui'

// The stored kinds stay as they are; only their labels (`folk.editor.kind.…`) are spoken in the set language.
const TEL_ART: [TelArt, string][] = [['handy', 'mobile'], ['privat', 'home'], ['arbeit', 'work'], ['fax-privat', 'homeFax'], ['fax-arbeit', 'workFax'], ['pager', 'pager']]
const PA_ART: [PaArt, string][] = [['privat', 'home'], ['arbeit', 'work']]

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T
/** Whether the other side of a relation can be written on this person: a book the account may change, not read along. */
const gegenseiteSchreibbar = (z: Kontakt) => {
  const zb = buch(z.buch)
  return Boolean(zb && !zb.mitlesen && recht(zb) !== 'lesen')
}

function Teil({ icon, titel, hinweis, children }: { icon: ReactNode; titel: string; hinweis: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 rounded-[12px] border border-ink-700 bg-ink-850 p-4">
      <legend className="sr-only">{titel}</legend>
      <div className="mb-3 flex items-center gap-2 text-[11.5px] font-semibold tracking-[0.06em] text-mist-500 uppercase">
        {icon}
        <span className="flex-1">{titel}</span>
        <span className="font-medium tracking-normal normal-case">{hinweis}</span>
      </div>
      <div className="space-y-3">{children}</div>
    </fieldset>
  )
}
function Unter({ children }: { children: ReactNode }) {
  return <h3 className="pt-2 text-[11px] font-semibold tracking-[0.06em] text-mist-500 uppercase">{children}</h3>
}
function Eingabe({ label, wert, setzen, aus, platz, typ = 'text' }: { label: string; wert: string; setzen: (v: string) => void; aus?: boolean; platz?: string; typ?: string }) {
  return (
    <label className="block min-w-0 text-sm">
      <span className="font-medium text-mist-100">{label}</span>
      <input type={typ} className="nn-field mt-1 disabled:opacity-60" value={wert} placeholder={platz} disabled={aus} onChange={(e) => setzen(e.target.value)} />
    </label>
  )
}
function Weg({ onClick, aus, label }: { onClick: () => void; aus?: boolean; label: string }) {
  return (
    <button type="button" onClick={onClick} disabled={aus} aria-label={label} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] text-mist-500 hover:bg-ink-800 hover:text-mist-100 disabled:opacity-40">
      <X className="h-4 w-4" aria-hidden />
    </button>
  )
}
function Mehr({ onClick, aus, children }: { onClick: () => void; aus?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="nn-btn-quiet text-[13px] disabled:opacity-40" disabled={aus} onClick={onClick}>
      + {children}
    </button>
  )
}

const monatsNamen = (sprache: string) => Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(sprache, { month: 'long' }).format(new Date(2000, i, 1)))

export function ContactEditor({ id, vorgabeBuch, vorgabeEtikett, zurueck }: { id?: string; vorgabeBuch?: string; vorgabeEtikett?: string; zurueck: string }) {
  const navigate = useNavigate()
  const { t, i18n } = useTranslation()
  const name = (k: Kontakt, voll = false) => (hatPerson(k) || k.firma ? anzeigeName(k, voll) : t('folk.editor.noName'))
  const orig = id ? kontakt(id) : undefined
  // The version the form was filled from: its etag goes along when saving, so that a change somebody made since
  // (loaded in the meantime, every 30 seconds and on focus) is a conflict, not silently written over. Rights and the
  // personal part follow the version loaded last.
  const [geoeffnet] = useState(() => orig?.etag)
  const [e, setE] = useState<Kontakt>(() => {
    if (orig) return copy(orig)
    const neu = leererKontakt(vorgabeBuch ?? '')
    if (vorgabeEtikett) neu.pers[S.ich]!.etiketten = [vorgabeEtikett]
    return neu
  })
  // The relations as opened: only a change of them (or a gap to fill on the other side) sends them along, so that an
  // editor opened before somebody else's relation reached this contact does not take it away again.
  const [bezOffen] = useState(() => copy(e.bez))
  const [p, setP] = useState<Persoenlich>(() => copy(e.pers[S.ich] ?? { ideen: [], etiketten: [], favorit: false }))
  const [fehler, setFehler] = useState('')
  const [dirty, setDirty] = useState(false)
  /** The photo chosen here: a picture with the square chosen in it, `null` to remove the card's photo, `undefined`
   * unchanged. Every photo goes through "Bildausschnitt" first, a file as well as one from Immich. */
  const [foto, setFoto] = useState<{ bild: Blob; vorlage: Bildvorlage; ausschnitt: Ausschnitt } | null | undefined>(undefined)
  const vorschau = foto ? foto.vorlage.picture : undefined
  const immich = useImmich()
  const [holt, setHolt] = useState(false)
  const dateiwahl = useRef<HTMLInputElement>(null)
  const hatFoto = foto !== undefined ? foto !== null : Boolean(e.foto)
  /** Something to save: a field, or a photo chosen, removed or cut anew (finding of the live test, 02.12.2026: with
   * only a new photo the button at the bottom stayed grey). */
  const geaendert = dirty || foto !== undefined
  const schnitt = foto ? { a: foto.ausschnitt, breite: foto.vorlage.width, hoehe: foto.vorlage.height } : undefined
  const b = buch(e.buch)
  const std = !orig || recht(buch(orig.buch)) !== 'lesen'
  const gem = !orig || buch(orig.buch)?.besitzer === S.ich || recht(buch(orig.buch)) === 'aendern'
  const g = datumLesen(e.geb)
  // The birthday is typed in three parts of its own, not in the browser's date box: that one knows no date without a
  // year, reports a half typed date as none and so cleared the birthday and locked "year unknown" while typing.
  const [gt, setGt] = useState<GebTeile>(() => ({ tag: g ? String(g.tag) : '', monat: g ? String(g.monat + 1) : '', jahr: g?.jahr ? String(g.jahr) : '', ohneJahr: Boolean(g && !g.jahr) }))
  const gebSetzen = (patch: Partial<GebTeile>) => {
    const n = { ...gt, ...patch }
    setGt(n)
    const r = gebAus(n)
    set({ geb: 'geb' in r ? r.geb : e.geb })
  }

  const set = (patch: Partial<Kontakt>) => {
    setE({ ...e, ...patch })
    setDirty(true)
  }
  const setPers = (patch: Partial<Persoenlich>) => {
    setP({ ...p, ...patch })
    setDirty(true)
  }
  function liste<T>(feld: 'tel' | 'mail' | 'adr' | 'web', i: number, patch: Partial<T>) {
    const l = [...(e[feld] as T[])]
    l[i] = { ...l[i], ...patch }
    set({ [feld]: l } as Partial<Kontakt>)
  }
  function weg(feld: 'tel' | 'mail' | 'adr' | 'web' | 'bez' | 'tage', i: number) {
    set({ [feld]: (e[feld] as unknown[]).filter((_, j) => j !== i) } as Partial<Kontakt>)
  }

  const abbrechen = () => navigate(zurueck)
  const [laeuft, setLaeuft] = useState(false)
  const sichern = async (trotz = false) => {
    if (!e.vor.trim() && !e.nach.trim() && !e.firma.trim()) return setFehler(t('folk.editor.error.noName'))
    const kaputt = e.mail.find((m) => m.adr.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.adr.trim()))
    if (kaputt) return setFehler(t('folk.editor.error.badMail', { address: kaputt.adr }))
    if (!e.buch) return setFehler(t('folk.editor.error.noBook'))
    const gr = gebAus(gt)
    if ('fehler' in gr) return setFehler(t(`folk.editor.birthday.error.${gr.fehler}`))
    const fertig: Kontakt = {
      ...e,
      geb: gr.geb,
      tel: e.tel.filter((x) => x.nr.trim()),
      mail: e.mail.filter((m) => m.adr.trim()),
      adr: e.adr.filter(adrGefuellt),
      web: e.web.filter((w) => w.url.trim()),
      bez: e.bez.filter((x) => x.kontakt),
      tage: e.tage.filter((x) => x.datum),
      pers: { ...(orig?.pers ?? {}), [S.ich]: { ...p, ideen: p.ideen.filter((x) => x.text.trim()) } },
    }
    setLaeuft(true)
    // Only the photo changed: the card's fields stay as they are (no new version for every phone).
    const bezSenden = !orig || bezGeaendert(fertig.bez, bezOffen) || hatLuecke(orig.id, fertig.bez, kontakt, gegenseiteSchreibbar)
    const gesichert = orig && !dirty && foto !== undefined ? orig : await kontaktSichern(fertig, orig && { ...orig, etag: geoeffnet }, trotz, bezSenden)
    if (gesichert === 'konflikt') {
      setLaeuft(false)
      return konflikt()
    }
    if (!gesichert) return setLaeuft(false)
    const fotoGut = foto === undefined || (await fotoSetzen(gesichert.id, foto ? foto.bild : null, foto?.ausschnitt))
    setLaeuft(false)
    // A refused photo of a contact that exists already: stay, its reason shows; a new contact exists now anyway.
    if (!fotoGut && orig) return
    if (fotoGut) notiz(orig ? t('folk.editor.saved') : t('folk.editor.created', { name: name(gesichert), book: buch(gesichert.buch)?.name }))
    const pfad = zurueck.split('?')[0]
    navigate(`${pfad}?k=${encodeURIComponent(gesichert.id)}`)
  }
  const konflikt = () =>
    oeffnen((zu) => {
      const jetzt = kontakt(orig!.id)
      const wer = (jetzt?.geaendert && KONTEN[jetzt.geaendert.von]?.name) || t('folk.editor.conflict.someone')
      return (
        <Dialog title={t('folk.editor.conflict.title')} onClose={zu}>
          <div className="space-y-3 text-sm">
            <p className="text-mist-300">{t('folk.editor.conflict.text', { who: wer, name: name(orig!) })}</p>
            <p className="text-xs text-mist-500">{t('folk.editor.conflict.hint')}</p>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" className="nn-btn nn-btn-ghost" onClick={() => { zu(); navigate(zurueck); notiz(t('folk.editor.conflict.theirsApplies')) }}>{t('folk.editor.conflict.takeTheirs')}</button>
            <button type="button" className="nn-btn nn-btn-accent" onClick={() => { zu(); void sichern(true) }}>{t('folk.editor.conflict.saveMine')}</button>
          </div>
        </Dialog>
      )
    })

  /** "Bildausschnitt" over a picture; "Übernehmen" keeps it with its square until "Sichern". */
  const zuschneiden = (vorlage: Bildvorlage, bild?: Blob) =>
    oeffnen((zu) => (
      <Bildausschnitt
        vorlage={vorlage}
        onClose={zu}
        onTake={(ausschnitt) => {
          zu()
          setFehler('')
          setFoto({ bild: bild ?? alsBlob(vorlage.picture), vorlage, ausschnitt })
        }}
      />
    ))
  /** A file chosen: drawn anew by the server (a HEIC of an iPhone shows in every browser), then its square. */
  const dateiGewaehlt = async (datei: File) => {
    setHolt(true)
    try {
      zuschneiden(await folkApi.preparePhoto(datei))
    } catch (problem) {
      setFehler(problemText(problem))
    } finally {
      setHolt(false)
    }
  }
  /** "Ausschnitt ändern": the square of the photo chosen here, or of the contact's photo from the picture it was cut
   * from (or the photo itself, where a phone put another one into the card). */
  const ausschnittAendern = async () => {
    if (foto) return zuschneiden({ ...foto.vorlage, crop: foto.ausschnitt, face: false }, foto.bild)
    if (!orig) return
    setHolt(true)
    try {
      zuschneiden(await folkApi.photoSource(orig.id))
    } catch (problem) {
      setFehler(problemText(problem))
    } finally {
      setHolt(false)
    }
  }
  /** "Aus Immich": one photo, the dialog at the person of the contact's name; the square starts around the face. */
  const ausImmich = () => {
    if (immich?.state !== 'connected') return
    const wer = [e.vor, e.nach].map((x) => x.trim()).filter(Boolean).join(' ')
    let genommen: Bildvorlage | null = null
    oeffnen((zu) => (
      <ImmichPicker
        request={immichRequest}
        language={i18n.language}
        info={immich.picker}
        title={wer ? t('folk.editor.photo.immichFor', { name: wer }) : undefined}
        app="nexfolk"
        copies={t('folk.settings.immich.copies')}
        personName={wer || undefined}
        single
        onPick={async (assets, form) => {
          const asset = assets[0]
          if (!asset) return
          genommen = await fotoAusImmich(asset.id, form, orig ? { contact: orig.id, name: wer } : { book: e.buch, name: wer })
        }}
        onClose={() => (genommen ? zuschneiden(genommen) : zu())}
      />
    ))
  }

  const sp = spracheVon(i18n.language)
  const ichName = hatPerson(e) || e.firma ? anzeigeName(e) : ''
  const ichGeschlecht = orig ? geschlechtVon(orig.id, S.kontakte, sp) : null
  /** What the line under a relation says: what the other person will say back, or why nothing comes there. */
  const gegenseite = (x: { art: string; kontakt: string }) => {
    const z = x.kontakt ? kontakt(x.kontakt) : undefined
    if (!z || !x.art.trim()) return ''
    const zb = buch(z.buch)
    const other = name(z)
    if (zb?.mitlesen) return t('folk.editor.relation.readAlong', { other, source: quellName(zb) })
    if (!gegenseiteSchreibbar(z)) return t('folk.editor.relation.readOnly', { other })
    const art = bezVorschau(orig?.id ?? '', x.art, z, e.bez.filter((b) => b.kontakt), bezOffen, ichGeschlecht, sp)
    return ichName ? t('folk.editor.relation.back', { other, me: ichName, kind: art }) : t('folk.editor.relation.backUnnamed', { other, kind: art })
  }
  const personen = kontakteSichtbar().filter((x) => x.id !== e.id && (x.vor || x.nach)).sort((a, c) => sortName(a).localeCompare(sortName(c), i18n.language))

  return (
    <form
      className="@container mx-auto w-full max-w-5xl space-y-4 px-4 py-6 sm:px-6"
      onSubmit={(ev) => {
        ev.preventDefault()
        sichern()
      }}
      onKeyDown={(ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault()
          abbrechen()
        }
      }}
    >
      <div className="flex flex-wrap items-start gap-4">
        <KontaktBild k={e} size={64} bild={foto === undefined ? undefined : (vorschau ?? null)} schnitt={schnitt} />
        <div className="min-w-[220px] flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-mist-100">{orig ? name(orig, true) : t('folk.editor.newContact')}</h1>
          <label className="mt-2 inline-flex items-center gap-2 text-sm text-mist-400">
            {t('folk.editor.book')}
            {!orig || (std && b?.besitzer === S.ich) ? (
              <select className="nn-field h-9 w-auto" value={e.buch} onChange={(x) => set({ buch: x.target.value })}>
                {schreibbareBuecher().map((x) => <option key={x.id} value={x.id}>{x.name}{x.freigaben.length ? ' · ' + t('folk.editor.sharedWith', { names: x.freigaben.map((f) => vorname(f.konto)).join(', ') }) : ''}</option>)}
              </select>
            ) : (
              <span className="font-semibold text-mist-100">{b?.name}</span>
            )}
          </label>
        </div>
        <div className="flex gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" onClick={abbrechen}>{t('folk.editor.cancel')}</button>
          <button type="submit" className="nn-btn nn-btn-accent" disabled={laeuft || (Boolean(orig) && !geaendert)}>{t('folk.editor.save')}</button>
        </div>
      </div>
      {fehler && <p className="rounded-[9px] border border-bad-500/40 px-3 py-2 text-sm text-bad-500">{fehler}</p>}
      {!std && (
        <p className="flex items-start gap-2 rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-2.5 text-sm text-mist-200">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {b?.mitlesen ? t('folk.editor.locked.source', { source: quellName(b) }) : t('folk.editor.locked.owner', { name: b ? (KONTEN[b.besitzer]?.name ?? t('folk.editor.locked.unknown')) : '' })} {gem ? t('folk.editor.locked.canAdd') : t('folk.editor.locked.yours')}
        </p>
      )}

      <div className="grid gap-4 @min-[820px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @min-[820px]:items-start">
        <Teil icon={<Smartphone className="h-3.5 w-3.5" aria-hidden />} titel={t('folk.editor.onPhone.title')} hinweis={t('folk.editor.onPhone.hint')}>
          <div className="grid gap-3 sm:grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)]">
            <Eingabe label={t('folk.editor.field.title')} wert={e.titel} setzen={(v) => set({ titel: v })} aus={!std} platz={t('folk.editor.field.titleExample')} />
            <Eingabe label={t('folk.editor.field.given')} wert={e.vor} setzen={(v) => set({ vor: v })} aus={!std} />
            <Eingabe label={t('folk.editor.field.middle')} wert={e.zweit} setzen={(v) => set({ zweit: v })} aus={!std} />
            <span className="hidden sm:block" />
            <Eingabe label={t('folk.editor.field.family')} wert={e.nach} setzen={(v) => set({ nach: v })} aus={!std} />
            <Eingabe label={t('folk.editor.field.suffix')} wert={e.zusatz} setzen={(v) => set({ zusatz: v })} aus={!std} platz={t('folk.editor.field.suffixExample')} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Eingabe label={t('folk.editor.field.nickname')} wert={e.spitz} setzen={(v) => set({ spitz: v })} aus={!std} />
            <Eingabe label={t('folk.editor.field.company')} wert={e.firma} setzen={(v) => set({ firma: v })} aus={!std} />
            <Eingabe label={t('folk.editor.field.department')} wert={e.abteilung} setzen={(v) => set({ abteilung: v })} aus={!std} />
            <Eingabe label={t('folk.editor.field.position')} wert={e.position} setzen={(v) => set({ position: v })} aus={!std} />
          </div>
          <Unter>{t('folk.editor.phone.title')}</Unter>
          {e.tel.map((nr, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <select className="nn-field w-32" value={nr.art} disabled={!std} onChange={(x) => liste<Tel>('tel', i, { art: x.target.value as TelArt })} aria-label={t('folk.editor.kind.label')}>{TEL_ART.map(([v, l]) => <option key={v} value={v}>{t(`folk.editor.kind.${l}`)}</option>)}</select>
              <input className="nn-field min-w-0 flex-1" type="tel" value={nr.nr} disabled={!std} placeholder="0170 1234567" aria-label={t('folk.editor.phone.number')} onChange={(x) => liste<Tel>('tel', i, { nr: x.target.value })} />
              <Weg onClick={() => weg('tel', i)} aus={!std} label={t('folk.editor.phone.remove')} />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ tel: [...e.tel, { art: 'handy', nr: '' }] })}>{t('folk.editor.phone.number')}</Mehr>
          <Unter>{t('folk.editor.mail.title')}</Unter>
          {e.mail.map((m, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <select className="nn-field w-32" value={m.art} disabled={!std} onChange={(x) => liste<Mail>('mail', i, { art: x.target.value as PaArt })} aria-label={t('folk.editor.kind.label')}>{PA_ART.map(([v, l]) => <option key={v} value={v}>{t(`folk.editor.kind.${l}`)}</option>)}</select>
              <input className="nn-field min-w-0 flex-1" type="email" value={m.adr} disabled={!std} aria-label={t('folk.editor.mail.address')} onChange={(x) => liste<Mail>('mail', i, { adr: x.target.value })} />
              <Weg onClick={() => weg('mail', i)} aus={!std} label={t('folk.editor.mail.remove')} />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ mail: [...e.mail, { art: 'privat', adr: '' }] })}>{t('folk.editor.mail.address')}</Mehr>
          <Unter>{t('folk.editor.address.title')}</Unter>
          {e.adr.map((a, i) => (
            <div key={i} className="flex flex-wrap items-start gap-2">
              <select className="nn-field w-32" value={a.art} disabled={!std} onChange={(x) => liste<Adr>('adr', i, { art: x.target.value as PaArt })} aria-label={t('folk.editor.kind.label')}>{PA_ART.map(([v, l]) => <option key={v} value={v}>{t(`folk.editor.kind.${l}`)}</option>)}</select>
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_90px_minmax(0,1fr)]">
                <input className="nn-field sm:col-span-3" value={a.str} disabled={!std} placeholder={t('folk.editor.address.street')} aria-label={t('folk.editor.address.street')} onChange={(x) => liste<Adr>('adr', i, { str: x.target.value })} />
                <input className="nn-field" value={a.plz} disabled={!std} placeholder={t('folk.editor.address.zip')} aria-label={t('folk.editor.address.zip')} onChange={(x) => liste<Adr>('adr', i, { plz: x.target.value })} />
                <input className="nn-field sm:col-span-2" value={a.ort} disabled={!std} placeholder={t('folk.editor.address.city')} aria-label={t('folk.editor.address.city')} onChange={(x) => liste<Adr>('adr', i, { ort: x.target.value })} />
                <input className="nn-field" value={a.region} disabled={!std} placeholder={t('folk.editor.address.region')} aria-label={t('folk.editor.address.region')} onChange={(x) => liste<Adr>('adr', i, { region: x.target.value })} />
                <input className="nn-field sm:col-span-2" value={a.land} disabled={!std} placeholder={t('folk.editor.address.country')} aria-label={t('folk.editor.address.country')} onChange={(x) => liste<Adr>('adr', i, { land: x.target.value })} />
              </div>
              <Weg onClick={() => weg('adr', i)} aus={!std} label={t('folk.editor.address.remove')} />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ adr: [...e.adr, { art: 'privat', str: '', plz: '', ort: '', region: '', land: 'Deutschland' }] })}>{t('folk.editor.address.add')}</Mehr>
          <Unter>{t('folk.editor.web.title')}</Unter>
          {e.web.map((w, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <select className="nn-field w-32" value={w.art} disabled={!std} onChange={(x) => liste<Web>('web', i, { art: x.target.value as PaArt })} aria-label={t('folk.editor.kind.label')}>{PA_ART.map(([v, l]) => <option key={v} value={v}>{t(`folk.editor.kind.${l}`)}</option>)}</select>
              <input className="nn-field min-w-0 flex-1" type="url" value={w.url} disabled={!std} placeholder="https://" aria-label={t('folk.editor.web.title')} onChange={(x) => liste<Web>('web', i, { url: x.target.value })} />
              <Weg onClick={() => weg('web', i)} aus={!std} label={t('folk.editor.web.remove')} />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ web: [...e.web, { art: 'privat', url: '' }] })}>{t('folk.editor.web.title')}</Mehr>
          <p className="text-xs text-mist-500">{t('folk.editor.web.hint')}</p>
          <Unter>{t('folk.editor.birthday.title')}</Unter>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="nn-field w-16"
              inputMode="numeric"
              maxLength={2}
              disabled={!std}
              value={gt.tag}
              placeholder={t('folk.editor.birthday.day')}
              aria-label={t('folk.editor.birthday.day')}
              onChange={(x) => gebSetzen({ tag: x.target.value.replace(/\D/g, '') })}
            />
            <select className="nn-field w-36" disabled={!std} value={gt.monat} aria-label={t('folk.editor.birthday.month')} onChange={(x) => gebSetzen({ monat: x.target.value })}>
              <option value="">{t('folk.editor.birthday.month')}</option>
              {monatsNamen(i18n.language).map((m, i) => <option key={i} value={String(i + 1)}>{m}</option>)}
            </select>
            <input
              className="nn-field w-24"
              inputMode="numeric"
              maxLength={4}
              disabled={!std || gt.ohneJahr}
              value={gt.ohneJahr ? '' : gt.jahr}
              placeholder={t('folk.editor.birthday.year')}
              aria-label={t('folk.editor.birthday.year')}
              onChange={(x) => gebSetzen({ jahr: x.target.value.replace(/\D/g, '') })}
            />
            <label className="ml-1 flex items-center gap-2 text-sm text-mist-300">
              <Check checked={gt.ohneJahr} disabled={!std} onChange={(an) => gebSetzen({ ohneJahr: an })} />
              {t('folk.editor.birthday.yearUnknown')}
            </label>
          </div>
          {gt.ohneJahr && <p className="text-xs text-warn-500">{t('folk.editor.birthday.noYear')}</p>}
          <Unter>{t('folk.editor.note.title')}</Unter>
          <textarea className="nn-field h-auto min-h-20 py-2" rows={3} disabled={!std} value={e.notiz} placeholder={t('folk.editor.note.placeholder')} onChange={(x) => set({ notiz: x.target.value })} aria-label={t('folk.editor.note.title')} />
          <Unter>{t('folk.editor.photo.title')}</Unter>
          <div className="flex flex-wrap items-center gap-3">
            {hatFoto && (
              // The photo as the card will carry it: a new one at once with the square chosen in it.
              <span className="shrink-0" data-testid="foto-vorschau" data-neu={foto ? 'ja' : 'nein'}>
                <KontaktBild k={e} size={72} bild={foto === undefined ? undefined : (vorschau ?? null)} schnitt={schnitt} />
              </span>
            )}
            <span className="min-w-40 flex-1 text-xs text-mist-500">
              {foto ? t('folk.editor.photo.new') : foto === null ? t('folk.editor.photo.gone') : t('folk.editor.photo.hint')}
            </span>
            <input
              ref={dateiwahl}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label={t('folk.editor.photo.input')}
              onChange={(x) => {
                const datei = x.target.files?.[0]
                x.target.value = ''
                if (!datei) return
                if (datei.size > 20 * 1024 * 1024) return setFehler(t('folk.editor.error.photoTooBig'))
                setFehler('')
                void dateiGewaehlt(datei)
              }}
            />
            {hatFoto && <button type="button" className="nn-btn nn-btn-ghost" disabled={!std} onClick={() => setFoto(null)}>{t('folk.editor.photo.remove')}</button>}
            {hatFoto && (
              <button type="button" className="nn-btn nn-btn-ghost" disabled={!std || holt} onClick={() => void ausschnittAendern()} data-testid="foto-ausschnitt">
                <Crop className="h-3.5 w-3.5" aria-hidden />
                {t('folk.editor.photo.crop')}
              </button>
            )}
            <button type="button" className="nn-btn nn-btn-ghost" disabled={!std || holt} onClick={() => dateiwahl.current?.click()}>{hatFoto ? t('folk.editor.photo.other') : t('folk.editor.photo.choose')}</button>
            {std && immich?.state === 'connected' && (
              <button type="button" className="nn-btn nn-btn-ghost" disabled={holt} onClick={ausImmich} data-testid="foto-immich">
                <ImmichMark size={16} />
                {t('folk.editor.photo.fromImmich')}
              </button>
            )}
          </div>
        </Teil>

        <div className="space-y-4">
          <Teil icon={<Logo size={14} />} titel={t('folk.editor.onlyHere.title')} hinweis={t('folk.editor.onlyHere.hint')}>
            <Unter>{t('folk.editor.relation.title')}</Unter>
            <p className="text-xs text-mist-500">{ichName ? t('folk.editor.relation.hint', { name: ichName }) : t('folk.editor.relation.hintUnnamed')}</p>
            {e.bez.map((x, i) => {
              const unter = gegenseite(x)
              return (
                <div key={i} className="space-y-1">
                  {/* One line where there is room; in the narrow column the person gets a line of its own. */}
                  <div className="flex flex-wrap items-center gap-2">
                    <select className="nn-field min-w-[11rem] flex-[1_1_11rem]" value={x.kontakt} disabled={!gem} aria-label={t('folk.editor.relation.person')} onChange={(v) => set({ bez: e.bez.map((y, j) => (j === i ? { ...y, kontakt: v.target.value } : y)) })}>
                      <option value="">{t('folk.editor.relation.choosePerson')}</option>
                      {personen.map((k) => <option key={k.id} value={k.id}>{name(k)}</option>)}
                    </select>
                    <span className="flex min-w-[12rem] flex-[1_1_12rem] items-center gap-2">
                      <span className="text-sm text-mist-300">{t('folk.editor.relation.is')}</span>
                      <input className="nn-field min-w-0 flex-1" list="folk-bez" value={x.art} disabled={!gem} placeholder={t('folk.editor.relation.kindExample')} aria-label={t('folk.editor.relation.kind')} onChange={(v) => set({ bez: e.bez.map((y, j) => (j === i ? { ...y, art: v.target.value } : y)) })} />
                      <Weg onClick={() => weg('bez', i)} aus={!gem} label={t('folk.editor.relation.remove')} />
                    </span>
                  </div>
                  {unter && <p className="text-xs text-mist-500">{unter}</p>}
                </div>
              )
            })}
            <datalist id="folk-bez">{vorschlaege(sp).map((x) => <option key={x} value={x} />)}</datalist>
            <Mehr aus={!gem} onClick={() => set({ bez: [...e.bez, { art: '', kontakt: '' }] })}>{t('folk.editor.relation.one')}</Mehr>
            <Unter>{t('folk.editor.anniversary.title')}</Unter>
            {e.tage.map((x, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <input className="nn-field w-40" value={x.art} disabled={!gem} placeholder={t('folk.editor.anniversary.example')} aria-label={t('folk.editor.kind.label')} onChange={(v) => set({ tage: e.tage.map((y, j) => (j === i ? { ...y, art: v.target.value } : y)) })} />
                <input className="nn-field min-w-0 flex-1" type="date" value={x.datum} disabled={!gem} aria-label={t('folk.editor.anniversary.date')} onChange={(v) => set({ tage: e.tage.map((y, j) => (j === i ? { ...y, datum: v.target.value } : y)) })} />
                <Weg onClick={() => weg('tage', i)} aus={!gem} label={t('folk.editor.anniversary.remove')} />
              </div>
            ))}
            <Mehr aus={!gem} onClick={() => set({ tage: [...e.tage, { art: '', datum: '' }] })}>{t('folk.editor.anniversary.one')}</Mehr>
            <Unter>{t('folk.editor.account.title')}</Unter>
            <select className="nn-field" value={e.konto ?? ''} disabled={!gem} onChange={(v) => set({ konto: v.target.value ? (Number(v.target.value) as KontoId) : null })} aria-label={t('folk.editor.account.title')}>
              <option value="">{t('folk.editor.account.none')}</option>
              {Object.values(KONTEN).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
            <p className="text-xs text-mist-500">{t('folk.editor.account.hint')}</p>
          </Teil>
          <Teil icon={<Star className="h-3.5 w-3.5" aria-hidden />} titel={t('folk.editor.forYou.title')} hinweis={t('folk.editor.forYou.hint')}>
            <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5 text-sm">
              <span className="font-medium text-mist-100">{t('folk.editor.forYou.favourite')}</span>
              <Check checked={p.favorit} onChange={(an) => setPers({ favorit: an })} aria-label={t('folk.editor.forYou.favourite')} />
            </label>
            <Unter>{t('folk.editor.forYou.labels')}</Unter>
            <div className="flex flex-wrap gap-1.5">
              {etiketten().map((x) => {
                const an = p.etiketten.includes(x.id)
                return (
                  <button key={x.id} type="button" aria-pressed={an} onClick={() => setPers({ etiketten: an ? p.etiketten.filter((y) => y !== x.id) : [...p.etiketten, x.id] })} className={'rounded-md px-2 py-[3px] text-[12.5px] ' + (an ? 'nn-chosen font-semibold' : 'bg-ink-800 text-mist-300 hover:bg-ink-700')}>
                    {x.name}
                  </button>
                )
              })}
              {etiketten().length === 0 && <span className="text-xs text-mist-500">{t('folk.editor.forYou.noLabels')}</span>}
            </div>
            <Unter>{t('folk.editor.forYou.gifts')}</Unter>
            {p.ideen.map((x, i) => (
              <div key={i} className="flex gap-2">
                <input className="nn-field min-w-0 flex-1" value={x.text} aria-label={t('folk.editor.forYou.idea')} onChange={(v) => setPers({ ideen: p.ideen.map((y, j) => (j === i ? { ...y, text: v.target.value } : y)) })} />
                <Weg onClick={() => setPers({ ideen: p.ideen.filter((_, j) => j !== i) })} label={t('folk.editor.forYou.removeIdea')} />
              </div>
            ))}
            <Mehr onClick={() => setPers({ ideen: [...p.ideen, { text: '', erledigt: false }] })}>{t('folk.editor.forYou.idea')}</Mehr>
          </Teil>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="nn-btn nn-btn-ghost" onClick={abbrechen}>{t('folk.editor.cancel')}</button>
        <button type="submit" className="nn-btn nn-btn-accent" disabled={laeuft || (Boolean(orig) && !geaendert)}>{t('folk.editor.save')}</button>
      </div>
    </form>
  )
}
