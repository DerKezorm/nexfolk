/**
 * A contact to make or change, in three parts: "Auf dem Handy" (only the standard fields of a vCard), "Nur in nexfolk"
 * (relations, anniversaries, account) and "Nur für dich" (favourite, labels, gift ideas). What someone may not change
 * stays locked, with the reason above it.
 */
import { Lock, Smartphone, Star, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'

import { Check } from '../components/Check'
import { Dialog } from '../components/Dialog'
import { Logo } from '../components/Logo'
import { KONTEN, type Adr, type Kontakt, type KontoId, type Mail, type PaArt, type Persoenlich, type Tel, type TelArt, type Web } from './data'
import { notiz, oeffnen } from './host'
import { anzeigeName, buch, datumLesen, etiketten, fotoSetzen, kontakt, kontakteSichtbar, kontaktSichern, leererKontakt, quellName, recht, S, schreibbareBuecher, sortName, vorname } from './store'
import { KontaktBild } from './ui'

const TEL_ART: [TelArt, string][] = [['handy', 'Handy'], ['privat', 'privat'], ['arbeit', 'Arbeit'], ['fax-privat', 'Fax privat'], ['fax-arbeit', 'Fax Arbeit'], ['pager', 'Pager']]
const PA_ART: [PaArt, string][] = [['privat', 'privat'], ['arbeit', 'Arbeit']]
const BEZ = ['Ehefrau', 'Ehemann', 'Partnerin', 'Partner', 'Mutter', 'Vater', 'Tochter', 'Sohn', 'Schwester', 'Bruder', 'Oma', 'Opa', 'Enkelin', 'Enkel', 'Tante', 'Onkel', 'Patentante', 'Patenonkel', 'Freundin', 'Freund']

const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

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

export function ContactEditor({ id, vorgabeBuch, vorgabeEtikett, zurueck }: { id?: string; vorgabeBuch?: string; vorgabeEtikett?: string; zurueck: string }) {
  const navigate = useNavigate()
  const orig = id ? kontakt(id) : undefined
  const [e, setE] = useState<Kontakt>(() => {
    if (orig) return copy(orig)
    const neu = leererKontakt(vorgabeBuch ?? '')
    if (vorgabeEtikett) neu.pers[S.ich]!.etiketten = [vorgabeEtikett]
    return neu
  })
  const [p, setP] = useState<Persoenlich>(() => copy(e.pers[S.ich] ?? { ideen: [], etiketten: [], favorit: false }))
  const [fehler, setFehler] = useState('')
  const [dirty, setDirty] = useState(false)
  /** The photo chosen here: a picture to take, `null` to remove the card's photo, `undefined` unchanged. */
  const [foto, setFoto] = useState<Blob | null | undefined>(undefined)
  const vorschau = useMemo(() => (foto ? URL.createObjectURL(foto) : undefined), [foto])
  useEffect(() => () => { if (vorschau) URL.revokeObjectURL(vorschau) }, [vorschau])
  const dateiwahl = useRef<HTMLInputElement>(null)
  const hatFoto = foto !== undefined ? foto !== null : Boolean(e.foto)
  const b = buch(e.buch)
  const std = !orig || recht(buch(orig.buch)) !== 'lesen'
  const gem = !orig || buch(orig.buch)?.besitzer === S.ich || recht(buch(orig.buch)) === 'aendern'
  const g = datumLesen(e.geb)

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
    if (!e.vor.trim() && !e.nach.trim() && !e.firma.trim()) return setFehler('Gib einen Namen oder eine Firma ein.')
    const kaputt = e.mail.find((m) => m.adr.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.adr.trim()))
    if (kaputt) return setFehler(`„${kaputt.adr}“ ist keine Mailadresse.`)
    if (!e.buch) return setFehler('Wähle ein Adressbuch.')
    const fertig: Kontakt = {
      ...e,
      tel: e.tel.filter((t) => t.nr.trim()),
      mail: e.mail.filter((m) => m.adr.trim()),
      adr: e.adr.filter((a) => a.str.trim() || a.ort.trim()),
      web: e.web.filter((w) => w.url.trim()),
      bez: e.bez.filter((x) => x.kontakt),
      tage: e.tage.filter((x) => x.datum),
      pers: { ...(orig?.pers ?? {}), [S.ich]: { ...p, ideen: p.ideen.filter((x) => x.text.trim()) } },
    }
    setLaeuft(true)
    // Only the photo changed: the card's fields stay as they are (no new version for every phone).
    const gesichert = orig && !dirty && foto !== undefined ? orig : await kontaktSichern(fertig, orig, trotz)
    if (gesichert === 'konflikt') {
      setLaeuft(false)
      return konflikt()
    }
    if (!gesichert) return setLaeuft(false)
    const fotoGut = foto === undefined || (await fotoSetzen(gesichert.id, foto))
    setLaeuft(false)
    // A refused photo of a contact that exists already: stay, its reason shows; a new contact exists now anyway.
    if (!fotoGut && orig) return
    if (fotoGut) notiz(orig ? 'Gesichert. Geräte holen die Änderung beim nächsten Abgleich.' : `${anzeigeName(gesichert)} angelegt in „${buch(gesichert.buch)?.name}“.`)
    const pfad = zurueck.split('?')[0]
    navigate(`${pfad}?k=${encodeURIComponent(gesichert.id)}`)
  }
  const konflikt = () =>
    oeffnen((zu) => {
      const jetzt = kontakt(orig!.id)
      const wer = jetzt?.geaendert ? (KONTEN[jetzt.geaendert.von]?.name ?? 'Jemand') : 'Jemand'
      return (
        <Dialog title="Inzwischen geändert" onClose={zu}>
          <div className="space-y-3 text-sm">
            <p className="text-mist-300">{wer} hat {anzeigeName(orig!)} geändert, während du bearbeitet hast.</p>
            <p className="text-xs text-mist-500">„Ihre Fassung nehmen“ verwirft deine Änderungen. „Meine Fassung sichern“ schreibt deine über ihre.</p>
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button type="button" className="nn-btn nn-btn-ghost" onClick={() => { zu(); navigate(zurueck); notiz('Die andere Fassung gilt.') }}>Ihre Fassung nehmen</button>
            <button type="button" className="nn-btn nn-btn-accent" onClick={() => { zu(); void sichern(true) }}>Meine Fassung sichern</button>
          </div>
        </Dialog>
      )
    })

  const personen = kontakteSichtbar().filter((x) => x.id !== e.id && (x.vor || x.nach)).sort((a, c) => sortName(a).localeCompare(sortName(c), 'de'))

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
        <KontaktBild k={e} size={64} bild={foto === undefined ? undefined : (vorschau ?? null)} />
        <div className="min-w-[220px] flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-mist-100">{orig ? anzeigeName(orig, true) : 'Neuer Kontakt'}</h1>
          <label className="mt-2 inline-flex items-center gap-2 text-sm text-mist-400">
            Adressbuch
            {!orig || (std && b?.besitzer === S.ich) ? (
              <select className="nn-field h-9 w-auto" value={e.buch} onChange={(x) => set({ buch: x.target.value })}>
                {schreibbareBuecher().map((x) => <option key={x.id} value={x.id}>{x.name}{x.freigaben.length ? ` · geteilt mit ${x.freigaben.map((f) => vorname(f.konto)).join(', ')}` : ''}</option>)}
              </select>
            ) : (
              <span className="font-semibold text-mist-100">{b?.name}</span>
            )}
          </label>
        </div>
        <div className="flex gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" onClick={abbrechen}>Abbrechen</button>
          <button type="submit" className="nn-btn nn-btn-accent" disabled={laeuft || (Boolean(orig) && !dirty && foto === undefined)}>Sichern</button>
        </div>
      </div>
      {fehler && <p className="rounded-[9px] border border-bad-500/40 px-3 py-2 text-sm text-bad-500">{fehler}</p>}
      {!std && (
        <p className="flex items-start gap-2 rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-2.5 text-sm text-mist-200">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {b?.mitlesen ? `Aus ${quellName(b)} nur gelesen: die Felder fürs Handy änderst du in ${quellName(b)}.` : `Nur lesen: die gemeinsamen Felder darf ${b ? (KONTEN[b.besitzer]?.name ?? 'Unbekannt') : ''} ändern.`} {gem ? 'Beziehungen und Jahrestage kannst du ergänzen.' : 'Favorit, Etiketten und Geschenkideen gehören dir.'}
        </p>
      )}

      <div className="grid gap-4 @min-[820px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @min-[820px]:items-start">
        <Teil icon={<Smartphone className="h-3.5 w-3.5" aria-hidden />} titel="Auf dem Handy" hinweis="kommt auf jedes Gerät">
          <div className="grid gap-3 sm:grid-cols-[90px_minmax(0,1fr)_minmax(0,1fr)]">
            <Eingabe label="Titel" wert={e.titel} setzen={(v) => set({ titel: v })} aus={!std} platz="Dr." />
            <Eingabe label="Vorname" wert={e.vor} setzen={(v) => set({ vor: v })} aus={!std} />
            <Eingabe label="Weitere Vornamen" wert={e.zweit} setzen={(v) => set({ zweit: v })} aus={!std} />
            <span className="hidden sm:block" />
            <Eingabe label="Nachname" wert={e.nach} setzen={(v) => set({ nach: v })} aus={!std} />
            <Eingabe label="Namenszusatz" wert={e.zusatz} setzen={(v) => set({ zusatz: v })} aus={!std} platz="jun." />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Eingabe label="Spitzname" wert={e.spitz} setzen={(v) => set({ spitz: v })} aus={!std} />
            <Eingabe label="Firma" wert={e.firma} setzen={(v) => set({ firma: v })} aus={!std} />
            <Eingabe label="Abteilung" wert={e.abteilung} setzen={(v) => set({ abteilung: v })} aus={!std} />
            <Eingabe label="Position" wert={e.position} setzen={(v) => set({ position: v })} aus={!std} />
          </div>
          <Unter>Telefon</Unter>
          {e.tel.map((t, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <select className="nn-field w-32" value={t.art} disabled={!std} onChange={(x) => liste<Tel>('tel', i, { art: x.target.value as TelArt })} aria-label="Art">{TEL_ART.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input className="nn-field min-w-0 flex-1" type="tel" value={t.nr} disabled={!std} placeholder="0170 1234567" aria-label="Nummer" onChange={(x) => liste<Tel>('tel', i, { nr: x.target.value })} />
              <Weg onClick={() => weg('tel', i)} aus={!std} label="Nummer entfernen" />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ tel: [...e.tel, { art: 'handy', nr: '' }] })}>Nummer</Mehr>
          <Unter>Mail</Unter>
          {e.mail.map((m, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <select className="nn-field w-32" value={m.art} disabled={!std} onChange={(x) => liste<Mail>('mail', i, { art: x.target.value as PaArt })} aria-label="Art">{PA_ART.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input className="nn-field min-w-0 flex-1" type="email" value={m.adr} disabled={!std} aria-label="Mailadresse" onChange={(x) => liste<Mail>('mail', i, { adr: x.target.value })} />
              <Weg onClick={() => weg('mail', i)} aus={!std} label="Mailadresse entfernen" />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ mail: [...e.mail, { art: 'privat', adr: '' }] })}>Mailadresse</Mehr>
          <Unter>Postadresse</Unter>
          {e.adr.map((a, i) => (
            <div key={i} className="flex flex-wrap items-start gap-2">
              <select className="nn-field w-32" value={a.art} disabled={!std} onChange={(x) => liste<Adr>('adr', i, { art: x.target.value as PaArt })} aria-label="Art">{PA_ART.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[minmax(0,1fr)_90px_minmax(0,1fr)]">
                <input className="nn-field sm:col-span-3" value={a.str} disabled={!std} placeholder="Straße" aria-label="Straße" onChange={(x) => liste<Adr>('adr', i, { str: x.target.value })} />
                <input className="nn-field" value={a.plz} disabled={!std} placeholder="PLZ" aria-label="PLZ" onChange={(x) => liste<Adr>('adr', i, { plz: x.target.value })} />
                <input className="nn-field sm:col-span-2" value={a.ort} disabled={!std} placeholder="Ort" aria-label="Ort" onChange={(x) => liste<Adr>('adr', i, { ort: x.target.value })} />
                <input className="nn-field" value={a.region} disabled={!std} placeholder="Region" aria-label="Region" onChange={(x) => liste<Adr>('adr', i, { region: x.target.value })} />
                <input className="nn-field sm:col-span-2" value={a.land} disabled={!std} placeholder="Land" aria-label="Land" onChange={(x) => liste<Adr>('adr', i, { land: x.target.value })} />
              </div>
              <Weg onClick={() => weg('adr', i)} aus={!std} label="Adresse entfernen" />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ adr: [...e.adr, { art: 'privat', str: '', plz: '', ort: '', region: '', land: 'Deutschland' }] })}>Adresse</Mehr>
          <Unter>Webadresse</Unter>
          {e.web.map((w, i) => (
            <div key={i} className="flex flex-wrap gap-2">
              <select className="nn-field w-32" value={w.art} disabled={!std} onChange={(x) => liste<Web>('web', i, { art: x.target.value as PaArt })} aria-label="Art">{PA_ART.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <input className="nn-field min-w-0 flex-1" type="url" value={w.url} disabled={!std} placeholder="https://" aria-label="Webadresse" onChange={(x) => liste<Web>('web', i, { url: x.target.value })} />
              <Weg onClick={() => weg('web', i)} aus={!std} label="Webadresse entfernen" />
            </div>
          ))}
          <Mehr aus={!std} onClick={() => set({ web: [...e.web, { art: 'privat', url: '' }] })}>Webadresse</Mehr>
          <p className="text-xs text-mist-500">Auch für Profile in sozialen Netzen. Als Webadresse kommen sie auf jedes Gerät.</p>
          <Unter>Geburtstag</Unter>
          <div className="flex flex-wrap items-center gap-3">
            <input
              className="nn-field w-48"
              type="date"
              disabled={!std}
              aria-label="Geburtstag"
              value={g ? `${g.jahr ?? 2000}-${String(g.monat + 1).padStart(2, '0')}-${String(g.tag).padStart(2, '0')}` : ''}
              onChange={(x) => set({ geb: x.target.value ? (g && !g.jahr ? '--' + x.target.value.slice(5) : x.target.value) : '' })}
            />
            <label className="flex items-center gap-2 text-sm text-mist-300">
              <Check checked={Boolean(g && !g.jahr)} disabled={!std || !g} onChange={(an) => g && set({ geb: an ? `--${String(g.monat + 1).padStart(2, '0')}-${String(g.tag).padStart(2, '0')}` : `2000-${String(g.monat + 1).padStart(2, '0')}-${String(g.tag).padStart(2, '0')}` })} />
              Jahr unbekannt
            </label>
          </div>
          {g && !g.jahr && <p className="text-xs text-warn-500">Ohne Jahr bleibt der Geburtstag in nexfolk und kommt nicht aufs Handy.</p>}
          <Unter>Notiz</Unter>
          <textarea className="nn-field h-auto min-h-20 py-2" rows={3} disabled={!std} value={e.notiz} placeholder="Sehen alle, die dieses Adressbuch sehen, auch auf dem Handy." onChange={(x) => set({ notiz: x.target.value })} aria-label="Notiz" />
          <Unter>Foto</Unter>
          <div className="flex flex-wrap items-center gap-3">
            <span className="min-w-40 flex-1 text-xs text-mist-500">
              {foto ? 'Neues Bild, übernommen beim Sichern.' : foto === null ? 'Das Bild geht beim Sichern weg, auch auf den Handys.' : 'Ein Bild kommt quadratisch und verkleinert aufs Handy.'}
            </span>
            <input
              ref={dateiwahl}
              type="file"
              accept="image/*"
              className="hidden"
              aria-label="Bild für den Kontakt"
              onChange={(x) => {
                const datei = x.target.files?.[0]
                x.target.value = ''
                if (!datei) return
                if (datei.size > 20 * 1024 * 1024) return setFehler('Das Bild ist zu groß (höchstens 20 MB).')
                setFehler('')
                setFoto(datei)
              }}
            />
            {hatFoto && <button type="button" className="nn-btn nn-btn-ghost" disabled={!std} onClick={() => setFoto(null)}>Bild entfernen</button>}
            <button type="button" className="nn-btn nn-btn-ghost" disabled={!std} onClick={() => dateiwahl.current?.click()}>{hatFoto ? 'Anderes Bild' : 'Bild wählen'}</button>
          </div>
        </Teil>

        <div className="space-y-4">
          <Teil icon={<Logo size={14} />} titel="Nur in nexfolk" hinweis="kommt auf kein Handy">
            <Unter>Beziehungen</Unter>
            {e.bez.map((x, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <input className="nn-field w-32" list="folk-bez" value={x.art} disabled={!gem} placeholder="Mutter" aria-label="Beziehung" onChange={(v) => set({ bez: e.bez.map((y, j) => (j === i ? { ...y, art: v.target.value } : y)) })} />
                <select className="nn-field min-w-0 flex-1" value={x.kontakt} disabled={!gem} aria-label="Person" onChange={(v) => set({ bez: e.bez.map((y, j) => (j === i ? { ...y, kontakt: v.target.value } : y)) })}>
                  <option value="">Person wählen</option>
                  {personen.map((k) => <option key={k.id} value={k.id}>{anzeigeName(k)}</option>)}
                </select>
                <Weg onClick={() => weg('bez', i)} aus={!gem} label="Beziehung entfernen" />
              </div>
            ))}
            <datalist id="folk-bez">{BEZ.map((x) => <option key={x} value={x} />)}</datalist>
            <Mehr aus={!gem} onClick={() => set({ bez: [...e.bez, { art: '', kontakt: '' }] })}>Beziehung</Mehr>
            <Unter>Jahrestage</Unter>
            {e.tage.map((x, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <input className="nn-field w-40" value={x.art} disabled={!gem} placeholder="Hochzeitstag" aria-label="Art" onChange={(v) => set({ tage: e.tage.map((y, j) => (j === i ? { ...y, art: v.target.value } : y)) })} />
                <input className="nn-field min-w-0 flex-1" type="date" value={x.datum} disabled={!gem} aria-label="Datum" onChange={(v) => set({ tage: e.tage.map((y, j) => (j === i ? { ...y, datum: v.target.value } : y)) })} />
                <Weg onClick={() => weg('tage', i)} aus={!gem} label="Jahrestag entfernen" />
              </div>
            ))}
            <Mehr aus={!gem} onClick={() => set({ tage: [...e.tage, { art: '', datum: '' }] })}>Jahrestag</Mehr>
            <Unter>Konto in nexfolk</Unter>
            <select className="nn-field" value={e.konto ?? ''} disabled={!gem} onChange={(v) => set({ konto: v.target.value ? (Number(v.target.value) as KontoId) : null })} aria-label="Konto in nexfolk">
              <option value="">Kein Konto</option>
              {Object.values(KONTEN).map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
            <p className="text-xs text-mist-500">Nur ein Hinweis, wer wer ist. Keine App leitet daraus Rechte ab.</p>
          </Teil>
          <Teil icon={<Star className="h-3.5 w-3.5" aria-hidden />} titel="Nur für dich" hinweis="sieht niemand sonst">
            <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5 text-sm">
              <span className="font-medium text-mist-100">Favorit</span>
              <Check checked={p.favorit} onChange={(an) => setPers({ favorit: an })} aria-label="Favorit" />
            </label>
            <Unter>Etiketten</Unter>
            <div className="flex flex-wrap gap-1.5">
              {etiketten().map((x) => {
                const an = p.etiketten.includes(x.id)
                return (
                  <button key={x.id} type="button" aria-pressed={an} onClick={() => setPers({ etiketten: an ? p.etiketten.filter((y) => y !== x.id) : [...p.etiketten, x.id] })} className={'rounded-md px-2 py-[3px] text-[12.5px] ' + (an ? 'nn-chosen font-semibold' : 'bg-ink-800 text-mist-300 hover:bg-ink-700')}>
                    {x.name}
                  </button>
                )
              })}
              {etiketten().length === 0 && <span className="text-xs text-mist-500">Noch keine Etiketten.</span>}
            </div>
            <Unter>Geschenkideen</Unter>
            {p.ideen.map((x, i) => (
              <div key={i} className="flex gap-2">
                <input className="nn-field min-w-0 flex-1" value={x.text} aria-label="Idee" onChange={(v) => setPers({ ideen: p.ideen.map((y, j) => (j === i ? { ...y, text: v.target.value } : y)) })} />
                <Weg onClick={() => setPers({ ideen: p.ideen.filter((_, j) => j !== i) })} label="Idee entfernen" />
              </div>
            ))}
            <Mehr onClick={() => setPers({ ideen: [...p.ideen, { text: '', erledigt: false }] })}>Idee</Mehr>
          </Teil>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="nn-btn nn-btn-ghost" onClick={abbrechen}>Abbrechen</button>
        <button type="submit" className="nn-btn nn-btn-accent" disabled={laeuft || (Boolean(orig) && !dirty)}>Sichern</button>
      </div>
    </form>
  )
}
