/**
 * Contacts from elsewhere: a vCard file into a book, a move from iCloud, Google or another CardDAV server, or reading
 * along (the source stays the source). Google signs in on Google's page and comes back with `?google=` in the address
 * (`GoogleRueckkehr`); its first step is in `google.tsx`.
 */
import { FileUp } from 'lucide-react'
import i18n from 'i18next'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../api/client'
import { problemText } from '../lib/errors'
import { Badge, Button, CheckboxRow, Field, Notice, Segment, SelectField } from '../vendor/nexui'
import { Fehler, Fenster, Leise } from './fenster'
import { GoogleAnmelden, googleApi, googleRueckkehr, ohneGoogle, type GoogleKonto, type Rueckkehr } from './google'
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
  const teile = [i18n.t('folk.sources.created', { count: e.created })]
  if (e.updated) teile.push(i18n.t('folk.sources.updated', { count: e.updated }))
  if (e.skipped) teile.push(i18n.t('folk.sources.skipped', { count: e.skipped }))
  if (e.labels.length) teile.push(i18n.t('folk.sources.labels', { names: e.labels.join(', ') }))
  return i18n.t('folk.sources.summary', { name: e.name, parts: teile.join(', ') })
}

// ---- A vCard file ----

function VcardLaden({ zu }: { zu: () => void }) {
  const { t } = useTranslation()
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
      titel={t('folk.sources.vcard.title')}
      zu={zu}
      breit
      testId="vcard-dialog"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>{t('common.cancel')}</Button>
          <Button kind="primary" icon="Upload" busy={laeuft} disabled={!datei} onClick={() => void laden_()} testId="vcard-load">{t('folk.sources.vcard.load')}</Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button kind="secondary" icon={FileUp} accept=".vcf,text/vcard,text/x-vcard" onFile={setDatei} testId="vcard-file">{t('folk.sources.vcard.pickFile')}</Button>
        <span className="min-w-0 font-medium">{datei?.name ?? ''}</span>
      </div>
      <Leise>{t('folk.sources.vcard.fileHint')}</Leise>
      <SelectField label={t('folk.sources.vcard.target')} value={ziel} onChange={(e) => setZiel(e.target.value)} options={[{ value: 'neu', label: t('folk.sources.vcard.newBook') }, ...ziele.map((b) => ({ value: b.id, label: b.name }))]} />
      {ziel === 'neu' && <Field label={t('folk.sources.vcard.newName')} value={name} placeholder={datei?.name.replace(/\.vcf$/i, '') ?? t('folk.sources.vcard.namePlaceholder')} onChange={(e) => setName(e.target.value)} />}
      <Leise>{t('folk.sources.vcard.sameHint')}</Leise>
      <Fehler text={fehler} />
    </Fenster>
  )
}
export const vcardDialog = () => oeffnen((zu) => <VcardLaden zu={zu} />)

// ---- iCloud or another CardDAV server ----

/** Back from Google: the Google account's books, ready to choose; or why that did not work, in the same window. */
type GoogleStart = { konto?: GoogleKonto; buecher?: Fernbuch[]; fehler?: string }

function QuelleVerbinden({ art, start, zu }: { art: 'icloud' | 'google' | 'carddav'; start?: GoogleStart; zu: () => void }) {
  const { t } = useTranslation()
  const quelle = t(`folk.sources.sourceName.${art}`)
  const [konto, setKonto] = useState(start?.konto?.email ?? '')
  const [login, setLogin] = useState<number | null>(start?.konto?.id ?? null)
  const [pw, setPw] = useState('')
  const [url, setUrl] = useState('')
  const [fehler, setFehler] = useState(start?.fehler ?? '')
  const [laeuft, setLaeuft] = useState(false)
  const [gefunden, setGefunden] = useState<Fernbuch[] | null>(start?.buecher ?? null)
  const [wahl, setWahl] = useState<string[]>((start?.buecher ?? []).map((b) => b.url))
  const [fertig, setFertig] = useState<Ergebnis[] | null>(null)
  const [modus, setModus] = useState<'umziehen' | 'mitlesen'>('umziehen')
  const [schreiben, setSchreiben] = useState(true)
  const [mitgelesen, setMitgelesen] = useState<string[] | null>(null)
  const zugang = { kind: art, url: url.trim(), user: konto.trim(), password: pw }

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

  if (art === 'google' && !gefunden)
    return (
      <Fenster titel={t('folk.sources.google.title')} zu={zu} breit testId="google-connect" knoepfe={<Button kind="secondary" icon="X" onClick={zu}>{t('common.close')}</Button>}>
        <GoogleAnmelden
          laeuft={laeuft}
          vcard={() => { zu(); vcardDialog() }}
          waehlen={(k) => void mitFehler(async () => {
            const antwort = await googleApi.buecher(k.id)
            setKonto(k.email)
            setLogin(k.id)
            setGefunden(antwort.books)
            setWahl(antwort.books.map((b) => b.url))
          })}
        />
        <Fehler text={fehler} />
      </Fenster>
    )

  if (mitgelesen)
    return (
      <Fenster titel={t('folk.sources.readAlong.doneTitle')} zu={zu} knoepfe={<Button kind="primary" icon="Check" onClick={zu}>{t('common.done')}</Button>}>
        <p className="m-0">{t(schreiben ? 'folk.sources.readAlong.doneWrite' : 'folk.sources.readAlong.doneShow', { names: mitgelesen.map((n) => t('folk.sources.quoted', { name: n })).join(', ') })}</p>
        <Leise>{t('folk.sources.readAlong.phoneStays', { source: quelle })}</Leise>
      </Fenster>
    )

  if (fertig)
    return (
      <Fenster titel={t('folk.sources.moved.title')} zu={zu} knoepfe={<Button kind="primary" icon="Check" onClick={zu}>{t('common.done')}</Button>}>
        {fertig.map((e) => <p key={e.book} className="m-0">{zusammenfassung(e)}</p>)}
        <Notice tone="ok" title={t('folk.sources.moved.phoneTitle')}>
          {t('folk.sources.moved.step1')} {t('folk.sources.moved.step2')}{' '}
          {art === 'icloud' ? t('folk.sources.moved.offIcloud') : t('folk.sources.moved.offOther', { source: quelle })} {t('folk.sources.moved.twice', { source: quelle })}
        </Notice>
      </Fenster>
    )

  if (gefunden)
    return (
      <Fenster
        titel={`${quelle} · ${konto}`}
        zu={zu}
        breit
        testId="source-books"
        knoepfe={
          <>
            <Button kind="secondary" icon="X" onClick={zu}>{t('common.cancel')}</Button>
            <Button
              kind="primary"
              icon={modus === 'mitlesen' ? 'Link' : 'ArrowRightLeft'}
              busy={laeuft}
              disabled={!wahl.length}
              testId="source-go"
              onClick={() => void mitFehler(async () => {
                const google = art === 'google' && login !== null
                if (modus === 'mitlesen') {
                  const antwort = google ? await googleApi.mitlesen(login, wahl, schreiben) : await quellenApi.mitlesen({ ...zugang, books: wahl, write: schreiben })
                  await laden()
                  setMitgelesen(antwort.books.map((b) => b.name))
                  return
                }
                const antwort = google ? await googleApi.umziehen(login, wahl) : await quellenApi.umziehen({ ...zugang, books: wahl })
                await laden()
                setFertig(antwort.books)
              })}
            >
              {t(modus === 'mitlesen' ? 'folk.sources.mode.readAlong' : 'folk.sources.mode.move')}
            </Button>
          </>
        }
      >
        <Segment<'umziehen' | 'mitlesen'>
          label={t('folk.sources.mode.how')}
          value={modus}
          onChange={setModus}
          options={[{ value: 'umziehen', label: t('folk.sources.mode.move'), icon: 'ArrowRightLeft' }, { value: 'mitlesen', label: t('folk.sources.mode.readAlong'), icon: 'Link' }]}
          hints={[
            <>
              <strong>{t('folk.sources.mode.move')}</strong> <Badge tone="accent">{t('folk.sources.mode.recommended')}</Badge> {t(art === 'google' ? 'folk.google.mode.moveHint' : 'folk.sources.mode.moveHint')}
            </>,
            <>
              <strong>{t('folk.sources.mode.readAlong')}</strong>: {art === 'google' ? t('folk.google.mode.readAlongHint') : t('folk.sources.mode.readAlongHint', { source: quelle })}
            </>,
          ]}
          testId="source-mode"
        />
        {modus === 'mitlesen' && (
          <CheckboxRow
            label={t('folk.sources.mode.writeBack', { source: quelle })}
            hint={t('folk.sources.mode.writeBackHint', { source: quelle })}
            checked={schreiben}
            onChange={setSchreiben}
          />
        )}
        {gefunden.map((b) => (
          <CheckboxRow
            key={b.url}
            label={art === 'icloud' && ['card', 'contacts'].includes(b.name.toLowerCase()) ? t('folk.sources.mode.icloudContacts') : b.name}
            checked={wahl.includes(b.url)}
            onChange={(an) => setWahl(an ? [...wahl, b.url] : wahl.filter((x) => x !== b.url))}
          />
        ))}
        <Fehler text={fehler} />
      </Fenster>
    )

  return (
    <Fenster
      titel={t('folk.sources.connect.title', { source: quelle })}
      zu={zu}
      breit
      testId="source-connect"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>{t('common.cancel')}</Button>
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
            {t('folk.sources.connect.go')}
          </Button>
        </>
      }
    >
      {art === 'icloud' ? (
        <>
          <Field label={t('folk.sources.connect.appleId')} value={konto} autoComplete="off" onChange={(e) => setKonto(e.target.value)} />
          <Field label={t('folk.sources.connect.appPassword')} mono type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} hints={[t('folk.sources.connect.appPasswordHint')]} />
        </>
      ) : (
        <>
          <Field label={t('folk.sources.connect.address')} value={url} onChange={(e) => setUrl(e.target.value)} hints={[t('folk.sources.connect.addressHint')]} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('folk.sources.connect.user')} value={konto} autoComplete="off" onChange={(e) => setKonto(e.target.value)} />
            <Field label={t('folk.sources.connect.password')} type="password" autoComplete="off" value={pw} onChange={(e) => setPw(e.target.value)} />
          </div>
        </>
      )}
      <Fehler text={fehler} />
    </Fenster>
  )
}
export const quelleDialog = (art: 'icloud' | 'google' | 'carddav', start?: GoogleStart) => oeffnen((zu) => <QuelleVerbinden art={art} start={start} zu={zu} />)

// ---- Back from Google ----

/** After "Mit Google anmelden": the window "Aus Google" again, with the books of the Google account just connected;
 * a refusal at Google as a short notice. */
export async function nachGoogle(r: Rueckkehr): Promise<void> {
  if (!r) return
  if ('problem' in r) return notiz(i18n.t(`folk.google.back.${r.problem}`))
  let konto: GoogleKonto | undefined
  try {
    konto = (await googleApi.stand()).logins.find((k) => k.id === r.login)
    if (!konto) return
    const { books } = await googleApi.buecher(konto.id)
    quelleDialog('google', { konto, buecher: books })
  } catch (err) {
    quelleDialog('google', { fehler: problemText(err) })
  }
}

/** Part of every page: the address `?google=` is read once and taken out of the address. */
export function GoogleRueckkehr() {
  useEffect(() => {
    const r = googleRueckkehr(window.location.search)
    if (!r) return
    window.history.replaceState(window.history.state, '', ohneGoogle(window.location))
    void nachGoogle(r)
  }, [])
  return null
}

// ---- Saving ----

/** A file from the server, saved by the browser (the address answers with Content-Disposition). */
export function sichern(book?: string) {
  window.location.assign(book ? `/api/export.vcf?book=${encodeURIComponent(book)}` : '/api/export.vcf')
}
