/** The dialogs of nexfolk, in nexfolk' `Dialog` with its fields, ticks and buttons. */
import { BookUser, Cloud, FileUp, Link2, Plus, Server } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Check } from '../components/Check'
import { Dialog } from '../components/Dialog'
import { KONTEN, type Buch, type Etikett, type Geraet, type KontoId, type Recht } from './data'
import { notiz, oeffnen } from './host'
import {
  anzeigeName, buch, changed, eigeneBuecher, etiketten, hatPerson, kontakt, kontakteSichtbar, meineBuecher, neueId, passt, quellName, S,
  schreibbareBuecher, vorname, zaehle, type Filter,
} from './store'
import { BuchMark } from './ui'

const FARBEN = ['#8a4f7d', '#c94c4c', '#b7800f', '#3f8f63', '#2d7c84', '#4a6491', '#6a4bb0', '#7a6f78']

function Knoepfe({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center justify-end gap-2">{children}</div>
}
function Feld({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-mist-100">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-mist-500">{hint}</span>}
    </label>
  )
}
function Farben({ wert, onChange }: { wert: string; onChange: (f: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Farbe" className="flex flex-wrap gap-2">
      {FARBEN.map((f) => (
        <button
          key={f}
          type="button"
          role="radio"
          aria-checked={f === wert}
          aria-label={`Farbe ${f}`}
          onClick={() => onChange(f)}
          className={'h-7 w-7 rounded-full ' + (f === wert ? 'ring-2 ring-mist-100 ring-offset-2 ring-offset-ink-850' : '')}
          style={{ background: f }}
        />
      ))}
    </div>
  )
}

// ---- Confirm ----------------------------------------------------------------------------------------------------------

export function bestaetigen({ titel, text, ja, gefahr = false, beiJa }: { titel: string; text: string; ja: string; gefahr?: boolean; beiJa: () => void }) {
  oeffnen((zu) => (
    <Dialog title={titel} onClose={zu}>
      <p className="text-sm text-mist-300">{text}</p>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className={'nn-btn ' + (gefahr ? 'nn-btn-danger' : 'nn-btn-accent')} onClick={() => { zu(); beiJa() }}>{ja}</button>
      </Knoepfe>
    </Dialog>
  ))
}

// ---- Address book: new, name and color -------------------------------------------------------------------------------

function BuchForm({ b, zu }: { b?: Buch; zu: () => void }) {
  const [name, setName] = useState(b?.name ?? '')
  const [farbe, setFarbe] = useState(b?.farbe ?? FARBEN[3])
  const [fehler, setFehler] = useState('')
  return (
    <Dialog title={b ? 'Name und Farbe' : 'Neues Adressbuch'} onClose={zu}>
      <div className="space-y-4">
        <Feld label="Name">
          <input className="nn-field" value={name} placeholder="zum Beispiel Verein" onChange={(e) => setName(e.target.value)} autoFocus />
        </Feld>
        <div className="text-sm">
          <span className="font-medium text-mist-100">Farbe</span>
          <div className="mt-2">
            <Farben wert={farbe} onChange={setFarbe} />
          </div>
          <span className="mt-1 block text-xs text-mist-500">Die Farbe gibt es nur in nexfolk. Aufs Handy kommt der Name.</span>
        </div>
        {fehler && <p className="rounded-[9px] border border-bad-500/40 px-3 py-2 text-sm text-bad-500">{fehler}</p>}
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button
          type="button"
          className="nn-btn nn-btn-accent"
          onClick={() => {
            if (!name.trim()) return setFehler('Gib dem Adressbuch einen Namen.')
            if (b) Object.assign(b, { name: name.trim(), farbe })
            else S.buecher.push({ id: neueId('b'), name: name.trim(), farbe, besitzer: S.ich, quelle: 'eigen', freigaben: [] })
            changed()
            zu()
            if (!b) notiz(`„${name.trim()}“ angelegt. Unter „Auf iPhone und Co“ wählst du, auf welche Geräte es kommt.`)
          }}
        >
          {b ? 'Sichern' : 'Anlegen'}
        </button>
      </Knoepfe>
    </Dialog>
  )
}
export const buchDialog = (b?: Buch) => oeffnen((zu) => <BuchForm b={b} zu={zu} />)

// ---- Add an address book: new, iCloud, Google, CardDAV, vCard ----------------------------------------------------------

type Weg = 'neu' | 'icloud' | 'google' | 'carddav' | 'vcard'
const WEGE: { weg: Weg; titel: string; text: string; icon: typeof Cloud }[] = [
  { weg: 'neu', titel: 'Neues Adressbuch', text: 'Leer, liegt nur in nexfolk.', icon: Plus },
  { weg: 'icloud', titel: 'Aus iCloud', text: 'Mit Apple-ID und app-spezifischem Passwort.', icon: Cloud },
  { weg: 'google', titel: 'Aus Google', text: 'Privat oder Google Workspace der Firma.', icon: Cloud },
  { weg: 'carddav', titel: 'Anderer CardDAV-Server', text: 'Nextcloud, Fastmail, Synology und andere.', icon: Server },
  { weg: 'vcard', titel: 'vCard-Datei laden', text: 'Eine .vcf-Datei aus einem anderen Programm.', icon: FileUp },
]

function Hinzufuegen({ zu }: { zu: () => void }) {
  const [weg, setWeg] = useState<Weg | null>(null)
  if (weg === 'neu') return <BuchForm zu={zu} />
  if (weg === 'vcard') return <VcardLaden zu={zu} />
  if (weg) return <QuelleVerbinden art={weg} zu={zu} />
  return (
    <Dialog title="Adressbuch hinzufügen" onClose={zu} medium>
      <div className="grid gap-2 sm:grid-cols-2">
        {WEGE.map(({ weg: w, titel, text, icon: Icon }) => (
          <button key={w} type="button" onClick={() => setWeg(w)} className="flex flex-col items-start gap-1 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3 text-left hover:border-accent-500">
            <Icon className="h-4 w-4 text-accent-400" aria-hidden />
            <span className="font-semibold text-mist-100">{titel}</span>
            <span className="text-xs text-mist-500">{text}</span>
          </button>
        ))}
      </div>
      <p className="mt-4 text-xs text-mist-500">Bei iCloud, Google und CardDAV wählst du gleich: einmal umziehen oder dauerhaft mitlesen.</p>
    </Dialog>
  )
}
export const buchHinzu = () => oeffnen((zu) => <Hinzufuegen zu={zu} />)

const QN: Record<string, string> = { icloud: 'iCloud', google: 'Google', carddav: 'CardDAV-Server' }

function QuelleVerbinden({ art, zu }: { art: Exclude<Weg, 'neu' | 'vcard'>; zu: () => void }) {
  const [schritt, setSchritt] = useState<'zugang' | 'wahl' | 'holen' | 'fertig'>('zugang')
  const [konto, setKonto] = useState('')
  const [pw, setPw] = useState('')
  const [url, setUrl] = useState('https://cloud.example.org/remote.php/dav/')
  const [fehler, setFehler] = useState('')
  const [modus, setModus] = useState<'umziehen' | 'mitlesen'>('umziehen')
  const [schreiben, setSchreiben] = useState(true)
  const [name, setName] = useState(art === 'icloud' ? 'iCloud' : art === 'google' ? 'Google' : 'Nextcloud')
  const listen = art === 'icloud' ? ['PP Aachen', 'Verein'] : art === 'google' ? ['Familie', 'Kollegen'] : []
  const [listenWie, setListenWie] = useState<Record<string, 'etikett' | 'buch'>>(Object.fromEntries(listen.map((l) => [l, 'etikett'])))
  const [fortschritt, setFortschritt] = useState(0)
  const zahl = art === 'icloud' ? 212 : art === 'google' ? 148 : 87

  if (schritt === 'zugang')
    return (
      <Dialog title={`${QN[art]} verbinden`} onClose={zu} medium>
        <div className="space-y-4">
          {art === 'icloud' && (
            <>
              <Feld label="Apple-ID"><input className="nn-field" value={konto} onChange={(e) => setKonto(e.target.value)} /></Feld>
              <Feld label="App-spezifisches Passwort" hint="account.apple.com › Anmeldung und Sicherheit › App-spezifische Passwörter. Dein normales Apple-Passwort funktioniert hier nicht.">
                <input className="nn-field font-mono" value={pw} onChange={(e) => setPw(e.target.value)} />
              </Feld>
            </>
          )}
          {art === 'google' && <p className="text-sm text-mist-300">Google fragt dich gleich, ob nexfolk deine Kontakte lesen und ändern darf. Für die Kontakte der Firma meldest du dich mit dem Firmenkonto an.</p>}
          {art === 'carddav' && (
            <>
              <Feld label="Adresse"><input className="nn-field" value={url} onChange={(e) => setUrl(e.target.value)} /></Feld>
              <div className="grid gap-3 sm:grid-cols-2">
                <Feld label="Benutzername"><input className="nn-field" value={konto} onChange={(e) => setKonto(e.target.value)} /></Feld>
                <Feld label="Passwort"><input className="nn-field" type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></Feld>
              </div>
            </>
          )}
          {fehler && <p className="rounded-[9px] border border-bad-500/40 px-3 py-2 text-sm text-bad-500">{fehler}</p>}
        </div>
        <Knoepfe>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
          <button
            type="button"
            className="nn-btn nn-btn-accent"
            onClick={() => {
              if (art === 'icloud' && !/^[a-z]{4}-[a-z]{4}-[a-z]{4}-[a-z]{4}$/.test(pw.trim())) return setFehler('Das sieht nicht nach einem app-spezifischen Passwort aus (vier Gruppen zu vier Buchstaben).')
              setSchritt('wahl')
            }}
          >
            {art === 'google' ? 'Mit Google anmelden' : 'Verbinden'}
          </button>
        </Knoepfe>
      </Dialog>
    )

  if (schritt === 'wahl')
    return (
      <Dialog title={`${QN[art]} · ${konto}`} onClose={zu} medium>
        <div className="space-y-4 text-sm">
          <p className="text-mist-300">{zahl} Kontakte gefunden.</p>
          <fieldset className="space-y-2">
            <legend className="font-medium text-mist-100">Wie?</legend>
            <label className={'flex gap-3 rounded-[12px] border px-4 py-3 ' + (modus === 'umziehen' ? 'border-accent-500 bg-[var(--color-accent-wash)]' : 'border-ink-700')}>
              <input type="radio" name="modus" checked={modus === 'umziehen'} onChange={() => setModus('umziehen')} className="mt-1 accent-[var(--color-accent-500)]" />
              <span>
                <span className="font-semibold text-mist-100">Umziehen</span> <span className="rounded-md bg-[var(--color-accent-wash)] px-1.5 text-[11px] font-semibold text-accent-400">Empfohlen</span>
                <span className="mt-0.5 block text-xs text-mist-500">nexfolk holt alles einmal und ist danach die Quelle. Auf dem Handy schaltest du die {QN[art]}-Kontakte danach aus, sonst steht alles doppelt da. nexfolk merkt sich den Zugang, damit du später Neues nachholen oder alles zurückschicken kannst.</span>
              </span>
            </label>
            <label className={'flex gap-3 rounded-[12px] border px-4 py-3 ' + (modus === 'mitlesen' ? 'border-accent-500 bg-[var(--color-accent-wash)]' : 'border-ink-700')}>
              <input type="radio" name="modus" checked={modus === 'mitlesen'} onChange={() => setModus('mitlesen')} className="mt-1 accent-[var(--color-accent-500)]" />
              <span>
                <span className="font-semibold text-mist-100">Mitlesen</span>
                <span className="mt-0.5 block text-xs text-mist-500">{QN[art]} bleibt die Quelle, nexfolk gleicht alle 15 Minuten ab. Dein Handy holt diese Kontakte weiter direkt von {QN[art]}; nexfolk gibt sie nicht noch einmal weiter. Gut für Kontakte, die die Firma vorgibt.</span>
              </span>
            </label>
            {modus === 'mitlesen' && (
              <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3">
                <span>
                  <span className="font-medium text-mist-100">Änderungen zurück nach {QN[art]} schreiben</span>
                  <span className="block text-xs text-mist-500">Aus: nexfolk zeigt die Kontakte nur. An: Neues und Geändertes geht nach {QN[art]} und von dort aufs Handy.</span>
                </span>
                <Check checked={schreiben} onChange={setSchreiben} aria-label="Zurückschreiben" />
              </label>
            )}
          </fieldset>
          {listen.length > 0 && (
            <fieldset className="space-y-2">
              <legend className="font-medium text-mist-100">Listen in {QN[art]}</legend>
              <p className="text-xs text-mist-500">Was in {QN[art]} eine Liste ist, wird in nexfolk ein Etikett oder ein eigenes Adressbuch. Ein eigenes Adressbuch kannst du teilen, ein Etikett bleibt bei dir.</p>
              {listen.map((l) => (
                <div key={l} className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5">
                  <span className="text-mist-100">{l}</span>
                  <select className="nn-field h-9 w-auto" value={listenWie[l]} onChange={(e) => setListenWie({ ...listenWie, [l]: e.target.value as 'etikett' | 'buch' })} aria-label={`${l} wird`}>
                    <option value="etikett">als Etikett</option>
                    <option value="buch">als eigenes Adressbuch</option>
                  </select>
                </div>
              ))}
            </fieldset>
          )}
          <Feld label="Name in nexfolk"><input className="nn-field" value={name} onChange={(e) => setName(e.target.value)} /></Feld>
        </div>
        <Knoepfe>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
          <button
            type="button"
            className="nn-btn nn-btn-accent"
            onClick={() => {
              setSchritt('holen')
              let p = 0
              const t = setInterval(() => {
                p = Math.min(100, p + 20)
                setFortschritt(p)
                if (p >= 100) {
                  clearInterval(t)
                  const id = neueId('b')
                  S.buecher.push({ id, name: name.trim() || QN[art], farbe: FARBEN[S.buecher.length % FARBEN.length], besitzer: S.ich, quelle: modus === 'mitlesen' ? art : 'eigen', mitlesen: modus === 'mitlesen' ? { konto, schreiben, stand: '16:20' } : undefined, herkunft: modus === 'umziehen' ? `Aus ${QN[art]} umgezogen am 24.11.2026` : undefined, freigaben: [] })
                  S.quellen.push({ id: neueId('q'), art, konto, modus: modus === 'umziehen' ? 'umgezogen' : 'mitlesen', buch: id, text: modus === 'umziehen' ? `${zahl} Kontakte geholt am 24.11.2026 um 16:20` : 'Alle 15 Minuten abgeglichen, zuletzt 16:20', besitzer: S.ich })
                  for (const l of listen) {
                    if (listenWie[l] === 'etikett' && !etiketten().some((e) => e.name === l)) etiketten().push({ id: neueId('e'), name: l, farbe: FARBEN[2] })
                    if (listenWie[l] === 'buch') S.buecher.push({ id: neueId('b'), name: l, farbe: FARBEN[5], besitzer: S.ich, quelle: 'eigen', herkunft: `Liste aus ${QN[art]}`, freigaben: [] })
                  }
                  S.probe.leer = false
                  changed()
                  setSchritt('fertig')
                }
              }, 250)
            }}
          >
            {modus === 'umziehen' ? 'Umziehen' : 'Mitlesen'}
          </button>
        </Knoepfe>
      </Dialog>
    )

  if (schritt === 'holen')
    return (
      <Dialog title="Hole Kontakte" onClose={zu}>
        <div className="h-2 overflow-hidden rounded-full bg-ink-800"><div className="h-full bg-accent-500 transition-all" style={{ width: `${fortschritt}%` }} /></div>
        <p className="mt-2 text-xs text-mist-500">{Math.round((zahl * fortschritt) / 100)} von {zahl}</p>
      </Dialog>
    )

  return (
    <Dialog title={modus === 'umziehen' ? 'Umgezogen' : 'Verbunden'} onClose={zu}>
      <div className="space-y-3 text-sm">
        <p className="text-mist-200">{zahl} Kontakte liegen jetzt in „{name}“. <span className="text-mist-500">(Die Attrappe legt keine Beispielkontakte dazu.)</span></p>
        {modus === 'umziehen' ? (
          <div className="rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-3 text-mist-200">
            <p className="font-semibold">Jetzt noch auf dem Handy</p>
            <p className="mt-1 text-xs">1. Unter „Auf iPhone und Co“ das Adressbuch aufs Handy holen. 2. Auf dem iPhone: Einstellungen › [dein Name] › iCloud › Kontakte ausschalten. Danach steht jeder Kontakt nur noch einmal da.</p>
          </div>
        ) : (
          <p className="text-mist-400">Auf dem Handy bleibt alles, wie es ist. „{name}“ steht in nexfolk unter „Mitgelesen“.</p>
        )}
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-accent" onClick={zu}>Fertig</button>
      </Knoepfe>
    </Dialog>
  )
}

function VcardLaden({ zu }: { zu: () => void }) {
  const ziele = schreibbareBuecher()
  const [ziel, setZiel] = useState(ziele[0]?.id ?? '')
  const [geladen, setGeladen] = useState(false)
  return (
    <Dialog title="vCard-Datei laden" onClose={zu} medium>
      <div className="space-y-4 text-sm">
        <button type="button" onClick={() => setGeladen(true)} className="w-full rounded-[12px] border border-dashed border-ink-600 px-4 py-6 text-center text-mist-400 hover:border-accent-500">
          Datei hierher ziehen oder auswählen<span className="block text-xs">.vcf, auch mit vielen Kontakten</span>
        </button>
        {geladen && (
          <div className="rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3">
            <p className="font-semibold text-mist-100">alte-kontakte.vcf</p>
            <p className="text-xs text-mist-500">58 Kontakte. 6 davon gibt es schon (gleiche Nummer oder Mail), die kommen unter „Doppelte“. Gruppen aus der Datei werden Etiketten.</p>
          </div>
        )}
        <Feld label="In welches Adressbuch">
          <select className="nn-field" value={ziel} onChange={(e) => setZiel(e.target.value)}>
            {ziele.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Feld>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className="nn-btn nn-btn-accent" disabled={!geladen} onClick={() => { zu(); notiz(`Attrappe: 52 Kontakte in „${buch(ziel)?.name}“ geladen, 6 unter „Doppelte“.`) }}>Laden</button>
      </Knoepfe>
    </Dialog>
  )
}
export const vcardDialog = () => oeffnen((zu) => <VcardLaden zu={zu} />)
export const quelleDialog = (art: 'icloud' | 'google' | 'carddav') => oeffnen((zu) => <QuelleVerbinden art={art} zu={zu} />)

// ---- Share an address book (as nexfolk' share dialog: invite, right, owner) ---------------------------------------------

function Teilen({ b, zu }: { b: Buch; zu: () => void }) {
  const [, neu] = useState(0)
  const andere = (Object.keys(KONTEN) as KontoId[]).filter((id) => id !== b.besitzer && !b.freigaben.some((f) => f.konto === id))
  const [wer, setWer] = useState<KontoId | ''>(andere[0] ?? '')
  const [rechtNeu, setRechtNeu] = useState<Recht>('aendern')
  const auf = () => {
    changed()
    neu((x) => x + 1)
  }
  return (
    <Dialog title={`„${b.name}“ teilen`} onClose={zu} medium>
      <div className="space-y-4 text-sm">
        <div className="flex flex-wrap gap-2">
          <select className="nn-field min-w-0 flex-1" value={wer} onChange={(e) => setWer(e.target.value as KontoId)} aria-label="Person">
            {andere.length ? andere.map((id) => <option key={id} value={id}>{KONTEN[id].name}</option>) : <option value="">Alle Konten haben schon Zugriff</option>}
          </select>
          <select className="nn-field w-auto" value={rechtNeu} onChange={(e) => setRechtNeu(e.target.value as Recht)} aria-label="Recht">
            <option value="aendern">Darf ändern</option>
            <option value="lesen">Darf lesen</option>
          </select>
          <button type="button" className="nn-btn nn-btn-accent" disabled={!wer} onClick={() => { if (wer) { b.freigaben.push({ konto: wer, recht: rechtNeu }); auf(); setWer(andere.filter((x) => x !== wer)[0] ?? '') } }}>Hinzufügen</button>
        </div>
        <button type="button" className="nn-btn-quiet text-sm" onClick={() => notiz('Attrappe: Hier gibst du eine Mailadresse ein. Die Person bekommt eine Einladung.')}>Person einladen</button>
        <ul className="divide-y divide-ink-700 rounded-[12px] border border-ink-700">
          <li className="flex items-center gap-3 px-4 py-2.5">
            <span className="min-w-0 flex-1"><span className="font-medium text-mist-100">{KONTEN[b.besitzer].name}</span><span className="block text-xs text-mist-500">{KONTEN[b.besitzer].mail}</span></span>
            <span className="text-xs text-mist-500">Eigentümer</span>
          </li>
          {b.freigaben.map((f, i) => (
            <li key={f.konto} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
              <span className="min-w-0 flex-1"><span className="font-medium text-mist-100">{KONTEN[f.konto].name}</span><span className="block text-xs text-mist-500">{KONTEN[f.konto].mail}</span></span>
              <select className="nn-field h-9 w-auto" value={f.recht} onChange={(e) => { f.recht = e.target.value as Recht; auf() }} aria-label={`Recht für ${KONTEN[f.konto].name}`}>
                <option value="aendern">Darf ändern</option>
                <option value="lesen">Darf lesen</option>
              </select>
              <button type="button" className="nn-btn-quiet text-sm text-bad-500" onClick={() => { b.freigaben.splice(i, 1); auf() }}>Entfernen</button>
            </li>
          ))}
        </ul>
        <p className="text-xs text-mist-500">Wer das Adressbuch sieht, bekommt es auf seine Geräte, wenn er es dort wählt. Etiketten, Favoriten und Geschenkideen bleiben bei jedem für sich. Hat jemand dieselben Kontakte schon, schlägt nexfolk ihm das Zusammenführen vor.</p>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-accent" onClick={zu}>Fertig</button>
      </Knoepfe>
    </Dialog>
  )
}
export const teilenDialog = (b: Buch) => oeffnen((zu) => <Teilen b={b} zu={zu} />)

// ---- Labels ----------------------------------------------------------------------------------------------------------

function EtikettForm({ e, zu }: { e?: Etikett; zu: () => void }) {
  const [name, setName] = useState(e?.name ?? '')
  const [farbe, setFarbe] = useState(e?.farbe ?? FARBEN[2])
  return (
    <Dialog title={e ? 'Etikett umbenennen' : 'Neues Etikett'} onClose={zu}>
      <div className="space-y-4">
        <Feld label="Name" hint="Etiketten gehören nur dir und können Kontakte aus allen Adressbüchern enthalten. Aufs Handy kommen sie nicht.">
          <input className="nn-field" value={name} onChange={(x) => setName(x.target.value)} placeholder="zum Beispiel Verein" autoFocus />
        </Feld>
        <Farben wert={farbe} onChange={setFarbe} />
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className="nn-btn nn-btn-accent" disabled={!name.trim()} onClick={() => { if (e) Object.assign(e, { name: name.trim(), farbe }); else etiketten().push({ id: neueId('e'), name: name.trim(), farbe }); changed(); zu() }}>{e ? 'Sichern' : 'Anlegen'}</button>
      </Knoepfe>
    </Dialog>
  )
}
export const etikettDialog = (e?: Etikett) => oeffnen((zu) => <EtikettForm e={e} zu={zu} />)

const BOEGEN = [
  { id: '3422', name: 'Zweckform 3422 · 70 × 37 mm · 24 je Blatt', je: 24, sp: 3 },
  { id: 'L7163', name: 'Avery L7163 · 99,1 × 38,1 mm · 14 je Blatt', je: 14, sp: 2 },
]
function Druck({ start, zu }: { start: Filter; zu: () => void }) {
  const quellen: { wert: string; name: string; f: Filter }[] = [
    ...meineBuecher().map((b) => ({ wert: 'b:' + b.id, name: 'Adressbuch ' + b.name, f: { art: 'buch', id: b.id } as Filter })),
    ...etiketten().map((e) => ({ wert: 'e:' + e.id, name: 'Etikett ' + e.name, f: { art: 'etikett', id: e.id } as Filter })),
  ]
  const startWert = start.art === 'buch' ? 'b:' + start.id : start.art === 'etikett' ? 'e:' + start.id : quellen[0]?.wert
  const [wert, setWert] = useState(startWert)
  const [bogen, setBogen] = useState(BOEGEN[0].id)
  const [haushalt, setHaushalt] = useState(true)
  const f = quellen.find((q) => q.wert === wert)?.f ?? start
  const ks = kontakteSichtbar().filter((k) => passt(k, f))
  const mit = ks.filter((k) => k.adr.length)
  let eintraege = mit.map((k) => ({ ks: [k], a: k.adr.find((x) => x.art === 'privat') ?? k.adr[0] }))
  if (haushalt) {
    const m = new Map<string, (typeof eintraege)[number]>()
    for (const e of eintraege) {
      const s = (e.a.str + e.a.plz).toLowerCase()
      const da = m.get(s)
      if (da) da.ks.push(...e.ks)
      else m.set(s, e)
    }
    eintraege = [...m.values()]
  }
  const name = (e: (typeof eintraege)[number]) => {
    if (e.ks.length === 1) return hatPerson(e.ks[0]) ? anzeigeName(e.ks[0], true) : e.ks[0].firma
    const nach = [...new Set(e.ks.map((k) => k.nach))]
    return nach.length === 1 ? `${e.ks.map((k) => k.vor).join(' und ')} ${nach[0]}` : e.ks.map((k) => anzeigeName(k)).join(' und ')
  }
  const bg = BOEGEN.find((b) => b.id === bogen)!
  return (
    <Dialog title="Adressetiketten drucken" onClose={zu} wide>
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Feld label="Für"><select className="nn-field" value={wert} onChange={(e) => setWert(e.target.value)}>{quellen.map((q) => <option key={q.wert} value={q.wert}>{q.name}</option>)}</select></Feld>
          <Feld label="Bogen"><select className="nn-field" value={bogen} onChange={(e) => setBogen(e.target.value)}>{BOEGEN.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Feld>
        </div>
        <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3">
          <span><span className="font-medium text-mist-100">Je Haushalt ein Etikett</span><span className="block text-xs text-mist-500">Gleiche Anschrift wird zu „Ruth und Herbert Hollis“.</span></span>
          <Check checked={haushalt} onChange={setHaushalt} aria-label="Je Haushalt ein Etikett" />
        </label>
        <p className="text-xs text-mist-500">{eintraege.length} Etiketten auf {Math.max(1, Math.ceil(eintraege.length / bg.je))} Blatt{ks.length - mit.length ? ` · ${ks.length - mit.length} ohne Adresse ausgelassen` : ''}</p>
        <div className="grid max-h-80 gap-1 overflow-y-auto rounded-[9px] border border-ink-700 bg-white p-2.5" style={{ gridTemplateColumns: `repeat(${bg.sp}, minmax(0, 1fr))` }}>
          {eintraege.slice(0, bg.je).map((e, i) => (
            <div key={i} className="min-h-14 rounded border border-dashed border-[#d6ccd3] px-2 py-1.5 text-[11px] leading-snug text-[#1a1418]">
              <strong className="block">{name(e)}</strong>{e.a.str}<br />{e.a.plz} {e.a.ort}{e.a.land !== 'Deutschland' ? <><br />{e.a.land}</> : null}
            </div>
          ))}
        </div>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Schließen</button>
        <button type="button" className="nn-btn nn-btn-accent" onClick={() => notiz('Attrappe: Etiketten.pdf würde jetzt geladen.')}>PDF laden</button>
      </Knoepfe>
    </Dialog>
  )
}
export const etikettenDruck = (f: Filter) => oeffnen((zu) => <Druck start={f} zu={zu} />)

// ---- Several contacts at once (Befund 5) -------------------------------------------------------------------------------

function Verschieben({ ids, zu, fertig }: { ids: string[]; zu: () => void; fertig: () => void }) {
  const ziele = schreibbareBuecher()
  const [ziel, setZiel] = useState(ziele.find((b) => b.freigaben.length)?.id ?? ziele[0]?.id ?? '')
  const zuLesen = ids.filter((id) => { const k = kontakt(id); return k && !schreibbareBuecher().some((b) => b.id === k.buch) }).length
  return (
    <Dialog title={`${ids.length} ${ids.length === 1 ? 'Kontakt' : 'Kontakte'} verschieben`} onClose={zu}>
      <div className="space-y-2 text-sm">
        {ziele.map((b) => (
          <label key={b.id} className={'flex items-center gap-3 rounded-[12px] border px-4 py-2.5 ' + (ziel === b.id ? 'border-accent-500 bg-[var(--color-accent-wash)]' : 'border-ink-700')}>
            <input type="radio" name="ziel" checked={ziel === b.id} onChange={() => setZiel(b.id)} className="accent-[var(--color-accent-500)]" />
            <BuchMark b={b} />
            <span className="flex-1 text-mist-100">{b.name}</span>
            {b.freigaben.length > 0 && <span className="text-xs text-mist-500">geteilt mit {b.freigaben.map((f) => vorname(f.konto)).join(', ')}</span>}
          </label>
        ))}
        {zuLesen > 0 && <p className="text-xs text-mist-500">{zuLesen} davon liegen in einem Adressbuch, das du nur lesen darfst. Die bleiben, wo sie sind.</p>}
        <p className="text-xs text-mist-500">Geräte, die das neue Adressbuch haben, holen die Kontakte beim nächsten Abgleich. Wer es mit dir teilt, sieht sie dann auch.</p>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button
          type="button"
          className="nn-btn nn-btn-accent"
          onClick={() => {
            for (const id of ids) {
              const k = kontakt(id)
              if (k && schreibbareBuecher().some((b) => b.id === k.buch)) {
                k.buch = ziel
                delete k.vomHandy
              }
            }
            changed()
            zu()
            fertig()
            notiz(`Verschoben nach „${buch(ziel)?.name}“.`)
          }}
        >
          Verschieben
        </button>
      </Knoepfe>
    </Dialog>
  )
}
export const verschiebenDialog = (ids: string[], fertig: () => void) => oeffnen((zu) => <Verschieben ids={ids} zu={zu} fertig={fertig} />)

function EtikettWahl({ ids, zu }: { ids: string[]; zu: () => void }) {
  const [, neu] = useState(0)
  return (
    <Dialog title="Etiketten" onClose={zu}>
      <p className="mb-3 text-sm text-mist-400">Für {ids.length === 1 ? anzeigeName(kontakt(ids[0])!) : `${ids.length} Kontakte`}. Etiketten gehören nur dir und kommen auf kein Handy.</p>
      <div className="space-y-1.5">
        {etiketten().map((e) => {
          const alle = ids.every((id) => kontakt(id)?.pers[S.ich]?.etiketten.includes(e.id))
          return (
            <label key={e.id} className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5 text-sm">
              <span className="flex items-center gap-2 text-mist-100"><span className="h-2 w-2 rounded-full" style={{ background: e.farbe }} />{e.name}</span>
              <Check
                checked={alle}
                aria-label={e.name}
                onChange={(an) => {
                  for (const id of ids) {
                    const k = kontakt(id)
                    if (!k) continue
                    const p = (k.pers[S.ich] ??= { ideen: [], etiketten: [], favorit: false })
                    p.etiketten = an ? [...new Set([...p.etiketten, e.id])] : p.etiketten.filter((x) => x !== e.id)
                  }
                  changed()
                  neu((x) => x + 1)
                }}
              />
            </label>
          )
        })}
      </div>
      <button type="button" className="nn-btn-quiet mt-3 text-sm" onClick={() => etikettDialog()}>Neues Etikett …</button>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-accent" onClick={zu}>Fertig</button>
      </Knoepfe>
    </Dialog>
  )
}
export const etikettWahl = (ids: string[]) => oeffnen((zu) => <EtikettWahl ids={ids} zu={zu} />)

// ---- Back to iCloud / fetch what is new (Befund 7 and 8) ---------------------------------------------------------------

function Zurueck({ quelleId, zu }: { quelleId: string; zu: () => void }) {
  const q = S.quellen.find((x) => x.id === quelleId)!
  const name = QN[q.art]
  const [welche, setWelche] = useState<string[]>(eigeneBuecher().filter((b) => b.besitzer === S.ich).map((b) => b.id))
  const zahl = kontakteSichtbar().filter((k) => welche.includes(k.buch)).length
  return (
    <Dialog title={`Zurück nach ${name}`} onClose={zu} medium>
      <div className="space-y-3 text-sm">
        <p className="text-mist-300">nexfolk schreibt die Kontakte dieser Adressbücher in dein {name} ({q.konto}). {q.art === 'icloud' ? 'iCloud hat nur ein Adressbuch; aus jedem nexfolk-Adressbuch wird dort eine Liste.' : 'Aus jedem nexfolk-Adressbuch wird ein Label.'}</p>
        {eigeneBuecher().filter((b) => b.besitzer === S.ich).map((b) => (
          <label key={b.id} className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5">
            <span className="flex items-center gap-2 text-mist-100"><BuchMark b={b} />{b.name}<span className="text-xs text-mist-500">{zaehle({ art: 'buch', id: b.id })}</span></span>
            <Check checked={welche.includes(b.id)} onChange={(an) => setWelche(an ? [...welche, b.id] : welche.filter((x) => x !== b.id))} aria-label={b.name} />
          </label>
        ))}
        <div className="rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-3 text-mist-200">
          <p>{zahl} Kontakte gehen nach {name}. 31 sind dort schon und werden nicht doppelt angelegt. Etiketten, Geschenkideen und Beziehungen bleiben in nexfolk.</p>
        </div>
        <p className="text-xs text-mist-500">Danach auf dem Handy: {name}-Kontakte wieder einschalten und nexfolk entfernen. nexfolk selbst löscht nichts.</p>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className="nn-btn nn-btn-accent" disabled={!welche.length} onClick={() => { zu(); notiz(`Attrappe: ${zahl} Kontakte nach ${name} geschrieben.`) }}>Nach {name} schreiben</button>
      </Knoepfe>
    </Dialog>
  )
}
export const zurueckDialog = (quelleId: string) => oeffnen((zu) => <Zurueck quelleId={quelleId} zu={zu} />)

const NEUE = [
  { name: 'Carla Neumann', nr: '0172 1122 330', wie: 'neu' },
  { name: 'Dirk Hoffmann', nr: '0151 6677 889', wie: 'neu' },
  { name: 'Praxis Dr. Ebert', nr: '0561 88 77 66', wie: 'neu' },
  { name: 'Ruth Hollis', nr: 'neue Mailadresse', wie: 'geändert' },
  { name: 'Yvonne Lux', nr: '0176 9090 121', wie: 'neu' },
]
function Nachholen({ quelleId, zu }: { quelleId: string; zu: () => void }) {
  const q = S.quellen.find((x) => x.id === quelleId)!
  const name = QN[q.art]
  const ziele = schreibbareBuecher()
  const [wahl, setWahl] = useState<Record<string, string>>(Object.fromEntries(NEUE.map((n) => [n.name, q.buch])))
  return (
    <Dialog title={`Neues aus ${name} holen`} onClose={zu} medium>
      <div className="space-y-2 text-sm">
        <p className="text-mist-300">Seit dem Umzug sind in {name} 4 Kontakte dazugekommen und einer hat sich geändert. Was nexfolk schon hat, holt es nicht doppelt.</p>
        {NEUE.map((n) => (
          <div key={n.name} className="flex flex-wrap items-center gap-3 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5">
            <span className="min-w-0 flex-1"><span className="font-medium text-mist-100">{n.name}</span><span className="block text-xs text-mist-500">{n.wie} · {n.nr}</span></span>
            {n.wie === 'neu' ? (
              <select className="nn-field h-9 w-auto" value={wahl[n.name]} onChange={(e) => setWahl({ ...wahl, [n.name]: e.target.value })} aria-label={`${n.name} kommt nach`}>
                {ziele.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                <option value="">nicht holen</option>
              </select>
            ) : (
              <span className="text-xs text-mist-500">wird in „Freunde und Familie“ ergänzt</span>
            )}
          </div>
        ))}
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className="nn-btn nn-btn-accent" onClick={() => { q.neu = 0; changed(); zu(); notiz('Attrappe: 4 neue Kontakte geholt, einer ergänzt.') }}>Holen</button>
      </Knoepfe>
    </Dialog>
  )
}
export const nachholenDialog = (quelleId: string) => oeffnen((zu) => <Nachholen quelleId={quelleId} zu={zu} />)

// ---- A device for the contacts account -----------------------------------------------------------------------------------

export const GERAET_ART: Record<Geraet['art'], string> = { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', android: 'Android mit DAVx5', thunderbird: 'Thunderbird', outlook: 'Outlook mit CalDav Synchronizer', andere: 'Anderes Programm' }

function GeraetForm({ g, zu }: { g?: Geraet; zu: () => void }) {
  const [name, setName] = useState(g?.name ?? '')
  const [art, setArt] = useState<Geraet['art']>(g?.art ?? 'iphone')
  const [welche, setWelche] = useState<string[]>(g?.buecher ?? meineBuecher().filter((b) => !b.mitlesen).map((b) => b.id))
  const [fertig, setFertig] = useState<Geraet | null>(null)
  if (fertig) {
    const apple = ['iphone', 'ipad', 'mac'].includes(fertig.art)
    return (
      <Dialog title={`${fertig.name} einrichten`} onClose={zu} medium>
        <div className="space-y-3 text-sm">
          {apple ? (
            <div className="flex flex-wrap items-start gap-4">
              <div className="h-40 w-40 shrink-0 rounded-[9px] bg-white p-2" aria-label="QR-Code (Beispiel)">
                <svg viewBox="0 0 25 25" className="h-full w-full" fill="#14141a">
                  {Array.from({ length: 220 }, (_, i) => ((i * 7919) % 13 > 6 ? <rect key={i} x={(i * 7) % 25} y={Math.floor((i * 7) / 25) % 25} width="1" height="1" /> : null))}
                  {[[0, 0], [18, 0], [0, 18]].map(([x, y]) => <g key={`${x}${y}`}><rect x={x} y={y} width="7" height="7" /><rect x={x + 1} y={y + 1} width="5" height="5" fill="#fff" /><rect x={x + 2} y={y + 2} width="3" height="3" /></g>)}
                </svg>
              </div>
              <ol className="min-w-0 flex-1 list-decimal space-y-1.5 pl-4 text-mist-200">
                <li>QR-Code mit der Kamera scannen oder den Link auf dem Gerät öffnen.</li>
                <li>„Profil laden“, dann in den Einstellungen installieren. Es legt {fertig.buecher.length} Kontaktkonten an, je Adressbuch eins.</li>
                <li>Einstellungen › Apps › Kontakte › Standardaccount: wohin neue Kontakte vom Handy gehen.</li>
              </ol>
            </div>
          ) : (
            <>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3">
                <dt className="text-mist-500">Adresse</dt><dd className="font-mono text-mist-100">https://folk.hollis.example/dav/</dd>
                <dt className="text-mist-500">Benutzername</dt><dd className="font-mono text-mist-100">{S.ich}</dd>
                <dt className="text-mist-500">Gerätepasswort</dt><dd className="font-mono text-mist-100">hk4t-92mz-x7pq-c3wd</dd>
              </dl>
              <ol className="list-decimal space-y-1.5 pl-4 text-mist-200">
                {fertig.art === 'android' && <><li>DAVx5 installieren (F-Droid oder Play Store).</li><li>„Mit URL und Benutzername anmelden“, die drei Angaben eintragen.</li><li>Unter CardDAV die Adressbücher anhaken. Gruppen-Einstellung: „Gruppen sind eigene vCards“.</li></>}
                {fertig.art === 'outlook' && <><li>Das kostenlose Zusatzprogramm „CalDav Synchronizer“ installieren.</li><li>Neues Profil „CardDAV“, die drei Angaben eintragen, je Adressbuch ein Outlook-Kontaktordner.</li></>}
                {['thunderbird', 'andere'].includes(fertig.art) && <><li>Im Programm ein CardDAV-Adressbuch hinzufügen.</li><li>Adresse, Benutzername und Gerätepasswort eintragen.</li></>}
              </ol>
              <p className="text-xs text-mist-500">Das Gerätepasswort siehst du nur jetzt. Es gilt nur für die Kontakte, nicht für die Anmeldung in nexfolk.</p>
            </>
          )}
        </div>
        <Knoepfe><button type="button" className="nn-btn nn-btn-accent" onClick={zu}>Fertig</button></Knoepfe>
      </Dialog>
    )
  }
  return (
    <Dialog title={g ? g.name : 'Gerät hinzufügen'} onClose={zu} medium>
      <div className="space-y-4 text-sm">
        {!g && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Feld label="Name"><input className="nn-field" value={name} placeholder="iPhone von Sam" onChange={(e) => setName(e.target.value)} autoFocus /></Feld>
            <Feld label="Art"><select className="nn-field" value={art} onChange={(e) => setArt(e.target.value as Geraet['art'])}>{Object.entries(GERAET_ART).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Feld>
          </div>
        )}
        <div className="space-y-1.5">
          <p className="font-medium text-mist-100">Diese Adressbücher kommen aufs Gerät</p>
          {meineBuecher().map((b) => (
            <label key={b.id} className={'flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5 ' + (b.mitlesen ? 'opacity-60' : '')}>
              <span className="flex items-center gap-2 text-mist-100"><BuchMark b={b} />{b.name}{b.mitlesen && <span className="text-xs text-mist-500">kommt direkt von {quellName(b)}</span>}{b.besitzer !== S.ich && <span className="text-xs text-mist-500">von {vorname(b.besitzer)}</span>}</span>
              <Check checked={!b.mitlesen && welche.includes(b.id)} disabled={Boolean(b.mitlesen)} onChange={(an) => setWelche(an ? [...welche, b.id] : welche.filter((x) => x !== b.id))} aria-label={b.name} />
            </label>
          ))}
        </div>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button
          type="button"
          className="nn-btn nn-btn-accent"
          disabled={!welche.length}
          onClick={() => {
            if (g) {
              g.buecher = welche
              changed()
              zu()
              notiz('Das Gerät holt die Änderung beim nächsten Abgleich.')
              return
            }
            const neu: Geraet = { id: neueId('g'), name: name.trim() || GERAET_ART[art], art, buecher: welche, zuletzt: 'noch nie', besitzer: S.ich }
            S.geraete.push(neu)
            changed()
            setFertig(neu)
          }}
        >
          {g ? 'Sichern' : 'Weiter'}
        </button>
      </Knoepfe>
    </Dialog>
  )
}
export const geraetDialog = (g?: Geraet) => oeffnen((zu) => <GeraetForm g={g} zu={zu} />)

export { BookUser, Link2 }
