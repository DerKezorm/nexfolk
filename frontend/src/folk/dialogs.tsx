/** The dialogs of nexfolk. Those that open from the settings (an address book, adding one, sharing, back to a source,
 * fetching what is new) are built from the ui kit (`fenster.tsx`), also when the sidebar opens them; the others still
 * use nexfolk's own `Dialog`. */
import { BookUser, Cloud, FileUp, Link2, Plus, Server } from 'lucide-react'
import { useState, type ReactNode } from 'react'

import { Check } from '../components/Check'
import { Badge, Button, CheckboxRow, Field, Notice, Row, Rows, SelectField } from '../vendor/nexui'
import { Dialog } from '../components/Dialog'
import { KONTEN, type Buch, type Etikett, type KontoId, type Recht } from './data'
import { Fehler, Fenster, Leise } from './fenster'
import { notiz, oeffnen } from './host'
import {
  anzeigeName, buch, buchAendern, buchAnlegen, changed, eigeneBuecher, etikettAendern, etikettAnlegen, etikettSetzen, etiketten, freigabeSetzen, freigabeWeg, hatPerson, kontakt, kontakteSichtbar, meineBuecher,
  passt, S, schreibbareBuecher, useFolk, verschieben, vorname, zaehle, type Filter,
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

export function bestaetigen({ titel, text, ja, gefahr = false, beiJa }: { titel: string; text: string; ja: string; gefahr?: boolean; beiJa: () => void | Promise<void> }) {
  oeffnen((zu) => (
    <Dialog title={titel} onClose={zu}>
      <p className="text-sm text-mist-300">{text}</p>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>Abbrechen</button>
        <button type="button" className={'nn-btn ' + (gefahr ? 'nn-btn-danger' : 'nn-btn-accent')} onClick={() => { zu(); void beiJa() }}>{ja}</button>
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
    <Fenster
      titel={b ? 'Name und Farbe' : 'Neues Adressbuch'}
      zu={zu}
      testId="book-form"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>Abbrechen</Button>
          <Button
            kind="primary"
            icon="Check"
            testId="book-save"
            onClick={async () => {
              if (!name.trim()) return setFehler('Gib dem Adressbuch einen Namen.')
              if (b) {
                if ((await buchAendern(b.id, name.trim(), farbe)) === undefined) return
              } else if ((await buchAnlegen(name.trim(), farbe)) === undefined) return
              zu()
              if (!b) notiz(`„${name.trim()}“ angelegt. Unter Einstellungen › Mein Konto › Auf iPhone und Co wählst du, auf welche Geräte es kommt.`)
            }}
          >
            {b ? 'Sichern' : 'Anlegen'}
          </Button>
        </>
      }
    >
      <Field label="Name" value={name} placeholder="zum Beispiel Verein" onChange={(e) => setName(e.target.value)} />
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">Farbe</span>
        <Farben wert={farbe} onChange={setFarbe} />
        <Leise>Die Farbe gibt es nur in nexfolk. Aufs Handy kommt der Name.</Leise>
      </div>
      <Fehler text={fehler} />
    </Fenster>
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

  return (
    <Fenster titel="Adressbuch hinzufügen" zu={zu} breit testId="book-add-dialog">
      <Rows label="Adressbuch hinzufügen">
        {WEGE.map(({ weg: w, titel, text, icon }) => (
          <Row
            key={w}
            icon={icon}
            name={titel}
            sub={text}
            testId={`book-add-${w}`}
            action={
              <Button kind="secondary" icon="ArrowRight" size="sm" onClick={() => (w === 'neu' ? setWeg(w) : w === 'vcard' ? VcardNeu() : QuelleNeu(w))}>
                Wählen
              </Button>
            }
          />
        ))}
      </Rows>
      <Leise>Aus iCloud und anderen CardDAV-Servern zieht nexfolk die Kontakte einmal um. Dauerhaft mitlesen kommt später.</Leise>
    </Fenster>
  )
}
export const buchHinzu = () => oeffnen((zu) => <Hinzufuegen zu={zu} />)

export { quelleDialog, vcardDialog } from './quellen'
const QN: Record<string, string> = { icloud: 'iCloud', google: 'Google', carddav: 'CardDAV-Server' }
import { quelleDialog as QuelleNeu, vcardDialog as VcardNeu } from './quellen'

// ---- Share an address book (as nexfolk' share dialog: invite, right, owner) ---------------------------------------------

function Teilen({ b: start, zu }: { b: Buch; zu: () => void }) {
  useFolk()
  // The book as the server has it now: every change loads it anew.
  const b = buch(start.id) ?? start
  const andere = Object.values(KONTEN).filter((k) => k.id !== b.besitzer && !b.freigaben.some((f) => f.konto === k.id))
  const [wahl, setWer] = useState<KontoId | ''>('')
  const wer: KontoId | '' = wahl !== '' && andere.some((k) => k.id === wahl) ? wahl : (andere[0]?.id ?? '')
  const [rechtNeu, setRechtNeu] = useState<Recht>('aendern')
  const RECHTE = [{ value: 'aendern', label: 'Darf ändern' }, { value: 'lesen', label: 'Darf lesen' }]
  return (
    <Fenster titel={`„${b.name}“ teilen`} zu={zu} breit testId="share-dialog" knoepfe={<Button kind="primary" icon="Check" onClick={zu}>Fertig</Button>}>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
        <SelectField
          label="Person"
          value={String(wer)}
          onChange={(e) => setWer(Number(e.target.value))}
          options={andere.length ? andere.map((k) => ({ value: String(k.id), label: k.name })) : [{ value: '', label: 'Alle Konten haben schon Zugriff' }]}
        />
        <SelectField label="Recht" value={rechtNeu} onChange={(e) => setRechtNeu(e.target.value as Recht)} options={RECHTE} />
        <Button kind="secondary" icon="Plus" disabled={typeof wer !== 'number'} onClick={() => { if (typeof wer === 'number') void freigabeSetzen(b, wer, rechtNeu) }} testId="share-add">
          Hinzufügen
        </Button>
      </div>
      <Leise>Fehlt jemand? Unter Einstellungen › Server › Konten lädt der Betreiber neue Personen ein.</Leise>
      <Rows label="Wer es sieht" testId="share-rows">
        <Row name={KONTEN[b.besitzer]?.name ?? 'Unbekannt'} badge={<Badge tone="off">Eigentümer</Badge>} />
        {b.freigaben.map((f) => (
          <Row
            key={f.konto}
            name={KONTEN[f.konto]?.name ?? 'Unbekannt'}
            testId="share-row"
            sub={
              <select className="mt-1 h-8 rounded-[9px] border border-[var(--nexui-edge)] bg-[var(--nexui-field)] px-2 text-xs text-[var(--nexui-text)]" value={f.recht} onChange={(e) => void freigabeSetzen(b, f.konto, e.target.value as Recht)} aria-label={`Recht für ${KONTEN[f.konto]?.name ?? ''}`}>
                {RECHTE.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            }
            action={
              <Button kind="danger" icon="Trash2" size="sm" onClick={() => void freigabeWeg(b, f.konto)} testId="share-remove">
                Entfernen
              </Button>
            }
          />
        ))}
      </Rows>
      <Leise>Wer das Adressbuch sieht, bekommt es auf seine Geräte, wenn er es dort wählt. Etiketten, Favoriten und Geschenkideen bleiben bei jedem für sich.</Leise>
    </Fenster>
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
        <button type="button" className="nn-btn nn-btn-accent" disabled={!name.trim()} onClick={async () => { const ok = e ? await etikettAendern(e.id, name.trim(), farbe) : await etikettAnlegen(name.trim(), farbe); if (ok !== undefined) zu() }}>{e ? 'Sichern' : 'Anlegen'}</button>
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
          onClick={async () => {
            const darf = ids.filter((id) => { const k = kontakt(id); return k && schreibbareBuecher().some((b) => b.id === k.buch) })
            if (!darf.length || (await verschieben(darf, ziel)) === undefined) return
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
  useFolk()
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
                onChange={(an) => void etikettSetzen(ids, e.id, an)}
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
    <Fenster
      titel={`Zurück nach ${name}`}
      zu={zu}
      breit
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>Abbrechen</Button>
          <Button kind="primary" icon="Undo2" disabled={!welche.length} onClick={() => { zu(); notiz(`Attrappe: ${zahl} Kontakte nach ${name} geschrieben.`) }}>Nach {name} schreiben</Button>
        </>
      }
    >
      <p className="m-0">nexfolk schreibt die Kontakte dieser Adressbücher in dein {name} ({q.konto}). {q.art === 'icloud' ? 'iCloud hat nur ein Adressbuch; aus jedem nexfolk-Adressbuch wird dort eine Liste.' : 'Aus jedem nexfolk-Adressbuch wird ein Label.'}</p>
      {eigeneBuecher().filter((b) => b.besitzer === S.ich).map((b) => (
        <CheckboxRow key={b.id} label={b.name} hint={`${zaehle({ art: 'buch', id: b.id })} Kontakte`} checked={welche.includes(b.id)} onChange={(an) => setWelche(an ? [...welche, b.id] : welche.filter((x) => x !== b.id))} />
      ))}
      <Notice tone="ok">{zahl} Kontakte gehen nach {name}. 31 sind dort schon und werden nicht doppelt angelegt. Etiketten, Geschenkideen und Beziehungen bleiben in nexfolk.</Notice>
      <Leise>Danach auf dem Handy: {name}-Kontakte wieder einschalten und nexfolk entfernen. nexfolk selbst löscht nichts.</Leise>
    </Fenster>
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
    <Fenster
      titel={`Neues aus ${name} holen`}
      zu={zu}
      breit
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>Abbrechen</Button>
          <Button kind="primary" icon="Download" onClick={() => { q.neu = 0; changed(); zu(); notiz('Attrappe: 4 neue Kontakte geholt, einer ergänzt.') }}>Holen</Button>
        </>
      }
    >
      <p className="m-0">Seit dem Umzug sind in {name} 4 Kontakte dazugekommen und einer hat sich geändert. Was nexfolk schon hat, holt es nicht doppelt.</p>
      <Rows label={`Neues aus ${name}`}>
        {NEUE.map((n) => (
          <Row
            key={n.name}
            name={n.name}
            sub={`${n.wie} · ${n.nr}`}
            action={
              n.wie === 'neu' ? (
                <select className="h-8 rounded-[9px] border border-[var(--nexui-edge)] bg-[var(--nexui-field)] px-2 text-xs text-[var(--nexui-text)]" value={wahl[n.name]} onChange={(e) => setWahl({ ...wahl, [n.name]: e.target.value })} aria-label={`${n.name} kommt nach`}>
                  {ziele.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  <option value="">nicht holen</option>
                </select>
              ) : (
                <span className="text-xs text-[var(--nexui-text-muted)]">wird in „Freunde und Familie“ ergänzt</span>
              )
            }
          />
        ))}
      </Rows>
    </Fenster>
  )
}
export const nachholenDialog = (quelleId: string) => oeffnen((zu) => <Nachholen quelleId={quelleId} zu={zu} />)

// ---- A device for the contacts account -----------------------------------------------------------------------------------


export { BookUser, Link2 }
