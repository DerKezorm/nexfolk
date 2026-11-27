/**
 * "Auf iPhone und Co": the devices with the address books (CardDAV), a new device with its password and QR code, and
 * the setup page the phone opens from the QR code (`/setup/<code>`, without signing in).
 */
import { BookUser, Copy } from 'lucide-react'
import i18n from 'i18next'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'

import { ApiError, api } from '../api/client'
import { Logo } from '../components/Logo'
import { copyText } from '../lib/copy'
import { errorText, problemText } from '../lib/errors'
import { useTitle } from '../lib/title'
import { Button, Buttons, Card, CheckboxRow, CopyRow, Dialog as KitDialog, Field, Notice, Row, Rows, SelectField, formatMoment, useNexuiTexts } from '../vendor/nexui'
import type { Geraet } from './data'
import { notiz, oeffnen } from './host'
import { beimVergessen, buch, changed, meineBuecher, quellName, S, useFolk, vorname } from './store'

type ApiDevice = { id: number; name: string; client: string; books: string[] | null; created_at: string; last_used_at: string | null }
type Overview = { devices: ApiDevice[]; https: boolean; address: string; user: string; minutes: number }
type Made = { device: ApiDevice; password: string; address: string; user: string; code: string; link: string; qr: string; minutes: number }
type SetupBook = { id: string; name: string; color: string; right: 'own' | 'read' | 'write' }
type Credentials = { address: string; user: string; password: string; device: string; books: SetupBook[] }

const geraeteApi = {
  list: () => api<Overview>('/api/devices'),
  create: (name: string, books: string[] | null, kind: string) => api<Made>('/api/devices', { method: 'POST', body: { name, books, kind } }),
  update: (id: number, body: { name?: string; books?: string[]; all_books?: boolean }) => api<ApiDevice>(`/api/devices/${id}`, { method: 'PATCH', body }),
  remove: (id: number) => api<void>(`/api/devices/${id}`, { method: 'DELETE' }),
  setup: (code: string) => api<{ device: string; account: string; books: SetupBook[]; expires_at: string }>(`/api/device-setup/${encodeURIComponent(code)}`),
  credentials: (code: string) => api<Credentials>(`/api/device-setup/${encodeURIComponent(code)}/credentials`, { method: 'POST' }),
}

const ARTEN: Geraet['art'][] = ['iphone', 'ipad', 'mac', 'android', 'thunderbird', 'outlook', 'andere']
/** The name of a kind of device, in the language set now. */
const artName = (art: Geraet['art']) => i18n.t(`folk.devices.kind.${art}`)
const PROGRAMM: Record<Geraet['art'], string> = { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', android: 'DAVx5', thunderbird: 'Thunderbird', outlook: 'Outlook', andere: '' }
const artVon = (client: string): Geraet['art'] =>
  (({ iPhone: 'iphone', iPad: 'ipad', Mac: 'mac', DAVx5: 'android', Thunderbird: 'thunderbird', Outlook: 'outlook' }) as Record<string, Geraet['art']>)[client] ?? 'andere'

let ueberblick: Overview | null = null
beimVergessen(() => (ueberblick = null))

// The one form of a moment (ui 1.1.2, E65), in the language set now.
function wann(iso: string | null): string {
  return iso ? formatMoment(iso, i18n.language) : i18n.t('folk.devices.never')
}

/** When a device last synced, read from the server's answer when drawn, so that it follows the language. */
function zuletzt(g: Geraet): string {
  const d = ueberblick?.devices.find((x) => String(x.id) === g.id)
  return d ? wann(d.last_used_at) : g.zuletzt
}

/** The devices anew from the server, into the shapes of the pages. */
export async function geraeteLaden() {
  try {
    ueberblick = await geraeteApi.list()
    const alle = meineBuecher().map((b) => b.id)
    S.geraete = ueberblick.devices.map((d) => ({ id: String(d.id), name: d.name, art: artVon(d.client), buecher: d.books ?? alle, zuletzt: wann(d.last_used_at), besitzer: S.ich, alle: d.books === null, programm: d.client }))
  } catch (fehler) {
    notiz(problemText(fehler))
  }
  changed()
}

function Kopieren({ label, wert }: { label: string; wert: string }) {
  const { t } = useTranslation()
  const [kopiert, setKopiert] = useState(false)
  return (
    <div className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2 text-sm">
      <span className="text-mist-500">{label}</span>
      <span className="min-w-0 font-mono break-all text-mist-100">{wert}</span>
      <button type="button" className="nn-btn nn-btn-ghost h-8 px-2.5 text-xs" onClick={() => void copyText(wert).then(setKopiert)} aria-label={t('folk.devices.copyLabel', { label })}>
        <Copy className="h-3.5 w-3.5" aria-hidden />
        {kopiert ? t('folk.devices.copied') : t('folk.devices.copy')}
      </button>
    </div>
  )
}

// ---- The area in the settings ----

/** The hints of the card "Good to know", each a bold start and its sentence. */
const HINWEISE = ['apple', 'readOnly', 'android', 'outlook', 'new'] as const

/** The books of a device, in words: all (later ones too) or their names. */
function buecherVon(g: Geraet): string {
  if (g.alle) return i18n.t('folk.devices.allBooks')
  return g.buecher.map((id) => buch(id)?.name).filter(Boolean).join(', ')
}

export function DevicesArea() {
  useFolk()
  const { t } = useTranslation()
  useEffect(() => {
    void geraeteLaden()
  }, [])
  const bz = meineBuecher()
  const gs = S.geraete.filter((g) => g.besitzer === S.ich)
  return (
    <>
      <Card id="carddav-devices" icon="Smartphone" title={t('folk.devices.title')} subtitle={t('folk.devices.subtitle')}>
        {ueberblick && !ueberblick.https && (
          <Notice tone="warn" title={t('folk.devices.httpsTitle')} testId="devices-https">
            {t('folk.devices.httpsText')}
          </Notice>
        )}
        {gs.length > 0 ? (
          <Rows label={t('folk.devices.title')} testId="devices-rows">
            {gs.map((g) => (
              <Row
                key={g.id}
                icon="Smartphone"
                name={g.name}
                sub={`${g.programm || artName(g.art)} · ${t('folk.devices.lastSync', { when: zuletzt(g) })}`}
                note={buecherVon(g)}
                testId="device-row"
                action={
                  <Buttons>
                    <Button kind="secondary" icon={BookUser} size="sm" onClick={() => geraetDialog(g)} testId="device-books">
                      {t('folk.devices.books')}
                    </Button>
                    <Button
                      kind="danger"
                      icon="Trash2"
                      size="sm"
                      testId="device-remove"
                      onClick={async () => {
                        try {
                          await geraeteApi.remove(Number(g.id))
                          notiz(t('folk.devices.removed', { name: g.name }))
                        } catch (fehler) {
                          notiz(problemText(fehler))
                        }
                        await geraeteLaden()
                      }}
                    >
                      {t('folk.devices.remove')}
                    </Button>
                  </Buttons>
                }
              />
            ))}
          </Rows>
        ) : (
          <p className="m-0 text-sm text-[var(--nexui-text-muted)]">{t('folk.devices.none')}</p>
        )}
        <div>
          <Button kind="primary" icon="Plus" disabled={!bz.length} onClick={() => geraetDialog()} testId="device-add">
            {t('folk.devices.add')}
          </Button>
        </div>
        {!bz.length && <p className="m-0 text-xs text-[var(--nexui-text-muted)]">{t('folk.devices.bookFirst')}</p>}
      </Card>
      {ueberblick && (
        <Card id="carddav-manual" icon={BookUser} title={t('folk.devices.manual.title')} subtitle={t('folk.devices.manual.subtitle')}>
          <CopyRow label={t('folk.devices.address')} value={ueberblick.address} testId="devices-address" />
          <CopyRow label={t('folk.devices.user')} value={ueberblick.user} testId="devices-user" />
        </Card>
      )}
      <Card id="carddav-hints" icon="Info" title={t('folk.devices.hints.title')}>
        <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm text-[var(--nexui-text-muted)]">
          {HINWEISE.map((h) => (
            <li key={h}><strong className="text-[var(--nexui-text)]">{t(`folk.devices.hints.${h}Lead`)}</strong> {t(`folk.devices.hints.${h}`)}</li>
          ))}
        </ul>
      </Card>
    </>
  )
}

// ---- Add a device, or change its books ----

function GeraetForm({ g, zu }: { g?: Geraet; zu: () => void }) {
  useFolk()
  const { t } = useTranslation()
  const kit = useNexuiTexts()
  const [name, setName] = useState(g?.name ?? '')
  const [art, setArt] = useState<Geraet['art']>(g?.art ?? 'iphone')
  const [alle, setAlle] = useState(g ? Boolean(g.alle) : true)
  const [welche, setWelche] = useState<string[]>(g?.buecher ?? meineBuecher().filter((b) => !b.mitlesen).map((b) => b.id))
  const [fertig, setFertig] = useState<Made | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  if (fertig) {
    const apple = ['iphone', 'ipad', 'mac'].includes(art)
    return (
      <KitDialog title={t('folk.devices.setupTitle', { name: fertig.device.name })} onClose={zu} closeLabel={kit.close} wide dismissable={false} testId="device-made">
        <div className="flex flex-col gap-3 text-sm">
          {apple ? (
            <div className="flex flex-wrap items-start gap-4">
              <img src={fertig.qr} alt={t('folk.devices.qrAlt')} className="h-40 w-40 shrink-0 rounded-[9px] bg-white p-1" />
              <ol className="m-0 min-w-0 flex-1 list-decimal space-y-1.5 pl-4">
                <li>{t('folk.devices.apple.scan')}</li>
                <li>{t('folk.devices.apple.install')}</li>
                <li>{t('folk.devices.apple.default')}</li>
              </ol>
            </div>
          ) : (
            <>
              <CopyRow label={t('folk.devices.address')} value={fertig.address} />
              <CopyRow label={t('folk.devices.user')} value={fertig.user} />
              <CopyRow label={t('folk.devices.devicePassword')} value={fertig.password} testId="device-password" />
              <ol className="m-0 list-decimal space-y-1.5 pl-4">
                {art === 'android' && <><li>{t('folk.devices.android.install')}</li><li>{t('folk.devices.android.login')}</li><li>{t('folk.devices.android.books')}</li></>}
                {art === 'outlook' && <><li>{t('folk.devices.outlook.install')}</li><li>{t('folk.devices.outlook.profile')}</li></>}
                {['thunderbird', 'andere'].includes(art) && <><li>{t('folk.devices.other.add')}</li><li>{t('folk.devices.other.enter')}</li></>}
              </ol>
            </>
          )}
          <p className="m-0 text-xs text-[var(--nexui-text-muted)]">{t('folk.devices.onlyNow', { count: fertig.minutes })}</p>
          <Buttons end>
            <Button kind="primary" icon="Check" onClick={zu} testId="device-done">{t('folk.devices.done')}</Button>
          </Buttons>
        </div>
      </KitDialog>
    )
  }
  const sichern = async () => {
    setLaeuft(true)
    try {
      if (g) {
        await geraeteApi.update(Number(g.id), alle ? { all_books: true } : { books: welche })
        zu()
        notiz(t('folk.devices.changed'))
      } else {
        setFertig(await geraeteApi.create(name.trim() || artName(art), alle ? null : welche, PROGRAMM[art]))
      }
      await geraeteLaden()
    } catch (fehler) {
      notiz(problemText(fehler))
    } finally {
      setLaeuft(false)
    }
  }
  return (
    <KitDialog title={g ? g.name : t('folk.devices.add')} onClose={zu} closeLabel={kit.close} wide testId="device-form">
      <div className="flex flex-col gap-3 text-sm">
        {!g && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('folk.devices.name')} value={name} placeholder={t('folk.devices.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
            <SelectField label={t('folk.devices.kindLabel')} value={art} onChange={(e) => setArt(e.target.value as Geraet['art'])} options={ARTEN.map((value) => ({ value, label: artName(value) }))} />
          </div>
        )}
        <CheckboxRow label={t('folk.devices.allBooksCheck')} checked={alle} onChange={setAlle} testId="device-all-books" />
        {!alle && (
          <>
            <p className="m-0 pt-1 font-medium">{t('folk.devices.theseBooks')}</p>
            {meineBuecher().map((b) => (
              <CheckboxRow
                key={b.id}
                label={b.name}
                hint={b.mitlesen ? t('folk.devices.directFrom', { source: quellName(b) }) : b.besitzer !== S.ich ? t('folk.devices.from', { name: vorname(b.besitzer) }) : undefined}
                checked={!b.mitlesen && welche.includes(b.id)}
                disabled={Boolean(b.mitlesen)}
                onChange={(an) => setWelche(an ? [...welche, b.id] : welche.filter((x) => x !== b.id))}
              />
            ))}
          </>
        )}
        <Buttons end>
          <Button kind="secondary" icon="X" onClick={zu}>{t('folk.devices.cancel')}</Button>
          <Button kind="primary" icon={g ? 'Check' : 'ArrowRight'} busy={laeuft} disabled={!alle && !welche.length} onClick={() => void sichern()} testId="device-submit">
            {g ? t('folk.devices.save') : t('folk.devices.next')}
          </Button>
        </Buttons>
      </div>
    </KitDialog>
  )
}
export const geraetDialog = (g?: Geraet) => oeffnen((zu) => <GeraetForm g={g} zu={zu} />)

// ---- The page the phone opens from the QR code ----

function geraetArt(agent: string = navigator.userAgent, touch: number = navigator.maxTouchPoints ?? 0): 'apple' | 'android' | 'andere' {
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && touch > 1)) return 'apple'
  if (/Android/.test(agent)) return 'android'
  return 'andere'
}

export function SetupLinkPage() {
  const { code = '' } = useParams()
  const { t } = useTranslation()
  useTitle(t('folk.devices.page.title'))
  const [seite, setSeite] = useState<{ device: string; books: SetupBook[] } | null>(null)
  const [abgelehnt, setAbgelehnt] = useState<string | null>(null)
  const [daten, setDaten] = useState<Credentials | null>(null)
  const art = geraetArt()
  useEffect(() => {
    geraeteApi
      .setup(code)
      .then((a) => setSeite({ device: a.device, books: a.books }))
      .catch((e) => setAbgelehnt(e instanceof ApiError ? e.code : 'network'))
  }, [code])
  return (
    <main className="min-h-dvh bg-ink-950 px-4 py-8">
      <div className="mx-auto mb-6 max-w-md"><Logo size={28} withWordmark /></div>
      {abgelehnt && <div role="alert" className="mx-auto max-w-md rounded-[12px] border border-ink-700 bg-ink-850 p-5 text-sm text-mist-200">{errorText(abgelehnt)} {t('folk.devices.page.refused')}</div>}
      {seite && (
        <div className="mx-auto max-w-md space-y-5">
          <h1 className="text-2xl font-bold text-mist-100">{t('folk.devices.setupTitle', { name: seite.device })}</h1>
          {art === 'apple' && !daten ? (
            <>
              <p className="text-sm text-mist-400">{t('folk.devices.page.profileText')}</p>
              <a className="nn-btn nn-btn-accent flex h-12 w-full items-center justify-center text-base" href={`/api/device-setup/${encodeURIComponent(code)}/profile`}>{t('folk.devices.page.loadProfile')}</a>
              <div className="space-y-2 rounded-[12px] border border-ink-700 bg-ink-850 p-4">
                <h2 className="text-xs font-semibold tracking-wider text-mist-500 uppercase">{t('folk.devices.page.after')}</h2>
                <ol className="list-decimal space-y-1 pl-5 text-sm text-mist-200">
                  <li>{t('folk.devices.page.allow')}</li>
                  <li>{t('folk.devices.page.default')}</li>
                  <li>{t('folk.devices.page.lists')}</li>
                </ol>
              </div>
              <button type="button" className="nn-btn-quiet text-sm" onClick={() => geraeteApi.credentials(code).then(setDaten).catch((e) => setAbgelehnt(e instanceof ApiError ? e.code : 'network'))}>{t('folk.devices.page.byHand')}</button>
            </>
          ) : daten ? (
            <div className="space-y-2 rounded-[12px] border border-ink-700 p-3">
              <Kopieren label={t('folk.devices.address')} wert={daten.address} />
              <Kopieren label={t('folk.devices.user')} wert={daten.user} />
              <Kopieren label={t('folk.devices.password')} wert={daten.password} />
              <p className="text-xs text-warn-500">{t('folk.devices.page.passwordOnce')}</p>
            </div>
          ) : (
            <>
              <p className="text-sm text-mist-400">{art === 'android' ? t('folk.devices.page.android') : t('folk.devices.page.other')}</p>
              <button type="button" className="nn-btn nn-btn-accent h-12 w-full text-base" onClick={() => geraeteApi.credentials(code).then(setDaten).catch((e) => setAbgelehnt(e instanceof ApiError ? e.code : 'network'))}>{t('folk.devices.page.show')}</button>
            </>
          )}
          <div className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wider text-mist-500 uppercase">{t('folk.devices.page.books')}</h2>
            <ul className="space-y-1.5">
              {seite.books.map((b) => (
                <li key={b.id} className="flex items-center gap-2.5 text-sm">
                  <span className="h-3 w-3 rounded-[4px]" style={{ background: b.color }} />
                  <span className="min-w-0 flex-1 truncate text-mist-100">{b.name}</span>
                  <span className="text-xs text-mist-500">{b.right === 'read' ? t('folk.devices.page.read') : t('folk.devices.page.write')}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </main>
  )
}
