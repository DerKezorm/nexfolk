/**
 * "Auf iPhone und Co": the devices with the address books (CardDAV), a new device with its password and QR code, and
 * the setup page the phone opens from the QR code (`/setup/<code>`, without signing in).
 */
import { BookUser, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

import { ApiError, api } from '../api/client'
import { Logo } from '../components/Logo'
import { copyText } from '../lib/copy'
import { errorText, problemText } from '../lib/errors'
import { useTitle } from '../lib/title'
import { Button, Buttons, Card, CheckboxRow, CopyRow, Dialog as KitDialog, Field, Notice, Row, Rows, SelectField, useNexuiTexts } from '../vendor/nexui'
import type { Geraet } from './data'
import { notiz, oeffnen } from './host'
import { buch, changed, meineBuecher, quellName, S, useFolk, vorname } from './store'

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

/** The books of a device, in words: all (later ones too) or their names. */
function buecherVon(g: Geraet): string {
  if (g.alle) return 'alle Adressbücher, auch neue'
  return g.buecher.map((id) => buch(id)?.name).filter(Boolean).join(', ')
}

export function DevicesArea() {
  useFolk()
  useEffect(() => {
    void geraeteLaden()
  }, [])
  const bz = meineBuecher()
  const gs = S.geraete
  return (
    <>
      <Card id="carddav-devices" icon="Smartphone" title="Geräte" subtitle="Jedes Gerät bekommt ein eigenes Passwort und nur die Adressbücher, die du hier wählst. Aufs Gerät kommen nur die Felder, die jedes Gerät versteht.">
        {ueberblick && !ueberblick.https && (
          <Notice tone="warn" title="Nur über HTTPS" testId="devices-https">
            Handys bekommen die Adressbücher nur, wenn nexfolk unter einer https-Adresse erreichbar ist. Richte HTTPS ein: Server › Anmeldung › Öffentliche Adresse.
          </Notice>
        )}
        {gs.length > 0 ? (
          <Rows label="Geräte" testId="devices-rows">
            {gs.map((g) => (
              <Row
                key={g.id}
                icon="Smartphone"
                name={g.name}
                sub={`${g.programm || GERAET_ART[g.art]} · zuletzt abgeglichen ${g.zuletzt}`}
                note={buecherVon(g)}
                testId="device-row"
                action={
                  <Buttons>
                    <Button kind="secondary" icon={BookUser} size="sm" onClick={() => geraetDialog(g)} testId="device-books">
                      Adressbücher
                    </Button>
                    <Button
                      kind="danger"
                      icon="Trash2"
                      size="sm"
                      testId="device-remove"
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
                    </Button>
                  </Buttons>
                }
              />
            ))}
          </Rows>
        ) : (
          <p className="m-0 text-sm text-[var(--nexui-text-muted)]">Noch kein Gerät.</p>
        )}
        <div>
          <Button kind="primary" icon="Plus" disabled={!bz.length} onClick={() => geraetDialog()} testId="device-add">
            Gerät hinzufügen
          </Button>
        </div>
        {!bz.length && <p className="m-0 text-xs text-[var(--nexui-text-muted)]">Leg zuerst ein Adressbuch an.</p>}
      </Card>
      {ueberblick && (
        <Card id="carddav-manual" icon={BookUser} title="Von Hand einrichten" subtitle="Für Programme ohne QR-Code. Das Passwort ist das Gerätepasswort, das nexfolk beim Hinzufügen eines Geräts einmal zeigt.">
          <CopyRow label="Adresse" value={ueberblick.address} testId="devices-address" />
          <CopyRow label="Benutzername" value={ueberblick.user} testId="devices-user" />
        </Card>
      )}
      <Card id="carddav-hints" icon="Info" title="Gut zu wissen">
        <ul className="m-0 list-disc space-y-1.5 pl-5 text-sm text-[var(--nexui-text-muted)]">
          <li><strong className="text-[var(--nexui-text)]">iPhone und iPad:</strong> Das Profil legt je Adressbuch ein Kontaktkonto an. Unter Einstellungen › Apps › Kontakte › Standardaccount wählst du, wohin neue Kontakte vom Handy gehen.</li>
          <li><strong className="text-[var(--nexui-text)]">Nur lesen:</strong> Ändert jemand am iPhone einen Kontakt aus einem Adressbuch, das er nur lesen darf, legt iOS die Änderung als eigene Karte in iCloud ab. In nexfolk ändert sich nichts.</li>
          <li><strong className="text-[var(--nexui-text)]">Android</strong> braucht die App DAVx5. Jedes Adressbuch wird dort ein eigenes Konto; beim Anlegen wählst du es aus.</li>
          <li><strong className="text-[var(--nexui-text)]">Outlook unter Windows</strong> braucht das kostenlose Zusatzprogramm „CalDav Synchronizer“. Thunderbird kann es von sich aus.</li>
          <li><strong className="text-[var(--nexui-text)]">Neue Kontakte vom Handy</strong> stehen unter „Neu vom Handy“, bis du sie einsortierst.</li>
        </ul>
      </Card>
    </>
  )
}

// ---- Add a device, or change its books ----

function GeraetForm({ g, zu }: { g?: Geraet; zu: () => void }) {
  useFolk()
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
      <KitDialog title={`${fertig.device.name} einrichten`} onClose={zu} closeLabel={kit.close} wide dismissable={false} testId="device-made">
        <div className="flex flex-col gap-3 text-sm">
          {apple ? (
            <div className="flex flex-wrap items-start gap-4">
              <img src={fertig.qr} alt="QR-Code zum Einrichten" className="h-40 w-40 shrink-0 rounded-[9px] bg-white p-1" />
              <ol className="m-0 min-w-0 flex-1 list-decimal space-y-1.5 pl-4">
                <li>QR-Code mit der Kamera des Geräts scannen.</li>
                <li>„Profil laden“, dann in den Einstellungen installieren. Es legt je Adressbuch ein Kontaktkonto an.</li>
                <li>Einstellungen › Apps › Kontakte › Standardaccount: wohin neue Kontakte vom Handy gehen.</li>
              </ol>
            </div>
          ) : (
            <>
              <CopyRow label="Adresse" value={fertig.address} />
              <CopyRow label="Benutzername" value={fertig.user} />
              <CopyRow label="Gerätepasswort" value={fertig.password} testId="device-password" />
              <ol className="m-0 list-decimal space-y-1.5 pl-4">
                {art === 'android' && <><li>DAVx5 installieren (F-Droid oder Play Store).</li><li>„Mit URL und Benutzername anmelden“, die drei Angaben eintragen.</li><li>Unter CardDAV die Adressbücher anhaken.</li></>}
                {art === 'outlook' && <><li>Das kostenlose Zusatzprogramm „CalDav Synchronizer“ installieren.</li><li>Neues Profil „CardDAV“, die drei Angaben eintragen, je Adressbuch ein Outlook-Kontaktordner.</li></>}
                {['thunderbird', 'andere'].includes(art) && <><li>Im Programm ein CardDAV-Adressbuch hinzufügen.</li><li>Adresse, Benutzername und Gerätepasswort eintragen. Das Programm findet die Adressbücher selbst.</li></>}
              </ol>
            </>
          )}
          <p className="m-0 text-xs text-[var(--nexui-text-muted)]">Das Gerätepasswort siehst du nur jetzt. Es gilt nur für die Kontakte, nicht für die Anmeldung in nexfolk. Der QR-Code gilt {fertig.minutes} Minuten.</p>
          <Buttons end>
            <Button kind="primary" icon="Check" onClick={zu} testId="device-done">Fertig</Button>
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
    <KitDialog title={g ? g.name : 'Gerät hinzufügen'} onClose={zu} closeLabel={kit.close} wide testId="device-form">
      <div className="flex flex-col gap-3 text-sm">
        {!g && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" value={name} placeholder="iPhone von Anna" onChange={(e) => setName(e.target.value)} />
            <SelectField label="Art" value={art} onChange={(e) => setArt(e.target.value as Geraet['art'])} options={Object.entries(GERAET_ART).map(([value, label]) => ({ value, label }))} />
          </div>
        )}
        <CheckboxRow label="Alle Adressbücher, auch die, die später dazukommen" checked={alle} onChange={setAlle} testId="device-all-books" />
        {!alle && (
          <>
            <p className="m-0 pt-1 font-medium">Diese Adressbücher kommen aufs Gerät</p>
            {meineBuecher().map((b) => (
              <CheckboxRow
                key={b.id}
                label={b.name}
                hint={b.mitlesen ? `kommt direkt von ${quellName(b)}` : b.besitzer !== S.ich ? `von ${vorname(b.besitzer)}` : undefined}
                checked={!b.mitlesen && welche.includes(b.id)}
                disabled={Boolean(b.mitlesen)}
                onChange={(an) => setWelche(an ? [...welche, b.id] : welche.filter((x) => x !== b.id))}
              />
            ))}
          </>
        )}
        <Buttons end>
          <Button kind="secondary" icon="X" onClick={zu}>Abbrechen</Button>
          <Button kind="primary" icon={g ? 'Check' : 'ArrowRight'} busy={laeuft} disabled={!alle && !welche.length} onClick={() => void sichern()} testId="device-submit">
            {g ? 'Sichern' : 'Weiter'}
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
      {abgelehnt && <div role="alert" className="mx-auto max-w-md rounded-[12px] border border-ink-700 bg-ink-850 p-5 text-sm text-mist-200">{errorText(abgelehnt)} Leg in nexfolk unter Einstellungen › Mein Konto › Auf iPhone und Co ein neues Gerät an.</div>}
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
