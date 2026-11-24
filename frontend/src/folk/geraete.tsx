/**
 * "Auf iPhone und Co": the devices with the address books (CardDAV), a new device with its password and QR code, and
 * the setup page the phone opens from the QR code (`/setup/<code>`, without signing in).
 */
import { BookUser, Copy, Smartphone } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'

import { ApiError, api } from '../api/client'
import { Check } from '../components/Check'
import { Dialog } from '../components/Dialog'
import { Logo } from '../components/Logo'
import { copyText } from '../lib/copy'
import { errorText, problemText } from '../lib/errors'
import { useTitle } from '../lib/title'
import { Card } from '../pages/settings/ui'
import type { Geraet } from './data'
import { notiz, oeffnen } from './host'
import { buch, changed, meineBuecher, quellName, S, useFolk, vorname } from './store'
import { BuchMark } from './ui'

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

export const GERAET_ART: Record<Geraet['art'], string> = { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', android: 'Android mit DAVx5', thunderbird: 'Thunderbird', outlook: 'Outlook mit CalDav Synchronizer', andere: 'Anderes Programm' }
const PROGRAMM: Record<Geraet['art'], string> = { iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', android: 'DAVx5', thunderbird: 'Thunderbird', outlook: 'Outlook', andere: '' }
const artVon = (client: string): Geraet['art'] =>
  (({ iPhone: 'iphone', iPad: 'ipad', Mac: 'mac', DAVx5: 'android', Thunderbird: 'thunderbird', Outlook: 'outlook' }) as Record<string, Geraet['art']>)[client] ?? 'andere'

const ZEILE = 'flex flex-wrap items-center gap-3 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3 text-sm'

let ueberblick: Overview | null = null

function wann(iso: string | null): string {
  if (!iso) return 'noch nie'
  const d = new Date(iso)
  const heute = new Date()
  const zeit = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === heute.toDateString() ? `heute ${zeit}` : `${d.toLocaleDateString('de-DE')} ${zeit}`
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
  const [kopiert, setKopiert] = useState(false)
  return (
    <div className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-2 text-sm">
      <span className="text-mist-500">{label}</span>
      <span className="min-w-0 font-mono break-all text-mist-100">{wert}</span>
      <button type="button" className="nn-btn nn-btn-ghost h-8 px-2.5 text-xs" onClick={() => void copyText(wert).then(setKopiert)} aria-label={`Kopieren: ${label}`}>
        <Copy className="h-3.5 w-3.5" aria-hidden />
        {kopiert ? 'Kopiert' : 'Kopieren'}
      </button>
    </div>
  )
}

// ---- The area in the settings ----

export function DevicesArea() {
  useFolk()
  useEffect(() => {
    void geraeteLaden()
  }, [])
  const bz = meineBuecher()
  const gs = S.geraete
  return (
    <div className="space-y-6">
      {ueberblick && !ueberblick.https && (
        <div className="rounded-[12px] border border-warn-500/40 bg-[rgb(251_146_60/0.10)] px-4 py-3 text-sm text-mist-200">
          <strong>Nur über HTTPS:</strong> Handys bekommen die Adressbücher nur, wenn nexfolk unter einer https-Adresse erreichbar ist. Richte HTTPS ein (Einstellungen, Anmeldung: öffentliche Adresse).
        </div>
      )}
      <Card icon={Smartphone} title="Geräte" text="Jedes Gerät bekommt ein eigenes Passwort und nur die Adressbücher, die du hier wählst. Aufs Gerät kommen nur die Felder, die jedes Gerät versteht.">
        <div className="space-y-2">
          {gs.map((g) => (
            <div key={g.id} className={ZEILE}>
              <Smartphone className="h-4 w-4 shrink-0 text-accent-400" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-mist-100">{g.name}</span>
                <span className="block text-xs text-mist-500">{g.programm || GERAET_ART[g.art]} · zuletzt abgeglichen {g.zuletzt}</span>
                <span className="mt-1.5 flex flex-wrap gap-1">
                  {g.alle ? <span className="rounded-md bg-ink-800 px-1.5 py-0.5 text-[11.5px] text-mist-300">alle Adressbücher, auch neue</span> : g.buecher.map((id) => (buch(id) ? <span key={id} className="inline-flex items-center gap-1 rounded-md bg-ink-800 px-1.5 py-0.5 text-[11.5px] text-mist-300"><BuchMark b={buch(id)!} size={11} />{buch(id)!.name}</span> : null))}
                </span>
              </span>
              <span className="flex gap-2">
                <button type="button" className="nn-btn nn-btn-ghost h-9 px-3" onClick={() => geraetDialog(g)}>Adressbücher</button>
                <button
                  type="button"
                  className="nn-btn nn-btn-ghost h-9 px-3 text-bad-500"
                  onClick={async () => {
                    try {
                      await geraeteApi.remove(Number(g.id))
                      notiz(`„${g.name}“ entfernt. Sein Passwort gilt nicht mehr.`)
                    } catch (fehler) {
                      notiz(problemText(fehler))
                    }
                    await geraeteLaden()
                  }}
                >
                  Entfernen
                </button>
              </span>
            </div>
          ))}
          {gs.length === 0 && <p className="text-sm text-mist-500">Noch kein Gerät.</p>}
        </div>
        <button type="button" className="nn-btn nn-btn-accent" disabled={!bz.length} onClick={() => geraetDialog()}>Gerät hinzufügen</button>
        {!bz.length && <p className="text-xs text-mist-500">Leg zuerst ein Adressbuch an.</p>}
      </Card>
      {ueberblick && (
        <Card icon={BookUser} title="Von Hand einrichten" text="Für Programme ohne QR-Code. Das Passwort ist das Gerätepasswort, das nexfolk beim Hinzufügen eines Geräts einmal zeigt.">
          <div className="space-y-2 rounded-[12px] border border-ink-700 p-3">
            <Kopieren label="Adresse" wert={ueberblick.address} />
            <Kopieren label="Benutzername" wert={ueberblick.user} />
          </div>
        </Card>
      )}
      <Card icon={Smartphone} title="Gut zu wissen">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-mist-300">
          <li><strong className="text-mist-100">iPhone und iPad:</strong> Das Profil legt je Adressbuch ein Kontaktkonto an. Unter Einstellungen › Apps › Kontakte › Standardaccount wählst du, wohin neue Kontakte vom Handy gehen.</li>
          <li><strong className="text-mist-100">Nur lesen:</strong> Ändert jemand am iPhone einen Kontakt aus einem Adressbuch, das er nur lesen darf, legt iOS die Änderung als eigene Karte in iCloud ab. In nexfolk ändert sich nichts.</li>
          <li><strong className="text-mist-100">Android</strong> braucht die App DAVx5. Jedes Adressbuch wird dort ein eigenes Konto; beim Anlegen wählst du es aus.</li>
          <li><strong className="text-mist-100">Outlook unter Windows</strong> braucht das kostenlose Zusatzprogramm „CalDav Synchronizer“. Thunderbird kann es von sich aus.</li>
          <li><strong className="text-mist-100">Neue Kontakte vom Handy</strong> stehen unter „Neu vom Handy“, bis du sie einsortierst.</li>
        </ul>
      </Card>
    </div>
  )
}

// ---- Add a device, or change its books ----

function Knoepfe({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center justify-end gap-2">{children}</div>
}

function GeraetForm({ g, zu }: { g?: Geraet; zu: () => void }) {
  useFolk()
  const [name, setName] = useState(g?.name ?? '')
  const [art, setArt] = useState<Geraet['art']>(g?.art ?? 'iphone')
  const [alle, setAlle] = useState(g ? Boolean(g.alle) : true)
  const [welche, setWelche] = useState<string[]>(g?.buecher ?? meineBuecher().filter((b) => !b.mitlesen).map((b) => b.id))
  const [fertig, setFertig] = useState<Made | null>(null)
  const [laeuft, setLaeuft] = useState(false)
  if (fertig) {
    const apple = ['iphone', 'ipad', 'mac'].includes(art)
    return (
      <Dialog title={`${fertig.device.name} einrichten`} onClose={zu} medium>
        <div className="space-y-3 text-sm">
          {apple ? (
            <div className="flex flex-wrap items-start gap-4">
              <img src={fertig.qr} alt="QR-Code zum Einrichten" className="h-40 w-40 shrink-0 rounded-[9px] bg-white p-1" />
              <ol className="min-w-0 flex-1 list-decimal space-y-1.5 pl-4 text-mist-200">
                <li>QR-Code mit der Kamera des Geräts scannen.</li>
                <li>„Profil laden“, dann in den Einstellungen installieren. Es legt je Adressbuch ein Kontaktkonto an.</li>
                <li>Einstellungen › Apps › Kontakte › Standardaccount: wohin neue Kontakte vom Handy gehen.</li>
              </ol>
            </div>
          ) : (
            <>
              <div className="space-y-2 rounded-[12px] border border-ink-700 bg-ink-900 p-3">
                <Kopieren label="Adresse" wert={fertig.address} />
                <Kopieren label="Benutzername" wert={fertig.user} />
                <Kopieren label="Gerätepasswort" wert={fertig.password} />
              </div>
              <ol className="list-decimal space-y-1.5 pl-4 text-mist-200">
                {art === 'android' && <><li>DAVx5 installieren (F-Droid oder Play Store).</li><li>„Mit URL und Benutzername anmelden“, die drei Angaben eintragen.</li><li>Unter CardDAV die Adressbücher anhaken.</li></>}
                {art === 'outlook' && <><li>Das kostenlose Zusatzprogramm „CalDav Synchronizer“ installieren.</li><li>Neues Profil „CardDAV“, die drei Angaben eintragen, je Adressbuch ein Outlook-Kontaktordner.</li></>}
                {['thunderbird', 'andere'].includes(art) && <><li>Im Programm ein CardDAV-Adressbuch hinzufügen.</li><li>Adresse, Benutzername und Gerätepasswort eintragen. Das Programm findet die Adressbücher selbst.</li></>}
              </ol>
            </>
          )}
          <p className="text-xs text-mist-500">Das Gerätepasswort siehst du nur jetzt. Es gilt nur für die Kontakte, nicht für die Anmeldung in nexfolk. Der QR-Code gilt {fertig.minutes} Minuten.</p>
        </div>
        <Knoepfe><button type="button" className="nn-btn nn-btn-accent" onClick={zu}>Fertig</button></Knoepfe>
      </Dialog>
    )
  }
  const sichern = async () => {
    setLaeuft(true)
    try {
      if (g) {
        await geraeteApi.update(Number(g.id), alle ? { all_books: true } : { books: welche })
        zu()
        notiz('Das Gerät holt die Änderung beim nächsten Abgleich.')
      } else {
        setFertig(await geraeteApi.create(name.trim() || GERAET_ART[art], alle ? null : welche, PROGRAMM[art]))
      }
      await geraeteLaden()
    } catch (fehler) {
      notiz(problemText(fehler))
    } finally {
      setLaeuft(false)
    }
  }
  return (
    <Dialog title={g ? g.name : 'Gerät hinzufügen'} onClose={zu} medium>
      <div className="space-y-4 text-sm">
        {!g && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm"><span className="font-medium text-mist-100">Name</span><input className="nn-field mt-1" value={name} placeholder="iPhone von Anna" onChange={(e) => setName(e.target.value)} autoFocus /></label>
            <label className="block text-sm"><span className="font-medium text-mist-100">Art</span><select className="nn-field mt-1" value={art} onChange={(e) => setArt(e.target.value as Geraet['art'])}>{Object.entries(GERAET_ART).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          </div>
        )}
        <div className="space-y-1.5">
          <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5">
            <span className="text-mist-100">Alle Adressbücher, auch die, die später dazukommen</span>
            <Check checked={alle} onChange={setAlle} aria-label="Alle Adressbücher" />
          </label>
          {!alle && (
            <>
              <p className="pt-2 font-medium text-mist-100">Diese Adressbücher kommen aufs Gerät</p>
              {meineBuecher().map((b) => (
                <label key={b.id} className={'flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-2.5 ' + (b.mitlesen ? 'opacity-60' : '')}>
                  <span className="flex items-center gap-2 text-mist-100"><BuchMark b={b} />{b.name}{b.mitlesen && <span className="text-xs text-mist-500">kommt direkt von {quellName(b)}</span>}{b.besitzer !== S.ich && <span className="text-xs text-mist-500">von {vorname(b.besitzer)}</span>}</span>
                  <Check checked={!b.mitlesen && welche.includes(b.id)} disabled={Boolean(b.mitlesen)} onChange={(an) => setWelche(an ? [...welche, b.id] : welche.filter((x) => x !== b.id))} aria-label={b.name} />
                </label>
              ))}
            </>
          )}
        </div>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className="nn-btn nn-btn-accent" disabled={laeuft || (!alle && !welche.length)} onClick={() => void sichern()}>{g ? 'Sichern' : 'Weiter'}</button>
      </Knoepfe>
    </Dialog>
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
  useTitle('nexfolk einrichten')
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
      {abgelehnt && <div role="alert" className="mx-auto max-w-md rounded-[12px] border border-ink-700 bg-ink-850 p-5 text-sm text-mist-200">{errorText(abgelehnt)} Leg in nexfolk unter „Auf iPhone und Co“ ein neues Gerät an.</div>}
      {seite && (
        <div className="mx-auto max-w-md space-y-5">
          <h1 className="text-2xl font-bold text-mist-100">{seite.device} einrichten</h1>
          {art === 'apple' && !daten ? (
            <>
              <p className="text-sm text-mist-400">Das Profil legt je Adressbuch ein Kontaktkonto an. iOS nennt es „nicht überprüft“, das ist bei solchen Profilen üblich.</p>
              <a className="nn-btn nn-btn-accent flex h-12 w-full items-center justify-center text-base" href={`/api/device-setup/${encodeURIComponent(code)}/profile`}>Profil laden</a>
              <div className="space-y-2 rounded-[12px] border border-ink-700 bg-ink-850 p-4">
                <h2 className="text-xs font-semibold tracking-wider text-mist-500 uppercase">Danach</h2>
                <ol className="list-decimal space-y-1 pl-5 text-sm text-mist-200">
                  <li>„Zulassen“, dann Einstellungen › „Profil geladen“ › Installieren.</li>
                  <li>Einstellungen › Apps › Kontakte › Standardaccount: wohin neue Kontakte gehen.</li>
                  <li>In der Kontakte-App unter „Listen“ stehen die Adressbücher einzeln.</li>
                </ol>
              </div>
              <button type="button" className="nn-btn-quiet text-sm" onClick={() => geraeteApi.credentials(code).then(setDaten).catch((e) => setAbgelehnt(e instanceof ApiError ? e.code : 'network'))}>Lieber von Hand eintragen</button>
            </>
          ) : daten ? (
            <div className="space-y-2 rounded-[12px] border border-ink-700 p-3">
              <Kopieren label="Adresse" wert={daten.address} />
              <Kopieren label="Benutzername" wert={daten.user} />
              <Kopieren label="Passwort" wert={daten.password} />
              <p className="text-xs text-warn-500">Das Passwort zeigt nexfolk nur jetzt.</p>
            </div>
          ) : (
            <>
              <p className="text-sm text-mist-400">{art === 'android' ? 'In DAVx5: „Mit URL und Benutzername anmelden“ und diese drei Angaben eintragen.' : 'Im Programm ein CardDAV-Adressbuch hinzufügen und diese drei Angaben eintragen.'}</p>
              <button type="button" className="nn-btn nn-btn-accent h-12 w-full text-base" onClick={() => geraeteApi.credentials(code).then(setDaten).catch((e) => setAbgelehnt(e instanceof ApiError ? e.code : 'network'))}>Angaben zeigen</button>
            </>
          )}
          <div className="space-y-2">
            <h2 className="text-xs font-semibold tracking-wider text-mist-500 uppercase">Diese Adressbücher kommen mit</h2>
            <ul className="space-y-1.5">
              {seite.books.map((b) => (
                <li key={b.id} className="flex items-center gap-2.5 text-sm">
                  <span className="h-3 w-3 rounded-[4px]" style={{ background: b.color }} />
                  <span className="min-w-0 flex-1 truncate text-mist-100">{b.name}</span>
                  <span className="text-xs text-mist-500">{b.right === 'read' ? 'nur lesen' : 'ändern'}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </main>
  )
}
