/**
 * Contacts from elsewhere: a vCard file into a book, a move from iCloud or another CardDAV server. Reading along
 * (the source stays the source) and Google come in a later round; the dialogs say so instead of pretending.
 */
import { useState, type ReactNode } from 'react'

import { api } from '../api/client'
import { Check } from '../components/Check'
import { Dialog } from '../components/Dialog'
import { problemText } from '../lib/errors'
import { notiz, oeffnen } from './host'
import { laden, schreibbareBuecher, useFolk } from './store'

type Ergebnis = { book: string; name: string; created: number; updated: number; skipped: number; labels: string[] }
type Fernbuch = { url: string; name: string }

const quellenApi = {
  datei: (datei: Blob, ziel: { book?: string; name?: string }) =>
    api<Ergebnis>('/api/import/vcard', { method: 'POST', raw: datei, query: ziel, headers: { 'Content-Type': 'text/vcard' } }),
  buecher: (body: object) => api<{ books: Fernbuch[] }>('/api/sources/books', { method: 'POST', body }),
  umziehen: (body: object) => api<{ books: Ergebnis[] }>('/api/sources/move', { method: 'POST', body }),
  mitlesen: (body: object) => api<{ books: { book: string; name: string }[] }>('/api/sources/read-along', { method: 'POST', body }),
}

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
function Fehler({ text }: { text: string }) {
  return text ? <p role="alert" className="rounded-[9px] border border-bad-500/40 px-3 py-2 text-sm text-bad-500">{text}</p> : null
}

function zusammenfassung(e: Ergebnis): string {
  const teile = [`${e.created} neu`]
  if (e.updated) teile.push(`${e.updated} aktualisiert`)
  if (e.skipped) teile.push(`${e.skipped} ohne Namen übersprungen`)
  if (e.labels.length) teile.push(`Etiketten: ${e.labels.join(', ')}`)
  return `„${e.name}“: ${teile.join(', ')}.`
}

// ---- A vCard file ----

function VcardLaden({ zu }: { zu: () => void }) {
  useFolk()
  const ziele = schreibbareBuecher()
  const [datei, setDatei] = useState<File | null>(null)
  const [ziel, setZiel] = useState('neu')
  const [name, setName] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const laden_ = async () => {
    if (!datei) return
    setLaeuft(true)
    setFehler('')
    try {
      const e = await quellenApi.datei(datei, ziel === 'neu' ? { name: name.trim() || datei.name.replace(/\.vcf$/i, '') } : { book: ziel })
      await laden()
      zu()
      notiz(zusammenfassung(e))
    } catch (err) {
      setFehler(problemText(err))
    } finally {
      setLaeuft(false)
    }
  }
  return (
    <Dialog title="vCard-Datei laden" onClose={zu} medium>
      <div className="space-y-4 text-sm">
        <label className="block w-full cursor-pointer rounded-[12px] border border-dashed border-ink-600 px-4 py-6 text-center text-mist-400 hover:border-accent-500">
          {datei ? <span className="font-semibold text-mist-100">{datei.name}</span> : 'Datei auswählen'}
          <span className="block text-xs">.vcf, auch mit vielen Kontakten. Gruppen aus der Datei werden Etiketten.</span>
          <input type="file" accept=".vcf,text/vcard,text/x-vcard" className="sr-only" onChange={(e) => setDatei(e.target.files?.[0] ?? null)} />
        </label>
        <Feld label="In welches Adressbuch">
          <select className="nn-field" value={ziel} onChange={(e) => setZiel(e.target.value)}>
            <option value="neu">Neues Adressbuch</option>
            {ziele.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </Feld>
        {ziel === 'neu' && <Feld label="Name des neuen Adressbuchs"><input className="nn-field" value={name} placeholder={datei?.name.replace(/\.vcf$/i, '') ?? 'zum Beispiel Alte Kontakte'} onChange={(e) => setName(e.target.value)} /></Feld>}
        <p className="text-xs text-mist-500">Ein Kontakt, den es im Adressbuch schon gibt (gleiche Kennung aus derselben Quelle), wird aktualisiert statt verdoppelt.</p>
        <Fehler text={fehler} />
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className="nn-btn nn-btn-accent" disabled={!datei || laeuft} onClick={() => void laden_()}>{laeuft ? 'Lädt …' : 'Laden'}</button>
      </Knoepfe>
    </Dialog>
  )
}
export const vcardDialog = () => oeffnen((zu) => <VcardLaden zu={zu} />)

// ---- iCloud or another CardDAV server ----

const QN: Record<string, string> = { icloud: 'iCloud', google: 'Google', carddav: 'CardDAV-Server' }

function QuelleVerbinden({ art, zu }: { art: 'icloud' | 'google' | 'carddav'; zu: () => void }) {
  const [konto, setKonto] = useState('')
  const [pw, setPw] = useState('')
  const [url, setUrl] = useState('')
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const [gefunden, setGefunden] = useState<Fernbuch[] | null>(null)
  const [wahl, setWahl] = useState<string[]>([])
  const [fertig, setFertig] = useState<Ergebnis[] | null>(null)
  const [modus, setModus] = useState<'umziehen' | 'mitlesen'>('umziehen')
  const [schreiben, setSchreiben] = useState(true)
  const [mitgelesen, setMitgelesen] = useState<string[] | null>(null)
  const zugang = { kind: art, url: url.trim(), user: konto.trim(), password: pw }

  if (art === 'google')
    return (
      <Dialog title="Aus Google" onClose={zu} medium>
        <div className="space-y-3 text-sm text-mist-300">
          <p>Die direkte Verbindung zu Google kommt in einer späteren Runde.</p>
          <p>Bis dahin: In Google Kontakte unter „Exportieren“ das Format vCard wählen und die Datei hier über „vCard-Datei laden“ holen.</p>
        </div>
        <Knoepfe>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Schließen</button>
          <button type="button" className="nn-btn nn-btn-accent" onClick={() => { zu(); vcardDialog() }}>vCard-Datei laden</button>
        </Knoepfe>
      </Dialog>
    )

  const mitFehler = async (schritt: () => Promise<void>) => {
    setLaeuft(true)
    setFehler('')
    try {
      await schritt()
    } catch (err) {
      setFehler(problemText(err))
    } finally {
      setLaeuft(false)
    }
  }

  if (mitgelesen)
    return (
      <Dialog title="Verbunden" onClose={zu}>
        <div className="space-y-3 text-sm">
          <p className="text-mist-200">{mitgelesen.map((n) => `„${n}“`).join(', ')} steht jetzt unter „Mitgelesen“. nexfolk gleicht alle 15 Minuten ab{schreiben ? ' und schreibt Änderungen zurück' : ' und zeigt die Kontakte nur'}.</p>
          <p className="text-mist-400">Auf dem Handy bleibt alles, wie es ist: Diese Kontakte kommen weiter direkt von {QN[art]}, nexfolk gibt sie nicht noch einmal weiter.</p>
        </div>
        <Knoepfe><button type="button" className="nn-btn nn-btn-accent" onClick={zu}>Fertig</button></Knoepfe>
      </Dialog>
    )

  if (fertig)
    return (
      <Dialog title="Umgezogen" onClose={zu}>
        <div className="space-y-3 text-sm">
          {fertig.map((e) => <p key={e.book} className="text-mist-200">{zusammenfassung(e)}</p>)}
          <div className="rounded-[12px] bg-[var(--color-accent-wash)] px-4 py-3 text-mist-200">
            <p className="font-semibold">Jetzt noch auf dem Handy</p>
            <p className="mt-1 text-xs">1. Unter „Auf iPhone und Co“ das Adressbuch aufs Handy holen. 2. Wenn dort alles da ist: {art === 'icloud' ? 'Einstellungen › [dein Name] › iCloud › Kontakte ausschalten.' : `die Kontakte von ${QN[art]} auf dem Handy ausschalten.`} Sonst steht jeder Kontakt zweimal da. In {QN[art]} selbst löscht nexfolk nichts.</p>
          </div>
        </div>
        <Knoepfe><button type="button" className="nn-btn nn-btn-accent" onClick={zu}>Fertig</button></Knoepfe>
      </Dialog>
    )

  if (gefunden)
    return (
      <Dialog title={`${QN[art]} · ${konto}`} onClose={zu} medium>
        <div className="space-y-3 text-sm">
          <fieldset className="space-y-2">
            <legend className="font-medium text-mist-100">Wie?</legend>
            <label className={'flex gap-3 rounded-[12px] border px-4 py-3 ' + (modus === 'umziehen' ? 'border-accent-500 bg-[var(--color-accent-wash)]' : 'border-ink-700')}>
              <input type="radio" name="modus" checked={modus === 'umziehen'} onChange={() => setModus('umziehen')} className="mt-1 accent-[var(--color-accent-500)]" />
              <span><span className="font-semibold text-mist-100">Umziehen</span> <span className="rounded-md bg-[var(--color-accent-wash)] px-1.5 text-[11px] font-semibold text-accent-400">Empfohlen</span>
                <span className="mt-0.5 block text-xs text-mist-500">Einmal herüberholen, danach ist nexfolk die Quelle. Listen werden deine Etiketten. Das Passwort merkt sich nexfolk nicht.</span></span>
            </label>
            <label className={'flex gap-3 rounded-[12px] border px-4 py-3 ' + (modus === 'mitlesen' ? 'border-accent-500 bg-[var(--color-accent-wash)]' : 'border-ink-700')}>
              <input type="radio" name="modus" checked={modus === 'mitlesen'} onChange={() => setModus('mitlesen')} className="mt-1 accent-[var(--color-accent-500)]" />
              <span><span className="font-semibold text-mist-100">Mitlesen</span>
                <span className="mt-0.5 block text-xs text-mist-500">{QN[art]} bleibt die Quelle, nexfolk gleicht alle 15 Minuten ab. Dein Handy holt diese Kontakte weiter direkt von {QN[art]}. Dafür merkt sich nexfolk das Passwort, verschlüsselt. Gut für Kontakte, die die Firma vorgibt.</span></span>
            </label>
            {modus === 'mitlesen' && (
              <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3">
                <span><span className="font-medium text-mist-100">Änderungen zurück nach {QN[art]} schreiben</span>
                  <span className="block text-xs text-mist-500">Aus: nexfolk zeigt die Kontakte nur. Ändern beide Seiten denselben Kontakt, gilt {QN[art]}.</span></span>
                <Check checked={schreiben} onChange={setSchreiben} aria-label="Zurückschreiben" />
              </label>
            )}
          </fieldset>
          {gefunden.map((b) => (
            <label key={b.url} className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5">
              <span className="text-mist-100">{art === 'icloud' && ['card', 'contacts'].includes(b.name.toLowerCase()) ? 'iCloud-Kontakte' : b.name}</span>
              <Check checked={wahl.includes(b.url)} onChange={(an) => setWahl(an ? [...wahl, b.url] : wahl.filter((x) => x !== b.url))} aria-label={b.name} />
            </label>
          ))}
          <Fehler text={fehler} />
        </div>
        <Knoepfe>
          <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
          <button
            type="button"
            className="nn-btn nn-btn-accent"
            disabled={!wahl.length || laeuft}
            onClick={() => void mitFehler(async () => {
              if (modus === 'mitlesen') {
                const antwort = await quellenApi.mitlesen({ ...zugang, books: wahl, write: schreiben })
                await laden()
                setMitgelesen(antwort.books.map((b) => b.name))
                return
              }
              const antwort = await quellenApi.umziehen({ ...zugang, books: wahl })
              await laden()
              setFertig(antwort.books)
            })}
          >
            {laeuft ? 'Holt die Kontakte …' : modus === 'mitlesen' ? 'Mitlesen' : 'Umziehen'}
          </button>
        </Knoepfe>
      </Dialog>
    )

  return (
    <Dialog title={`${QN[art]} verbinden`} onClose={zu} medium>
      <div className="space-y-4">
        {art === 'icloud' ? (
          <>
            <Feld label="Apple-ID"><input className="nn-field" value={konto} autoComplete="off" onChange={(e) => setKonto(e.target.value)} /></Feld>
            <Feld label="App-spezifisches Passwort" hint="account.apple.com › Anmeldung und Sicherheit › App-spezifische Passwörter. Dein normales Apple-Passwort funktioniert hier nicht.">
              <input className="nn-field font-mono" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
            </Feld>
          </>
        ) : (
          <>
            <Feld label="Adresse" hint="Die Adresse des CardDAV-Servers, zum Beispiel https://cloud.example.org/remote.php/dav/"><input className="nn-field" value={url} onChange={(e) => setUrl(e.target.value)} /></Feld>
            <div className="grid gap-3 sm:grid-cols-2">
              <Feld label="Benutzername"><input className="nn-field" value={konto} autoComplete="off" onChange={(e) => setKonto(e.target.value)} /></Feld>
              <Feld label="Passwort"><input className="nn-field" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} /></Feld>
            </div>
          </>
        )}
        <Fehler text={fehler} />
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button
          type="button"
          className="nn-btn nn-btn-accent"
          disabled={laeuft || !konto.trim() || !pw || (art === 'carddav' && !url.trim())}
          onClick={() => void mitFehler(async () => {
            const antwort = await quellenApi.buecher(zugang)
            setGefunden(antwort.books)
            setWahl(antwort.books.map((b) => b.url))
          })}
        >
          {laeuft ? 'Verbindet …' : 'Verbinden'}
        </button>
      </Knoepfe>
    </Dialog>
  )
}
export const quelleDialog = (art: 'icloud' | 'google' | 'carddav') => oeffnen((zu) => <QuelleVerbinden art={art} zu={zu} />)

// ---- Saving ----

/** A file from the server, saved by the browser (the address answers with Content-Disposition). */
export function sichern(book?: string) {
  window.location.assign(book ? `/api/export.vcf?book=${encodeURIComponent(book)}` : '/api/export.vcf')
}
