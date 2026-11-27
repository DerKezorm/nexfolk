/** The dialogs of nexfolk. Those that open from the settings (an address book, adding one, sharing, back to a source,
 * fetching what is new) are built from the ui kit (`fenster.tsx`), also when the sidebar opens them; the others still
 * use nexfolk's own `Dialog`. */
import { BookUser, Cloud, FileUp, Link2, Plus, Search, Server } from 'lucide-react'
import i18n from 'i18next'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../api/client'
import { Check } from '../components/Check'
import { problemText } from '../lib/errors'
import { Badge, Button, CheckboxRow, Field, Notice, Row, Rows, SelectField } from '../vendor/nexui'
import { Dialog } from '../components/Dialog'
import { KONTEN, type Buch, type Etikett, type KontoId, type Recht } from './data'
import { Fehler, Fenster, Leise } from './fenster'
import { notiz, oeffnen } from './host'
import {
  anzeigeName, buch, buchAendern, buchAnlegen, eigeneBuecher, laden, etikettAendern, etikettAnlegen, etikettSetzen, etiketten, freigabeSetzen, freigabeWeg, hatPerson, kontakt, kontakteSichtbar, meineBuecher,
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
  const { t } = useTranslation()
  return (
    <div role="radiogroup" aria-label={t('folk.dialogs.color')} className="flex flex-wrap gap-2">
      {FARBEN.map((f) => (
        <button
          key={f}
          type="button"
          role="radio"
          aria-checked={f === wert}
          aria-label={t('folk.dialogs.colorOf', { color: f })}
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
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{i18n.t('common.cancel')}</button>
        <button type="button" className={'nn-btn ' + (gefahr ? 'nn-btn-danger' : 'nn-btn-accent')} onClick={() => { zu(); void beiJa() }}>{ja}</button>
      </Knoepfe>
    </Dialog>
  ))
}

// ---- Address book: new, name and color -------------------------------------------------------------------------------

function BuchForm({ b, zu }: { b?: Buch; zu: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(b?.name ?? '')
  const [farbe, setFarbe] = useState(b?.farbe ?? FARBEN[3])
  const [fehler, setFehler] = useState('')
  return (
    <Fenster
      titel={t(b ? 'folk.dialogs.book.editTitle' : 'folk.dialogs.book.newTitle')}
      zu={zu}
      testId="book-form"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>{t('common.cancel')}</Button>
          <Button
            kind="primary"
            icon="Check"
            testId="book-save"
            onClick={async () => {
              if (!name.trim()) return setFehler(t('folk.dialogs.book.nameMissing'))
              if (b) {
                if ((await buchAendern(b.id, name.trim(), farbe)) === undefined) return
              } else if ((await buchAnlegen(name.trim(), farbe)) === undefined) return
              zu()
              if (!b) notiz(t('folk.dialogs.book.created', { name: name.trim() }))
            }}
          >
            {t(b ? 'folk.dialogs.save' : 'folk.dialogs.create')}
          </Button>
        </>
      }
    >
      <Field label={t('folk.dialogs.name')} value={name} placeholder={t('folk.dialogs.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium">{t('folk.dialogs.color')}</span>
        <Farben wert={farbe} onChange={setFarbe} />
        <Leise>{t('folk.dialogs.book.colorHint')}</Leise>
      </div>
      <Fehler text={fehler} />
    </Fenster>
  )
}
export const buchDialog = (b?: Buch) => oeffnen((zu) => <BuchForm b={b} zu={zu} />)

// ---- Add an address book: new, iCloud, Google, CardDAV, vCard ----------------------------------------------------------

type Weg = 'neu' | 'icloud' | 'google' | 'carddav' | 'vcard'
// The texts of each way are `folk.dialogs.add.ways.<weg>.title` and `.text`.
const WEGE: { weg: Weg; icon: typeof Cloud }[] = [
  { weg: 'neu', icon: Plus },
  { weg: 'icloud', icon: Cloud },
  { weg: 'google', icon: Cloud },
  { weg: 'carddav', icon: Server },
  { weg: 'vcard', icon: FileUp },
]

function Hinzufuegen({ zu }: { zu: () => void }) {
  const { t } = useTranslation()
  const [weg, setWeg] = useState<Weg | null>(null)
  if (weg === 'neu') return <BuchForm zu={zu} />

  return (
    <Fenster titel={t('folk.dialogs.add.title')} zu={zu} breit testId="book-add-dialog">
      <Rows label={t('folk.dialogs.add.title')}>
        {WEGE.map(({ weg: w, icon }) => (
          <Row
            key={w}
            icon={icon}
            name={t(`folk.dialogs.add.ways.${w}.title`)}
            sub={t(`folk.dialogs.add.ways.${w}.text`)}
            testId={`book-add-${w}`}
            action={
              <Button kind="secondary" icon="ArrowRight" size="sm" onClick={() => (w === 'neu' ? setWeg(w) : w === 'vcard' ? VcardNeu() : QuelleNeu(w))}>
                {t('folk.dialogs.add.choose')}
              </Button>
            }
          />
        ))}
      </Rows>
      <Leise>{t('folk.dialogs.add.hint')}</Leise>
    </Fenster>
  )
}
export const buchHinzu = () => oeffnen((zu) => <Hinzufuegen zu={zu} />)

export { quelleDialog, vcardDialog } from './quellen'
/** The name of a source in a sentence: iCloud, Google or a CardDAV server. */
const quellName = (art: string) => i18n.t(`folk.dialogs.sourceName.${art}`)
import { quelleDialog as QuelleNeu, vcardDialog as VcardNeu } from './quellen'

// ---- Share an address book (as nexfolk' share dialog: invite, right, owner) ---------------------------------------------

function Teilen({ b: start, zu }: { b: Buch; zu: () => void }) {
  const { t } = useTranslation()
  useFolk()
  // The book as the server has it now: every change loads it anew.
  const b = buch(start.id) ?? start
  const andere = Object.values(KONTEN).filter((k) => k.id !== b.besitzer && !b.freigaben.some((f) => f.konto === k.id))
  const [wahl, setWer] = useState<KontoId | ''>('')
  const wer: KontoId | '' = wahl !== '' && andere.some((k) => k.id === wahl) ? wahl : (andere[0]?.id ?? '')
  const [rechtNeu, setRechtNeu] = useState<Recht>('aendern')
  const RECHTE = [{ value: 'aendern', label: t('folk.dialogs.share.mayChange') }, { value: 'lesen', label: t('folk.dialogs.share.mayRead') }]
  return (
    <Fenster titel={t('folk.dialogs.share.title', { name: b.name })} zu={zu} breit testId="share-dialog" knoepfe={<Button kind="primary" icon="Check" onClick={zu}>{t('common.done')}</Button>}>
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
        <SelectField
          label={t('folk.dialogs.share.person')}
          value={String(wer)}
          onChange={(e) => setWer(Number(e.target.value))}
          options={andere.length ? andere.map((k) => ({ value: String(k.id), label: k.name })) : [{ value: '', label: t('folk.dialogs.share.everyoneHas') }]}
        />
        <SelectField label={t('folk.dialogs.share.right')} value={rechtNeu} onChange={(e) => setRechtNeu(e.target.value as Recht)} options={RECHTE} />
        <Button kind="secondary" icon="Plus" disabled={typeof wer !== 'number'} onClick={() => { if (typeof wer === 'number') void freigabeSetzen(b, wer, rechtNeu) }} testId="share-add">
          {t('folk.dialogs.share.add')}
        </Button>
      </div>
      <Leise>{t('folk.dialogs.share.missing')}</Leise>
      <Rows label={t('folk.dialogs.share.who')} testId="share-rows">
        <Row name={KONTEN[b.besitzer]?.name ?? t('folk.dialogs.unknown')} badge={<Badge tone="off">{t('folk.dialogs.share.owner')}</Badge>} />
        {b.freigaben.map((f) => (
          <Row
            key={f.konto}
            name={KONTEN[f.konto]?.name ?? t('folk.dialogs.unknown')}
            testId="share-row"
            sub={
              <select className="mt-1 h-8 rounded-[9px] border border-[var(--nexui-edge)] bg-[var(--nexui-field)] px-2 text-xs text-[var(--nexui-text)]" value={f.recht} onChange={(e) => void freigabeSetzen(b, f.konto, e.target.value as Recht)} aria-label={t('folk.dialogs.share.rightFor', { name: KONTEN[f.konto]?.name ?? '' })}>
                {RECHTE.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select>
            }
            action={
              <Button kind="danger" icon="Trash2" size="sm" onClick={() => void freigabeWeg(b, f.konto)} testId="share-remove">
                {t('folk.dialogs.share.remove')}
              </Button>
            }
          />
        ))}
      </Rows>
      <Leise>{t('folk.dialogs.share.hint')}</Leise>
    </Fenster>
  )
}
export const teilenDialog = (b: Buch) => oeffnen((zu) => <Teilen b={b} zu={zu} />)

// ---- Labels ----------------------------------------------------------------------------------------------------------

function EtikettForm({ e, zu }: { e?: Etikett; zu: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(e?.name ?? '')
  const [farbe, setFarbe] = useState(e?.farbe ?? FARBEN[2])
  return (
    <Dialog title={t(e ? 'folk.dialogs.label.renameTitle' : 'folk.dialogs.label.newTitle')} onClose={zu}>
      <div className="space-y-4">
        <Feld label={t('folk.dialogs.name')} hint={t('folk.dialogs.label.nameHint')}>
          <input className="nn-field" value={name} onChange={(x) => setName(x.target.value)} placeholder={t('folk.dialogs.namePlaceholder')} autoFocus />
        </Feld>
        <Farben wert={farbe} onChange={setFarbe} />
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.cancel')}</button>
        <button type="button" className="nn-btn nn-btn-accent" disabled={!name.trim()} onClick={async () => { const ok = e ? await etikettAendern(e.id, name.trim(), farbe) : await etikettAnlegen(name.trim(), farbe); if (ok !== undefined) zu() }}>{t(e ? 'folk.dialogs.save' : 'folk.dialogs.create')}</button>
      </Knoepfe>
    </Dialog>
  )
}
export const etikettDialog = (e?: Etikett) => oeffnen((zu) => <EtikettForm e={e} zu={zu} />)

const BOEGEN = [
  { id: '3422', name: 'folk.dialogs.print.sheetZweckform', je: 24, sp: 3 },
  { id: 'L7163', name: 'folk.dialogs.print.sheetAvery', je: 14, sp: 2 },
]
function Druck({ start, zu }: { start: Filter; zu: () => void }) {
  const { t } = useTranslation()
  const quellen: { wert: string; name: string; f: Filter }[] = [
    ...meineBuecher().map((b) => ({ wert: 'b:' + b.id, name: t('folk.dialogs.print.bookOption', { name: b.name }), f: { art: 'buch', id: b.id } as Filter })),
    ...etiketten().map((e) => ({ wert: 'e:' + e.id, name: t('folk.dialogs.print.labelOption', { name: e.name }), f: { art: 'etikett', id: e.id } as Filter })),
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
    const und = ` ${t('folk.dialogs.print.and')} `
    return nach.length === 1 ? `${e.ks.map((k) => k.vor).join(und)} ${nach[0]}` : e.ks.map((k) => anzeigeName(k)).join(und)
  }
  const bg = BOEGEN.find((b) => b.id === bogen)!
  return (
    <Dialog title={t('folk.dialogs.print.title')} onClose={zu} wide>
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Feld label={t('folk.dialogs.print.for')}><select className="nn-field" value={wert} onChange={(e) => setWert(e.target.value)}>{quellen.map((q) => <option key={q.wert} value={q.wert}>{q.name}</option>)}</select></Feld>
          <Feld label={t('folk.dialogs.print.sheet')}><select className="nn-field" value={bogen} onChange={(e) => setBogen(e.target.value)}>{BOEGEN.map((b) => <option key={b.id} value={b.id}>{t(b.name)}</option>)}</select></Feld>
        </div>
        <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3">
          <span><span className="font-medium text-mist-100">{t('folk.dialogs.print.household')}</span><span className="block text-xs text-mist-500">{t('folk.dialogs.print.householdHint')}</span></span>
          <Check checked={haushalt} onChange={setHaushalt} aria-label={t('folk.dialogs.print.household')} />
        </label>
        <p className="text-xs text-mist-500">
          {t('folk.dialogs.print.labels', { count: eintraege.length })} {t('folk.dialogs.print.onSheets', { count: Math.max(1, Math.ceil(eintraege.length / bg.je)) })}
          {ks.length - mit.length ? ` · ${t('folk.dialogs.print.withoutAddress', { count: ks.length - mit.length })}` : ''}
        </p>
        <div className="grid max-h-80 gap-1 overflow-y-auto rounded-[9px] border border-ink-700 bg-white p-2.5" style={{ gridTemplateColumns: `repeat(${bg.sp}, minmax(0, 1fr))` }}>
          {eintraege.slice(0, bg.je).map((e, i) => (
            <div key={i} className="min-h-14 rounded border border-dashed border-[#d6ccd3] px-2 py-1.5 text-[11px] leading-snug text-[#1a1418]">
              <strong className="block">{name(e)}</strong>{e.a.str}<br />{e.a.plz} {e.a.ort}{e.a.land !== 'Deutschland' ? <><br />{e.a.land}</> : null}
            </div>
          ))}
        </div>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.close')}</button>
        <button type="button" className="nn-btn nn-btn-accent" onClick={() => notiz(t('folk.dialogs.print.mock'))}>{t('folk.dialogs.print.pdf')}</button>
      </Knoepfe>
    </Dialog>
  )
}
export const etikettenDruck = (f: Filter) => oeffnen((zu) => <Druck start={f} zu={zu} />)

// ---- Several contacts at once (Befund 5) -------------------------------------------------------------------------------

function Verschieben({ ids, zu, fertig }: { ids: string[]; zu: () => void; fertig: () => void }) {
  const { t } = useTranslation()
  const ziele = schreibbareBuecher()
  const [ziel, setZiel] = useState(ziele.find((b) => b.freigaben.length)?.id ?? ziele[0]?.id ?? '')
  const zuLesen = ids.filter((id) => { const k = kontakt(id); return k && !schreibbareBuecher().some((b) => b.id === k.buch) }).length
  return (
    <Dialog title={t('folk.dialogs.move.title', { count: ids.length })} onClose={zu}>
      <div className="space-y-2 text-sm">
        {ziele.map((b) => (
          <label key={b.id} className={'flex items-center gap-3 rounded-[12px] border px-4 py-2.5 ' + (ziel === b.id ? 'border-accent-500 bg-[var(--color-accent-wash)]' : 'border-ink-700')}>
            <input type="radio" name="ziel" checked={ziel === b.id} onChange={() => setZiel(b.id)} className="accent-[var(--color-accent-500)]" />
            <BuchMark b={b} />
            <span className="flex-1 text-mist-100">{b.name}</span>
            {b.freigaben.length > 0 && <span className="text-xs text-mist-500">{t('folk.dialogs.move.sharedWith', { names: b.freigaben.map((f) => vorname(f.konto)).join(', ') })}</span>}
          </label>
        ))}
        {zuLesen > 0 && <p className="text-xs text-mist-500">{t('folk.dialogs.move.readOnly', { count: zuLesen })}</p>}
        <p className="text-xs text-mist-500">{t('folk.dialogs.move.devicesHint')}</p>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.cancel')}</button>
        <button
          type="button"
          className="nn-btn nn-btn-accent"
          onClick={async () => {
            const darf = ids.filter((id) => { const k = kontakt(id); return k && schreibbareBuecher().some((b) => b.id === k.buch) })
            if (!darf.length || (await verschieben(darf, ziel)) === undefined) return
            zu()
            fertig()
            notiz(t('folk.dialogs.move.done', { name: buch(ziel)?.name ?? '' }))
          }}
        >
          {t('folk.dialogs.move.go')}
        </button>
      </Knoepfe>
    </Dialog>
  )
}
export const verschiebenDialog = (ids: string[], fertig: () => void) => oeffnen((zu) => <Verschieben ids={ids} zu={zu} fertig={fertig} />)

function EtikettWahl({ ids, zu }: { ids: string[]; zu: () => void }) {
  const { t } = useTranslation()
  useFolk()
  return (
    <Dialog title={t('folk.dialogs.pick.title')} onClose={zu}>
      <p className="mb-3 text-sm text-mist-400">{ids.length === 1 ? t('folk.dialogs.pick.forName', { name: anzeigeName(kontakt(ids[0])!) }) : t('folk.dialogs.pick.forCount', { count: ids.length })}</p>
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
      <button type="button" className="nn-btn-quiet mt-3 text-sm" onClick={() => etikettDialog()}>{t('folk.dialogs.pick.newLabel')}</button>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-accent" onClick={zu}>{t('common.done')}</button>
      </Knoepfe>
    </Dialog>
  )
}
export const etikettWahl = (ids: string[]) => oeffnen((zu) => <EtikettWahl ids={ids} zu={zu} />)

// ---- Back to iCloud / fetch what is new (Befund 7 and 8) ---------------------------------------------------------------

type Neu = { uid: string; name: string; phone: string; email: string }
type Ergaenzung = Neu & { contact: string; book: string; adds: string[] }
const umzugApi = {
  news: (book: string, body: object) => api<{ new: Neu[]; supplement: Ergaenzung[] }>(`/api/sources/${book}/news`, { method: 'POST', body }),
  pull: (book: string, body: object) => api<{ created: number; supplemented: number; skipped: number }>(`/api/sources/${book}/pull`, { method: 'POST', body }),
  back: (body: object) => api<{ sent: number; there: number; lists: string[] }>('/api/sources/back', { method: 'POST', body }),
}
/** What a contact of the source adds, as `folk.dialogs.what.<field>` ("new phone number" for a list, "nickname" for one
 * value); a field the texts don't know shows its name. */
const wasNeu = (adds: string[]) => adds.map((a) => i18n.t(`folk.dialogs.what.${a}`, { defaultValue: a })).join(', ')

/** The password of the source, asked each time and never kept: an app-specific one for iCloud. */
function Passwort({ art, wert, setzen }: { art: 'icloud' | 'carddav'; wert: string; setzen: (v: string) => void }) {
  const { t } = useTranslation()
  return (
    <Field
      label={t(art === 'icloud' ? 'folk.dialogs.password.appSpecific' : 'folk.dialogs.password.plain')}
      mono={art === 'icloud'}
      type="password"
      autoComplete="off"
      value={wert}
      onChange={(e) => setzen(e.target.value)}
      hints={[t('folk.dialogs.password.notKept')]}
    />
  )
}

function Zurueck({ quelleId, zu }: { quelleId: string; zu: () => void }) {
  const { t } = useTranslation()
  useFolk()
  const q = S.quellen.find((x) => x.id === quelleId)
  const u = buch(quelleId)?.umzug
  const art = u?.art ?? 'icloud'
  const name = quellName(art)
  const meine = eigeneBuecher().filter((b) => b.besitzer === S.ich && !b.mitlesen)
  const [welche, setWelche] = useState<string[]>(meine.map((b) => b.id))
  const [pw, setPw] = useState('')
  const [zahl, setZahl] = useState<{ sent: number; there: number; lists: string[] } | null>(null)
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  if (!q || !u) return null
  const zugang = { kind: art, url: u.url, user: u.konto, password: pw, href: u.href, books: welche }
  const tun = async (probe: boolean) => {
    setLaeuft(true)
    setFehler('')
    try {
      const antwort = await umzugApi.back({ ...zugang, dry_run: probe })
      if (probe) return setZahl(antwort)
      await laden()
      zu()
      notiz(t('folk.dialogs.back.written', { count: antwort.sent, source: name }) + (antwort.there ? ', ' + t('folk.dialogs.back.wereThere', { count: antwort.there }) : '') + '.')
    } catch (err) {
      setFehler(problemText(err))
    } finally {
      setLaeuft(false)
    }
  }
  const waehlen = (id: string, an: boolean) => {
    setWelche(an ? [...welche, id] : welche.filter((x) => x !== id))
    setZahl(null)
  }
  return (
    <Fenster
      titel={t('folk.dialogs.back.title', { source: name })}
      zu={zu}
      breit
      testId="back-to-source"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>{t('common.cancel')}</Button>
          {zahl ? (
            <Button kind="primary" icon="Undo2" busy={laeuft} disabled={!welche.length || !zahl.sent} onClick={() => void tun(false)}>{t('folk.dialogs.back.write', { source: name })}</Button>
          ) : (
            <Button kind="primary" icon={Search} busy={laeuft} disabled={!welche.length || !pw} onClick={() => void tun(true)}>{t('folk.dialogs.check')}</Button>
          )}
        </>
      }
    >
      <p className="m-0">{t('folk.dialogs.back.intro', { source: name, account: u.konto })} {t(art === 'icloud' ? 'folk.dialogs.back.introIcloud' : 'folk.dialogs.back.introOther')}</p>
      {meine.map((b) => (
        <CheckboxRow key={b.id} label={b.name} hint={t('folk.dialogs.contacts', { count: zaehle({ art: 'buch', id: b.id }) })} checked={welche.includes(b.id)} onChange={(an) => waehlen(b.id, an)} />
      ))}
      <Passwort art={art} wert={pw} setzen={(v) => { setPw(v); setZahl(null) }} />
      {zahl && (
        <Notice tone="ok">
          {t('folk.dialogs.back.goes', { count: zahl.sent, source: name })}
          {zahl.there ? ' ' + t('folk.dialogs.back.there', { count: zahl.there }) : ''} {t('folk.dialogs.back.stays')}
        </Notice>
      )}
      <Fehler text={fehler} />
      <Leise>{t('folk.dialogs.back.after', { source: name })}</Leise>
    </Fenster>
  )
}
export const zurueckDialog = (quelleId: string) => oeffnen((zu) => <Zurueck quelleId={quelleId} zu={zu} />)

function Nachholen({ quelleId, zu }: { quelleId: string; zu: () => void }) {
  const { t } = useTranslation()
  useFolk()
  const q = S.quellen.find((x) => x.id === quelleId)
  const u = buch(quelleId)?.umzug
  const art = u?.art ?? 'icloud'
  const name = quellName(art)
  const ziele = schreibbareBuecher()
  const [pw, setPw] = useState('')
  const [funde, setFunde] = useState<{ new: Neu[]; supplement: Ergaenzung[] } | null>(null)
  const [wahl, setWahl] = useState<Record<string, string>>({})
  const [ergaenzen, setErgaenzen] = useState<string[]>([])
  const [fehler, setFehler] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  if (!q || !u) return null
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
  const nachsehen = () => mitFehler(async () => {
    const antwort = await umzugApi.news(quelleId, { password: pw })
    setFunde(antwort)
    setWahl(Object.fromEntries(antwort.new.map((n) => [n.uid, quelleId])))
    setErgaenzen(antwort.supplement.map((s) => s.uid))
  })
  const holen = () => mitFehler(async () => {
    const antwort = await umzugApi.pull(quelleId, { password: pw, take: wahl, supplement: ergaenzen })
    await laden()
    zu()
    const teile = [t('folk.dialogs.fetch.doneNew', { count: antwort.created })]
    if (antwort.supplemented) teile.push(t('folk.dialogs.fetch.doneSupplemented', { count: antwort.supplemented }))
    if (antwort.skipped) teile.push(t('folk.dialogs.fetch.doneSkipped', { count: antwort.skipped }))
    notiz(teile.join(', ') + '.')
  })
  const nichts = funde && !funde.new.length && !funde.supplement.length
  return (
    <Fenster
      titel={t('folk.dialogs.fetch.title', { source: name })}
      zu={zu}
      breit
      testId="fetch-new"
      knoepfe={
        <>
          <Button kind="secondary" icon="X" onClick={zu}>{t(nichts ? 'common.close' : 'common.cancel')}</Button>
          {!funde ? (
            <Button kind="primary" icon={Search} busy={laeuft} disabled={!pw} onClick={() => void nachsehen()}>{t('folk.dialogs.check')}</Button>
          ) : nichts ? null : (
            <Button kind="primary" icon="Download" busy={laeuft} onClick={() => void holen()}>{t('folk.dialogs.fetch.go')}</Button>
          )}
        </>
      }
    >
      {!funde ? (
        <>
          <p className="m-0">{t('folk.dialogs.fetch.intro', { source: name, account: u.konto })}</p>
          <Passwort art={art} wert={pw} setzen={setPw} />
        </>
      ) : nichts ? (
        <p className="m-0">{t('folk.dialogs.fetch.nothing', { source: name })}</p>
      ) : (
        <>
          <p className="m-0">
            {t('folk.dialogs.fetch.found', { count: funde.new.length, source: name })}
            {funde.supplement.length ? ' ' + t('folk.dialogs.fetch.missing', { count: funde.supplement.length }) : ''}. {t('folk.dialogs.fetch.noTwice')}
          </p>
          <Rows label={t('folk.dialogs.fetch.rows', { source: name })}>
            {funde.new.map((n) => (
              <Row
                key={n.uid}
                name={n.name}
                sub={t('folk.dialogs.fetch.new') + (n.phone || n.email ? ' · ' + (n.phone || n.email) : '')}
                action={
                  <select className="h-8 rounded-[9px] border border-[var(--nexui-edge)] bg-[var(--nexui-field)] px-2 text-xs text-[var(--nexui-text)]" value={wahl[n.uid] ?? ''} onChange={(e) => setWahl({ ...wahl, [n.uid]: e.target.value })} aria-label={t('folk.dialogs.fetch.goesTo', { name: n.name })}>
                    {ziele.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    <option value="">{t('folk.dialogs.fetch.skip')}</option>
                  </select>
                }
              />
            ))}
            {funde.supplement.map((s) => (
              <Row
                key={s.uid}
                name={s.name}
                sub={t('folk.dialogs.fetch.supplemented', { what: wasNeu(s.adds) })}
                action={
                  <Check checked={ergaenzen.includes(s.uid)} aria-label={t('folk.dialogs.fetch.supplementIn', { name: s.name, book: buch(s.book)?.name ?? '' })} onChange={(an) => setErgaenzen(an ? [...ergaenzen, s.uid] : ergaenzen.filter((x) => x !== s.uid))} />
                }
              />
            ))}
          </Rows>
          <Leise>{t('folk.dialogs.fetch.footer')}</Leise>
        </>
      )}
      <Fehler text={fehler} />
    </Fenster>
  )
}
export const nachholenDialog = (quelleId: string) => oeffnen((zu) => <Nachholen quelleId={quelleId} zu={zu} />)

// ---- A device for the contacts account -----------------------------------------------------------------------------------


export { BookUser, Link2 }
