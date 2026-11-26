/**
 * Contacts from elsewhere: a vCard file into a book, a move from iCloud or another CardDAV server. Reading along
 * (the source stays the source) and Google come in a later round; the dialogs say so instead of pretending.
 */
import { FileUp } from 'lucide-react'
import { useState } from 'react'

import { api } from '../api/client'
import { problemText } from '../lib/errors'
import { Badge, Button, CheckboxRow, Field, Notice, Segment, SelectField } from '../vendor/nexui'
import { Fehler, Fenster, Leise } from './fenster'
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
    <Fenster
      titel="vCard-Datei laden"
      zu={zu}
      breit
      testId="vcard-dialog"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>Abbrechen</Button>
          <Button kind="primary" icon="Upload" busy={laeuft} disabled={!datei} onClick={() => void laden_()} testId="vcard-load">Laden</Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button kind="secondary" icon={FileUp} accept=".vcf,text/vcard,text/x-vcard" onFile={setDatei} testId="vcard-file">Datei auswählen</Button>
        <span className="min-w-0 font-medium">{datei?.name ?? ''}</span>
      </div>
      <Leise>.vcf, auch mit vielen Kontakten. Gruppen aus der Datei werden Etiketten.</Leise>
      <SelectField label="In welches Adressbuch" value={ziel} onChange={(e) => setZiel(e.target.value)} options={[{ value: 'neu', label: 'Neues Adressbuch' }, ...ziele.map((b) => ({ value: b.id, label: b.name }))]} />
      {ziel === 'neu' && <Field label="Name des neuen Adressbuchs" value={name} placeholder={datei?.name.replace(/\.vcf$/i, '') ?? 'zum Beispiel Alte Kontakte'} onChange={(e) => setName(e.target.value)} />}
      <Leise>Ein Kontakt, den es im Adressbuch schon gibt (gleiche Kennung aus derselben Quelle), wird aktualisiert statt verdoppelt.</Leise>
      <Fehler text={fehler} />
    </Fenster>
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
      <Fenster
        titel="Aus Google"
        zu={zu}
        breit
        knoepfe={
          <>
            <Button kind="secondary" icon="X" onClick={zu}>Schließen</Button>
            <Button kind="primary" icon={FileUp} onClick={() => { zu(); vcardDialog() }}>vCard-Datei laden</Button>
          </>
        }
      >
        <p className="m-0">Die direkte Verbindung zu Google kommt in einer späteren Runde.</p>
        <p className="m-0">Bis dahin: In Google Kontakte unter „Exportieren“ das Format vCard wählen und die Datei hier über „vCard-Datei laden“ holen.</p>
      </Fenster>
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
      <Fenster titel="Verbunden" zu={zu} knoepfe={<Button kind="primary" icon="Check" onClick={zu}>Fertig</Button>}>
        <p className="m-0">{mitgelesen.map((n) => `„${n}“`).join(', ')} steht jetzt unter „Mitgelesen“. nexfolk gleicht alle 15 Minuten ab{schreiben ? ' und schreibt Änderungen zurück' : ' und zeigt die Kontakte nur'}.</p>
        <Leise>Auf dem Handy bleibt alles, wie es ist: Diese Kontakte kommen weiter direkt von {QN[art]}, nexfolk gibt sie nicht noch einmal weiter.</Leise>
      </Fenster>
    )

  if (fertig)
    return (
      <Fenster titel="Umgezogen" zu={zu} knoepfe={<Button kind="primary" icon="Check" onClick={zu}>Fertig</Button>}>
        {fertig.map((e) => <p key={e.book} className="m-0">{zusammenfassung(e)}</p>)}
        <Notice tone="ok" title="Jetzt noch auf dem Handy">
          1. Unter Einstellungen › Mein Konto › Auf iPhone und Co das Adressbuch aufs Handy holen. 2. Wenn dort alles da ist: {art === 'icloud' ? 'Einstellungen › [dein Name] › iCloud › Kontakte ausschalten.' : `die Kontakte von ${QN[art]} auf dem Handy ausschalten.`} Sonst steht jeder Kontakt zweimal da. In {QN[art]} selbst löscht nexfolk nichts.
        </Notice>
      </Fenster>
    )

  if (gefunden)
    return (
      <Fenster
        titel={`${QN[art]} · ${konto}`}
        zu={zu}
        breit
        testId="source-books"
        knoepfe={
          <>
            <Button kind="secondary" icon="X" onClick={zu}>Abbrechen</Button>
            <Button
              kind="primary"
              icon={modus === 'mitlesen' ? 'Link' : 'ArrowRightLeft'}
              busy={laeuft}
              disabled={!wahl.length}
              testId="source-go"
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
              {modus === 'mitlesen' ? 'Mitlesen' : 'Umziehen'}
            </Button>
          </>
        }
      >
        <Segment<'umziehen' | 'mitlesen'>
          label="Wie?"
          value={modus}
          onChange={setModus}
          options={[{ value: 'umziehen', label: 'Umziehen', icon: 'ArrowRightLeft' }, { value: 'mitlesen', label: 'Mitlesen', icon: 'Link' }]}
          hints={[
            <>
              <strong>Umziehen</strong> <Badge tone="accent">Empfohlen</Badge> Einmal herüberholen, danach ist nexfolk die Quelle. Listen werden deine Etiketten. Das Passwort merkt sich nexfolk nicht.
            </>,
            <>
              <strong>Mitlesen</strong>: {QN[art]} bleibt die Quelle, nexfolk gleicht alle 15 Minuten ab. Dein Handy holt diese Kontakte weiter direkt von {QN[art]}. Dafür merkt sich nexfolk das Passwort, verschlüsselt. Gut für Kontakte, die die Firma vorgibt.
            </>,
          ]}
          testId="source-mode"
        />
        {modus === 'mitlesen' && (
          <CheckboxRow
            label={`Änderungen zurück nach ${QN[art]} schreiben`}
            hint={`Aus: nexfolk zeigt die Kontakte nur. Ändern beide Seiten denselben Kontakt, gilt ${QN[art]}.`}
            checked={schreiben}
            onChange={setSchreiben}
          />
        )}
        {gefunden.map((b) => (
          <CheckboxRow
            key={b.url}
            label={art === 'icloud' && ['card', 'contacts'].includes(b.name.toLowerCase()) ? 'iCloud-Kontakte' : b.name}
            checked={wahl.includes(b.url)}
            onChange={(an) => setWahl(an ? [...wahl, b.url] : wahl.filter((x) => x !== b.url))}
          />
        ))}
        <Fehler text={fehler} />
      </Fenster>
    )

  return (
    <Fenster
      titel={`${QN[art]} verbinden`}
      zu={zu}
      breit
      testId="source-connect"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>Abbrechen</Button>
          <Button
            kind="primary"
            icon="Plug"
            busy={laeuft}
            disabled={!konto.trim() || !pw || (art === 'carddav' && !url.trim())}
            testId="source-connect-go"
            onClick={() => void mitFehler(async () => {
              const antwort = await quellenApi.buecher(zugang)
              setGefunden(antwort.books)
              setWahl(antwort.books.map((b) => b.url))
            })}
          >
            Verbinden
          </Button>
        </>
      }
    >
      {art === 'icloud' ? (
        <>
          <Field label="Apple-ID" value={konto} autoComplete="off" onChange={(e) => setKonto(e.target.value)} />
          <Field label="App-spezifisches Passwort" mono type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} hints={['account.apple.com › Anmeldung und Sicherheit › App-spezifische Passwörter. Dein normales Apple-Passwort funktioniert hier nicht.']} />
        </>
      ) : (
        <>
          <Field label="Adresse" value={url} onChange={(e) => setUrl(e.target.value)} hints={['Die Adresse des CardDAV-Servers, zum Beispiel https://cloud.example.org/remote.php/dav/']} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Benutzername" value={konto} autoComplete="off" onChange={(e) => setKonto(e.target.value)} />
            <Field label="Passwort" type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
          </div>
        </>
      )}
      <Fehler text={fehler} />
    </Fenster>
  )
}
export const quelleDialog = (art: 'icloud' | 'google' | 'carddav') => oeffnen((zu) => <QuelleVerbinden art={art} zu={zu} />)

// ---- Saving ----

/** A file from the server, saved by the browser (the address answers with Content-Disposition). */
export function sichern(book?: string) {
  window.location.assign(book ? `/api/export.vcf?book=${encodeURIComponent(book)}` : '/api/export.vcf')
}
