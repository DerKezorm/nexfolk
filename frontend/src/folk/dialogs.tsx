/** The dialogs of nexfolk. Those that open from the settings (adding an address book, sharing, back to a source,
 * fetching what is new) are built from the ui kit (`fenster.tsx`), also when the sidebar opens them; an address book's
 * and a label's own dialog are built as nexnotes' folder dialog (its `Dialog`, color field and symbol picker); the
 * others use the same `Dialog`. */
import { BookUser, Cloud, FileUp, Link2, Plus, Search, Server } from 'lucide-react'
import i18n from 'i18next'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../api/client'
import { Check } from '../components/Check'
import { SymbolPicker } from '../components/SymbolPicker'
import { problemText } from '../lib/errors'
import { Badge, Button, CheckboxRow, Field, Notice, Row, Rows, SelectField } from '../vendor/nexui'
import { Dialog } from '../components/Dialog'
import { KONTEN, type Buch, type Etikett, type KontoId, type Recht } from './data'
import { BUCH_FARBE, ETIKETT_FARBE, farbeZeigen } from './farben'
import { FarbFeld } from './FarbFeld'
import { Fehler, Fenster, Leise } from './fenster'
import { neuAnmelden, NeuVerbinden } from './google'
import { notiz, oeffnen } from './host'
import {
  anzeigeName, buch, buchAendern, buchAnlegen, eigeneBuecher, laden, etikettAendern, etikettAnlegen, etikettSetzen, etiketten, freigabeSetzen, freigabeWeg, kontakt,
  kopieren, recht, S, schreibbareBuecher, useFolk, verschieben, vorname, zaehle,
} from './store'
import { BuchMark } from './ui'

function Knoepfe({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-center justify-end gap-2">{children}</div>
}

/** A refusal inside a dialog, as nexnotes shows it in its folder dialogs. */
function Problem({ text }: { text: string }) {
  if (!text) return null
  return (
    <p role="alert" className="rounded-[9px] border border-bad-500/40 bg-bad-500/10 px-3 py-2 text-sm text-bad-500">
      {text}
    </p>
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

// ---- Address book: new or edit (name, symbol, color), as nexnotes' folder dialog -----------------------------------------

/** The name of a book or a label beside a preview of its mark; the form sends with Enter. */
function NameMitMarke({ marke, name, setName }: { marke: ReactNode; name: string; setName: (name: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[9px] border border-ink-700" data-testid="look-preview">
        {marke}
      </span>
      <input className="nn-field" value={name} aria-label={t('folk.dialogs.name')} placeholder={t('folk.dialogs.namePlaceholder')} onChange={(event) => setName(event.target.value)} />
    </div>
  )
}

/** Saving from a dialog: busy while it runs, closed when the server took it, its refusal shown inside. */
function useSichern(zu: () => void) {
  const [problem, setProblem] = useState('')
  const [laeuft, setLaeuft] = useState(false)
  const sichern = async (schritt: () => Promise<unknown>, danach?: () => void) => {
    if (laeuft) return
    setLaeuft(true)
    setProblem('')
    try {
      await schritt()
      zu()
      danach?.()
    } catch (fehler) {
      setProblem(problemText(fehler))
      setLaeuft(false)
    }
  }
  return { problem, laeuft, sichern }
}

function BuchForm({ b, zu }: { b?: Buch; zu: () => void }) {
  const { t } = useTranslation()
  const [name, setName] = useState(b?.name ?? '')
  const [icon, setIcon] = useState(b?.icon ?? '')
  const [farbe, setFarbe] = useState(b?.farbe ?? BUCH_FARBE)
  const { problem, laeuft, sichern } = useSichern(zu)
  const weiter = (event: React.FormEvent) => {
    event.preventDefault()
    const neu = name.trim()
    if (!neu) return
    void sichern(
      // An unchanged symbol is not sent, so a server that knows none yet still takes name and color.
      () => (b ? buchAendern(b.id, neu, farbe, icon !== b.icon ? icon : undefined) : buchAnlegen(neu, farbe, icon)),
      () => { if (!b) notiz(t('folk.dialogs.book.created', { name: neu })) },
    )
  }
  return (
    <Dialog title={t(b ? 'folk.dialogs.book.editTitle' : 'folk.dialogs.book.newTitle')} onClose={zu}>
      <form onSubmit={weiter} className="space-y-4" data-testid="book-form">
        <NameMitMarke marke={<BuchMark b={{ icon, farbe, mitlesen: b?.mitlesen }} size={20} />} name={name} setName={setName} />
        <FarbFeld wert={farbe} onChange={setFarbe} />
        <fieldset>
          <legend className="mb-2 text-xs font-semibold tracking-wide text-mist-500 uppercase">{t('folders.style.icon')}</legend>
          <SymbolPicker value={icon} onChange={setIcon} color={farbeZeigen(farbe)} />
        </fieldset>
        <p className="text-xs text-mist-500">{t('folk.dialogs.book.lookHint')}</p>
        <Problem text={problem} />
        <div className="flex justify-end gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.cancel')}</button>
          <button type="submit" className="nn-btn nn-btn-accent" disabled={laeuft || !name.trim()} data-testid="book-save">
            {t(b ? 'folk.dialogs.save' : 'folk.dialogs.create')}
          </button>
        </div>
      </form>
    </Dialog>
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
  const [farbe, setFarbe] = useState(e?.farbe ?? ETIKETT_FARBE)
  const { problem, laeuft, sichern } = useSichern(zu)
  const weiter = (event: React.FormEvent) => {
    event.preventDefault()
    const neu = name.trim()
    if (neu) void sichern(() => (e ? etikettAendern(e.id, neu, farbe) : etikettAnlegen(neu, farbe)))
  }
  return (
    <Dialog title={t(e ? 'folk.dialogs.label.editTitle' : 'folk.dialogs.label.newTitle')} onClose={zu}>
      <form onSubmit={weiter} className="space-y-4" data-testid="label-form">
        <NameMitMarke marke={<span aria-hidden className="h-3 w-3 rounded-full" style={{ background: farbeZeigen(farbe) }} />} name={name} setName={setName} />
        <FarbFeld wert={farbe} onChange={setFarbe} />
        <p className="text-xs text-mist-500">{t('folk.dialogs.label.nameHint')}</p>
        <Problem text={problem} />
        <div className="flex justify-end gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.cancel')}</button>
          <button type="submit" className="nn-btn nn-btn-accent" disabled={laeuft || !name.trim()}>{t(e ? 'folk.dialogs.save' : 'folk.dialogs.create')}</button>
        </div>
      </form>
    </Dialog>
  )
}
export const etikettDialog = (e?: Etikett) => oeffnen((zu) => <EtikettForm e={e} zu={zu} />)

// Address labels: their own dialog in `PrintDialog.tsx`, opened from here as before.
export { etikettenDruck } from './PrintDialog'

// ---- Several contacts at once (Befund 5) -------------------------------------------------------------------------------

/** Moving (the default) or copying contacts into another address book. */
export type Art = 'verschieben' | 'kopieren'

/** Out of a book the account may only read nothing can be moved, only copied. */
const nurLesen = (id: string) => {
  const k = kontakt(id)
  return !k || recht(buch(k.buch)) === 'lesen'
}

/** The notice after copying or moving: how many went into which book. */
const fertigText = (art: Art, anzahl: number, name: string) =>
  i18n.t(art === 'kopieren' ? 'folk.dialogs.drop.copied' : 'folk.dialogs.drop.moved', { count: anzahl, name })

function Verschieben({ ids, zu, fertig, art }: { ids: string[]; zu: () => void; fertig: () => void; art: Art }) {
  const { t } = useTranslation()
  const ziele = schreibbareBuecher()
  const [ziel, setZiel] = useState(ziele.find((b) => b.freigaben.length)?.id ?? ziele[0]?.id ?? '')
  const zuLesen = art === 'kopieren' ? 0 : ids.filter(nurLesen).length
  const [laeuft, setLaeuft] = useState(false)
  return (
    <Dialog title={t(art === 'kopieren' ? 'folk.dialogs.copy.title' : 'folk.dialogs.move.title', { count: ids.length })} onClose={zu}>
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
        <p className="text-xs text-mist-500">{t(art === 'kopieren' ? 'folk.dialogs.copy.devicesHint' : 'folk.dialogs.move.devicesHint')}</p>
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.cancel')}</button>
        <button
          type="button"
          className="nn-btn nn-btn-accent"
          disabled={!ziel || laeuft}
          data-testid="move-go"
          onClick={async () => {
            // Copying takes every contact (the server skips those already there); moving only those the account may change.
            const welche = art === 'kopieren' ? ids : ids.filter((id) => !nurLesen(id))
            if (!welche.length) return
            setLaeuft(true)
            const r = art === 'kopieren' ? await kopieren(welche, ziel) : await verschieben(welche, ziel)
            setLaeuft(false)
            if (r === undefined) return
            zu()
            fertig()
            notiz(fertigText(art, 'copied' in r ? r.copied : r.moved, buch(ziel)?.name ?? ''))
          }}
        >
          {t(art === 'kopieren' ? 'folk.dialogs.copy.go' : 'folk.dialogs.move.go')}
        </button>
      </Knoepfe>
    </Dialog>
  )
}
/** Moves (or with `art` 'kopieren' copies) contacts into an address book picked in a dialog; `fertig` runs after. */
export const verschiebenDialog = (ids: string[], fertig: () => void, art: Art = 'verschieben') =>
  oeffnen((zu) => <Verschieben ids={ids} zu={zu} fertig={fertig} art={art} />)

// ---- Contacts dropped on an address book in the sidebar (N3) ------------------------------------------------------------

function Ablegen({ ids, schonDa, ziel, zu }: { ids: string[]; schonDa: number; ziel: Buch; zu: () => void }) {
  const { t } = useTranslation()
  const [laeuft, setLaeuft] = useState(false)
  const nurKopieren = ids.some(nurLesen)
  const los = async (art: Art) => {
    if (laeuft) return
    setLaeuft(true)
    const r = art === 'kopieren' ? await kopieren(ids, ziel.id) : await verschieben(ids, ziel.id)
    // A refusal shows as a notice (`tun`); the question stays for another try.
    if (r === undefined) return setLaeuft(false)
    zu()
    notiz(fertigText(art, 'copied' in r ? r.copied : r.moved, ziel.name))
  }
  return (
    <Dialog title={t('folk.dialogs.drop.title', { count: ids.length, name: ziel.name })} onClose={zu} lead={<BuchMark b={ziel} size={16} />}>
      <div className="space-y-2 text-sm text-mist-300" data-testid="drop-question">
        <p>{t(nurKopieren ? 'folk.dialogs.drop.textCopy' : 'folk.dialogs.drop.text', { count: ids.length, name: ziel.name })}</p>
        {nurKopieren && <p className="text-xs text-mist-500">{t('folk.dialogs.drop.readOnly')}</p>}
        {schonDa > 0 && <p className="text-xs text-mist-500">{t('folk.dialogs.drop.already', { count: schonDa, name: ziel.name })}</p>}
      </div>
      <Knoepfe>
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.cancel')}</button>
        <button type="button" className={'nn-btn ' + (nurKopieren ? 'nn-btn-accent' : 'nn-btn-ghost')} disabled={laeuft} onClick={() => void los('kopieren')} data-testid="drop-copy">
          {t('folk.dialogs.copy.go')}
        </button>
        {!nurKopieren && (
          <button type="button" className="nn-btn nn-btn-accent" disabled={laeuft} onClick={() => void los('verschieben')} data-testid="drop-move">
            {t('folk.dialogs.move.go')}
          </button>
        )}
      </Knoepfe>
    </Dialog>
  )
}

/** Contacts dropped on an address book: asked each time whether to copy or move them there. Those already in it are
 * left out (with nothing left only a notice); out of a book only read they can only be copied. A book the account may
 * not change takes nothing. */
export function kopierenOderVerschieben(ids: string[], zielBuchId: string) {
  const ziel = buch(zielBuchId)
  if (!ziel || recht(ziel) === 'lesen') return
  const bekannt = [...new Set(ids)].filter((id) => kontakt(id))
  const welche = bekannt.filter((id) => kontakt(id)!.buch !== zielBuchId)
  if (!welche.length) {
    if (bekannt.length) notiz(i18n.t('folk.dialogs.drop.allThere', { count: bekannt.length, name: ziel.name }))
    return
  }
  oeffnen((zu) => <Ablegen ids={welche} schonDa={bekannt.length - welche.length} ziel={ziel} zu={zu} />)
}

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
  // A book moved from Google: the token of the Google account instead of a password (`google.tsx`).
  googleNews: (book: string) => api<{ new: Neu[]; supplement: Ergaenzung[] }>(`/api/google/moved/${book}/news`, { method: 'POST' }),
  googlePull: (book: string, body: object) => api<{ created: number; supplemented: number; skipped: number }>(`/api/google/moved/${book}/pull`, { method: 'POST', body }),
  googleBack: (book: string, body: object) => api<{ sent: number; there: number; lists: string[] }>(`/api/google/moved/${book}/back`, { method: 'POST', body }),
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
  const [neuGoogle, setNeuGoogle] = useState(false)
  const [laeuft, setLaeuft] = useState(false)
  if (!q || !u) return null
  const zugang = { kind: art, url: u.url, user: u.konto, password: pw, href: u.href, books: welche }
  const tun = async (probe: boolean) => {
    setLaeuft(true)
    setFehler('')
    setNeuGoogle(false)
    try {
      const antwort = art === 'google' ? await umzugApi.googleBack(quelleId, { books: welche, dry_run: probe }) : await umzugApi.back({ ...zugang, dry_run: probe })
      if (probe) return setZahl(antwort)
      await laden()
      zu()
      notiz(t('folk.dialogs.back.written', { count: antwort.sent, source: name }) + (antwort.there ? ', ' + t('folk.dialogs.back.wereThere', { count: antwort.there }) : '') + '.')
    } catch (err) {
      setFehler(problemText(err))
      setNeuGoogle(neuAnmelden(err))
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
            <Button kind="primary" icon={Search} busy={laeuft} disabled={!welche.length || (art !== 'google' && !pw)} onClick={() => void tun(true)}>{t('folk.dialogs.check')}</Button>
          )}
        </>
      }
    >
      <p className="m-0">{t('folk.dialogs.back.intro', { source: name, account: u.konto })} {t(art === 'icloud' ? 'folk.dialogs.back.introIcloud' : 'folk.dialogs.back.introOther')}</p>
      {meine.map((b) => (
        <CheckboxRow key={b.id} label={b.name} hint={t('folk.dialogs.contacts', { count: zaehle({ art: 'buch', id: b.id }) })} checked={welche.includes(b.id)} onChange={(an) => waehlen(b.id, an)} />
      ))}
      {art !== 'google' && <Passwort art={art} wert={pw} setzen={(v) => { setPw(v); setZahl(null) }} />}
      {zahl && (
        <Notice tone="ok">
          {t('folk.dialogs.back.goes', { count: zahl.sent, source: name })}
          {zahl.there ? ' ' + t('folk.dialogs.back.there', { count: zahl.there }) : ''} {t('folk.dialogs.back.stays')}
        </Notice>
      )}
      <Fehler text={fehler} />
      <NeuVerbinden zeigen={neuGoogle} />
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
  const [neuGoogle, setNeuGoogle] = useState(false)
  const [laeuft, setLaeuft] = useState(false)
  if (!q || !u) return null
  const mitFehler = async (schritt: () => Promise<void>) => {
    setLaeuft(true)
    setFehler('')
    setNeuGoogle(false)
    try {
      await schritt()
    } catch (err) {
      setFehler(problemText(err))
      setNeuGoogle(neuAnmelden(err))
    } finally {
      setLaeuft(false)
    }
  }
  const nachsehen = () => mitFehler(async () => {
    const antwort = art === 'google' ? await umzugApi.googleNews(quelleId) : await umzugApi.news(quelleId, { password: pw })
    setFunde(antwort)
    setWahl(Object.fromEntries(antwort.new.map((n) => [n.uid, quelleId])))
    setErgaenzen(antwort.supplement.map((s) => s.uid))
  })
  const holen = () => mitFehler(async () => {
    const antwort = art === 'google' ? await umzugApi.googlePull(quelleId, { take: wahl, supplement: ergaenzen }) : await umzugApi.pull(quelleId, { password: pw, take: wahl, supplement: ergaenzen })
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
            <Button kind="primary" icon={Search} busy={laeuft} disabled={art !== 'google' && !pw} onClick={() => void nachsehen()}>{t('folk.dialogs.check')}</Button>
          ) : nichts ? null : (
            <Button kind="primary" icon="Download" busy={laeuft} onClick={() => void holen()}>{t('folk.dialogs.fetch.go')}</Button>
          )}
        </>
      }
    >
      {!funde ? (
        <>
          <p className="m-0">{t('folk.dialogs.fetch.intro', { source: name, account: u.konto })}</p>
          {art !== 'google' && <Passwort art={art} wert={pw} setzen={setPw} />}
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
      <NeuVerbinden zeigen={neuGoogle} />
    </Fenster>
  )
}
export const nachholenDialog = (quelleId: string) => oeffnen((zu) => <Nachholen quelleId={quelleId} zu={zu} />)

// ---- A device for the contacts account -----------------------------------------------------------------------------------


export { BookUser, Link2 }
