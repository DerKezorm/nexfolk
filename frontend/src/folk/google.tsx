/**
 * Google as a source: the operator's project in the Google Cloud (Server › Set up Google) and the first step of the
 * window "Aus Google" (`quellen.tsx`): the account's connected Google accounts, "Mit Google anmelden", "Trennen".
 * The client secret never comes back from the server; the page only learns that it is set.
 */
import { Cloud, FileUp } from 'lucide-react'
import i18n from 'i18next'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { api, ApiError } from '../api/client'
import { problemText } from '../lib/errors'
import { useAuth } from '../state/auth'
import { Button, Buttons, Card, Collapsible, CopyRow, Field, formatDay, Notice, Row, Rows } from '../vendor/nexui'
import { Fehler, Leise } from './fenster'
import { notiz } from './host'

export type GoogleKonto = { id: number; email: string; connected_at: string; read_along?: { id: string; name: string }[] }
export type GoogleStand = { ready: boolean; logins: GoogleKonto[] }
type Projekt = { client_id: string; secret_set: boolean; redirect_uri: string; ready: boolean; members: number; redirect_changed: boolean }
type Fernbuch = { url: string; name: string }
type Ergebnis = { book: string; name: string; created: number; updated: number; skipped: number; labels: string[] }

export const googleApi = {
  stand: () => api<GoogleStand>('/api/google'),
  start: (back: string) => api<{ url: string }>('/api/google/start', { method: 'POST', body: { back } }),
  trennen: (id: number, books: 'keep' | 'remove' | 'pause' = 'pause') => api<void>(`/api/google/logins/${id}`, { method: 'DELETE', query: { books } }),
  buecher: (id: number) => api<{ books: Fernbuch[] }>(`/api/google/logins/${id}/books`, { method: 'POST' }),
  umziehen: (id: number, books: string[]) => api<{ books: Ergebnis[] }>(`/api/google/logins/${id}/move`, { method: 'POST', body: { books } }),
  mitlesen: (id: number, books: string[], write: boolean) =>
    api<{ books: { book: string; name: string }[] }>(`/api/google/logins/${id}/read-along`, { method: 'POST', body: { books, write } }),
  projekt: () => api<Projekt>('/api/server/google'),
  projektSichern: (body: { client_id: string; client_secret: string; confirm: boolean }) => api<Projekt>('/api/server/google', { method: 'PUT', body }),
  projektEntfernen: (confirm: boolean) => api<Projekt>('/api/server/google', { method: 'DELETE', query: { confirm } }),
}

/** What the address says after Google: `?google=<id>` names the Google account to choose books from; `denied`,
 * `expired` and `failed` why nothing was connected. Anything else is none of Google's. */
export type Rueckkehr = { login: number } | { problem: 'denied' | 'expired' | 'failed' } | null
export function googleRueckkehr(search: string): Rueckkehr {
  const value = new URLSearchParams(search).get('google')
  if (!value) return null
  if (/^[1-9][0-9]{0,15}$/.test(value)) return { login: Number(value) }
  if (value === 'denied' || value === 'expired' || value === 'failed') return { problem: value }
  return null
}

/** The address without `google=`, the rest of it as it was. */
export function ohneGoogle(location: { pathname: string; search: string; hash: string }): string {
  const params = new URLSearchParams(location.search)
  params.delete('google')
  const rest = params.toString()
  return location.pathname + (rest ? `?${rest}` : '') + location.hash
}

/** "Mit Google anmelden": the browser goes to Google and comes back to this page. */
export async function zuGoogle(): Promise<void> {
  const { url } = await googleApi.start(window.location.pathname)
  window.location.assign(url)
}

/** A refusal that a new sign-in at Google fixes. */
export const neuAnmelden = (fehler: unknown) => fehler instanceof ApiError && ['google_not_connected', 'google_expired'].includes(fehler.code)

/** "Google neu verbinden", under a refusal that needs it. */
export function NeuVerbinden({ zeigen }: { zeigen: boolean }) {
  const { t } = useTranslation()
  const [laeuft, setLaeuft] = useState(false)
  if (!zeigen) return null
  return (
    <div>
      <Button kind="secondary" icon={Cloud} busy={laeuft} onClick={() => { setLaeuft(true); zuGoogle().catch((e) => { setLaeuft(false); notiz(problemText(e)) }) }}>
        {t('folk.google.connect.again')}
      </Button>
    </div>
  )
}

// ---- The first step of "Aus Google" ----

export function GoogleAnmelden({ waehlen, laeuft, vcard }: { waehlen: (konto: GoogleKonto) => void; laeuft: boolean; vcard: () => void }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const navigate = useNavigate()
  const [stand, setStand] = useState<GoogleStand | null>(null)
  const [fehler, setFehler] = useState('')
  const [trennen, setTrennen] = useState<GoogleKonto | null>(null)
  const [weg, setWeg] = useState(false)
  const laden = () => googleApi.stand().then(setStand).catch((e) => setFehler(problemText(e)))
  useEffect(() => {
    void laden()
  }, [])
  if (!stand) return <Fehler text={fehler} />
  if (!stand.ready)
    return (
      <>
        <Notice tone="warn">{t(me?.role === 'operator' ? 'folk.google.connect.notReadyOperator' : 'folk.google.connect.notReadyMember')}</Notice>
        <Leise>{t('folk.sources.google.meanwhile')}</Leise>
        <Buttons>
          {me?.role === 'operator' && <Button kind="secondary" icon={Cloud} onClick={() => navigate('/settings/google')} testId="google-set-up">{t('folk.google.connect.setUp')}</Button>}
          <Button kind="secondary" icon={FileUp} onClick={vcard}>{t('folk.sources.vcard.title')}</Button>
        </Buttons>
      </>
    )
  const trennenJa = async (konto: GoogleKonto, buecher: 'keep' | 'remove' | 'pause' = 'pause') => {
    setFehler('')
    try {
      await googleApi.trennen(konto.id, buecher)
      setTrennen(null)
      notiz(t('folk.google.connect.disconnected'))
      await laden()
    } catch (e) {
      setFehler(problemText(e))
    }
  }
  return (
    <>
      <p className="m-0">{t('folk.google.connect.intro')}</p>
      {stand.logins.length > 0 && (
        <Rows label={t('folk.google.connect.connected')} testId="google-logins">
          {stand.logins.map((konto) => (
            <Row
              key={konto.id}
              icon={Cloud}
              name={konto.email}
              sub={t('folk.google.connect.since', { when: formatDay(konto.connected_at, i18n.language) })}
              action={
                <Buttons>
                  <Button kind="secondary" icon="X" size="sm" onClick={() => setTrennen(konto)}>{t('folk.google.connect.disconnect')}</Button>
                  <Button kind="primary" icon="ArrowRight" size="sm" busy={laeuft} onClick={() => waehlen(konto)} testId="google-open">{t('folk.google.connect.open')}</Button>
                </Buttons>
              }
            />
          ))}
        </Rows>
      )}
      {trennen && (
        <Notice tone="warn" title={t('folk.google.connect.disconnectTitle', { email: trennen.email })}>
          <p className="m-0">{t('folk.google.connect.disconnectText')}</p>
          {trennen.read_along?.length ? (
            <>
              <p className="m-0 mt-2">{t('folk.google.disconnectBooks.ask', { count: trennen.read_along.length, names: trennen.read_along.map((b) => t('folk.google.disconnectBooks.quoted', { name: b.name })).join(', ') })}</p>
              <div className="mt-2">
                <Buttons>
                  <Button kind="secondary" icon="X" size="sm" onClick={() => setTrennen(null)}>{t('common.cancel')}</Button>
                  <Button kind="danger" icon="Trash2" size="sm" onClick={() => void trennenJa(trennen, 'remove')} testId="google-disconnect-remove">{t('folk.google.disconnectBooks.remove')}</Button>
                  <Button kind="primary" icon="Check" size="sm" onClick={() => void trennenJa(trennen, 'keep')} testId="google-disconnect-keep">{t('folk.google.disconnectBooks.keep')}</Button>
                </Buttons>
              </div>
              <p className="m-0 mt-2 text-xs">{t('folk.google.disconnectBooks.hint')}</p>
            </>
          ) : (
            <div className="mt-2">
              <Buttons>
                <Button kind="secondary" icon="X" size="sm" onClick={() => setTrennen(null)}>{t('common.cancel')}</Button>
                <Button kind="danger" icon="Unplug" size="sm" onClick={() => void trennenJa(trennen)} testId="google-disconnect">{t('folk.google.connect.disconnect')}</Button>
              </Buttons>
            </div>
          )}
        </Notice>
      )}
      <div>
        <Button
          kind={stand.logins.length ? 'secondary' : 'primary'}
          icon={Cloud}
          busy={weg}
          onClick={() => {
            setWeg(true)
            zuGoogle().catch((e) => {
              setWeg(false)
              setFehler(problemText(e))
            })
          }}
          testId="google-sign-in"
        >
          {t(stand.logins.length ? 'folk.google.connect.another' : 'folk.google.connect.signIn')}
        </Button>
      </div>
      <Fehler text={fehler} />
    </>
  )
}

// ---- Server › Set up Google ----

const SCHRITTE = ['guide1', 'guide2', 'guide3', 'guide4', 'guide5', 'guide6', 'guide7'] as const

export function GoogleArea() {
  const { t } = useTranslation()
  const [p, setP] = useState<Projekt | null>(null)
  const [id, setId] = useState('')
  const [geheim, setGeheim] = useState('')
  const [fehler, setFehler] = useState('')
  const [frage, setFrage] = useState<'sichern' | 'entfernen' | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  useEffect(() => {
    googleApi
      .projekt()
      .then((neu) => {
        setP(neu)
        setId(neu.client_id ?? '')
      })
      .catch((e) => setFehler(problemText(e)))
  }, [])
  const tun = async (was: 'sichern' | 'entfernen', ja: boolean) => {
    setLaeuft(true)
    setFehler('')
    try {
      const neu = was === 'sichern' ? await googleApi.projektSichern({ client_id: id.trim(), client_secret: geheim, confirm: ja }) : await googleApi.projektEntfernen(ja)
      setP(neu)
      setId(neu.client_id ?? '')
      setGeheim('')
      setFrage(null)
      notiz(t(was === 'sichern' ? 'folk.settings.google.saved' : 'folk.google.server.removed'))
    } catch (e) {
      setFrage(e instanceof ApiError && e.code === 'google_change_needs_confirm' ? was : null)
      setFehler(problemText(e))
    } finally {
      setLaeuft(false)
    }
  }
  return (
    <Card id="google" icon={Cloud} title={t('folk.settings.google.title')} subtitle={t('folk.settings.google.subtitle')}>
      {p && (
        <>
          <Field label={t('folk.settings.google.clientId')} mono value={id} autoComplete="off" onChange={(e) => setId(e.target.value)} data-testid="google-client-id" />
          <Field
            label={t('folk.settings.google.secret')}
            type="password"
            autoComplete="new-password"
            value={geheim}
            placeholder={p.secret_set ? t('folk.google.server.secretSet') : ''}
            onChange={(e) => setGeheim(e.target.value)}
            hints={[t('folk.google.server.secretHint')]}
            data-testid="google-secret"
          />
          <Leise>{t('folk.google.server.redirectHint')}</Leise>
          <CopyRow label={t('folk.settings.google.redirect')} value={p.redirect_uri ?? ''} testId="google-redirect" />
          {p.redirect_changed && <Notice tone="warn">{t('folk.google.server.redirectChanged')}</Notice>}
          {p.ready && (
            <Leise>
              {t('folk.google.server.ready')} {t('folk.google.server.members', { count: p.members })}
            </Leise>
          )}
          <Fehler text={fehler} />
          <Buttons>
            {frage ? (
              <>
                <Button kind="secondary" icon="X" onClick={() => { setFrage(null); setFehler('') }}>{t('common.cancel')}</Button>
                <Button kind="danger" icon="Check" busy={laeuft} onClick={() => void tun(frage, true)} testId="google-confirm">{t('folk.google.server.confirm')}</Button>
              </>
            ) : (
              <>
                {p.client_id && <Button kind="secondary" icon="Trash2" busy={laeuft} onClick={() => void tun('entfernen', false)} testId="google-remove">{t('folk.google.server.remove')}</Button>}
                <Button kind="primary" icon="Check" busy={laeuft} disabled={!id.trim()} onClick={() => void tun('sichern', false)} testId="google-save">{t('folk.settings.google.save')}</Button>
              </>
            )}
          </Buttons>
          <Collapsible title={t('folk.google.server.guideTitle')} defaultOpen={!p.ready}>
            <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-sm">
              {SCHRITTE.map((s) => <li key={s}>{t(`folk.google.server.${s}`)}</li>)}
            </ol>
          </Collapsible>
        </>
      )}
      {!p && <Fehler text={fehler} />}
    </Card>
  )
}
