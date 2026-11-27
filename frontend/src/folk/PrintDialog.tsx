/** "Print address labels": a book, a label or the chosen contacts on a sheet of labels, as a PDF from the server. The
 * preview is the server's too, so it shows exactly the labels the PDF will have. */
import i18n from 'i18next'
import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Check } from '../components/Check'
import { Dialog } from '../components/Dialog'
import { problemText } from '../lib/errors'
import { saveAsFile } from '../pages/settings/actions'
import { Fehler } from './fenster'
import { oeffnen } from './host'
import { labelsBody, labelsFileName, labelsPdf, labelsPreview, millimetres, type LabelChoice, type LabelPreview } from './printLabels'
import { etiketten, meineBuecher } from './store'

function Feld({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="font-medium text-mist-100">{label}</span>
      <div className="mt-1">{children}</div>
    </label>
  )
}

const DEFAULT_SHEET = '3422'

export function Druck({ start, zu }: { start: LabelChoice; zu: () => void }) {
  const { t } = useTranslation()
  const quellen: { wert: string; name: string; datei?: string; wahl: LabelChoice }[] = [
    ...(start.art === 'auswahl' ? [{ wert: 'auswahl', name: t('folk.print.selection', { count: start.ids.length }), wahl: start }] : []),
    ...meineBuecher().map((b) => ({ wert: 'b:' + b.id, name: t('folk.dialogs.print.bookOption', { name: b.name }), datei: b.name, wahl: { art: 'buch', id: b.id } as LabelChoice })),
    ...etiketten().map((e) => ({ wert: 'e:' + e.id, name: t('folk.dialogs.print.labelOption', { name: e.name }), datei: e.name, wahl: { art: 'etikett', id: e.id } as LabelChoice })),
  ]
  const startWert = start.art === 'buch' ? 'b:' + start.id : start.art === 'etikett' ? 'e:' + start.id : 'auswahl'
  const [wert, setWert] = useState(quellen.some((q) => q.wert === startWert) ? startWert : quellen[0]?.wert)
  const [bogen, setBogen] = useState(DEFAULT_SHEET)
  const [haushalt, setHaushalt] = useState(true)
  /** The first free label of a sheet begun before (1: a new sheet). */
  const [erstes, setErstes] = useState(1)
  const [antwort, setAntwort] = useState<{ fuer: string; a: LabelPreview } | null>(null)
  const [fehler, setFehler] = useState('')
  const [laedt, setLaedt] = useState(false)
  const quelle = quellen.find((q) => q.wert === wert)
  const body = quelle ? labelsBody(quelle.wahl, bogen, haushalt, i18n.language, erstes) : null
  const schluessel = JSON.stringify(body)

  useEffect(() => {
    if (!body) return
    let aktiv = true
    setFehler('')
    labelsPreview(body)
      .then((a) => aktiv && setAntwort({ fuer: schluessel, a }))
      .catch((e: unknown) => aktiv && setFehler(problemText(e)))
    return () => {
      aktiv = false
    }
    // The body is rebuilt on every render; its text says when it changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schluessel])

  const bogenListe = antwort?.a.sheets ?? []
  const bg = bogenListe.find((s) => s.id === bogen)
  // Only the answer to what is chosen now; while the next one is on its way, the dialog says so.
  const aktuell = antwort?.fuer === schluessel ? antwort.a : null
  const laden = async () => {
    if (!body || !quelle) return
    setLaedt(true)
    setFehler('')
    try {
      saveAsFile(labelsFileName(quelle.datei), await labelsPdf(body))
    } catch (e) {
      setFehler(problemText(e))
    } finally {
      setLaedt(false)
    }
  }

  return (
    <Dialog title={t('folk.dialogs.print.title')} onClose={zu} wide>
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <Feld label={t('folk.dialogs.print.for')}><select className="nn-field" value={wert} onChange={(e) => setWert(e.target.value)}>{quellen.map((q) => <option key={q.wert} value={q.wert}>{q.name}</option>)}</select></Feld>
          <Feld label={t('folk.dialogs.print.sheet')}>
            <select
              className="nn-field"
              value={bogen}
              disabled={!antwort}
              onChange={(e) => {
                setBogen(e.target.value)
                // A smaller sheet: the first free label stays on it.
                const neu = bogenListe.find((s) => s.id === e.target.value)
                if (neu && erstes > neu.per_sheet) setErstes(1)
              }}
            >
              {bogenListe.map((s) => (
                <option key={s.id} value={s.id}>{t('folk.print.sheetOption', { name: s.name, width: millimetres(s.width, i18n.language), height: millimetres(s.height, i18n.language), number: s.per_sheet })}</option>
              ))}
            </select>
          </Feld>
        </div>
        <Feld label={t('folk.print.start')}>
          <div className="flex items-center gap-3">
            <input
              className="nn-field w-24"
              type="number"
              min={1}
              max={bg?.per_sheet ?? 1}
              value={erstes}
              aria-label={t('folk.print.start')}
              onChange={(e) => setErstes(Math.min(Math.max(1, Math.round(Number(e.target.value)) || 1), bg?.per_sheet ?? 1))}
            />
            <span className="text-xs text-mist-500">{t('folk.print.startHint')}</span>
          </div>
        </Feld>
        <label className="flex items-center justify-between gap-4 rounded-[12px] border border-ink-700 bg-ink-900 px-4 py-3">
          <span><span className="font-medium text-mist-100">{t('folk.dialogs.print.household')}</span><span className="block text-xs text-mist-500">{t('folk.dialogs.print.householdHint')}</span></span>
          <Check checked={haushalt} onChange={setHaushalt} aria-label={t('folk.dialogs.print.household')} />
        </label>
        <Fehler text={fehler} />
        {aktuell && bg ? (
          <>
            <p className="text-xs text-mist-500" data-testid="print-count">
              {t('folk.dialogs.print.labels', { count: aktuell.labels.length })} {t('folk.dialogs.print.onSheets', { count: Math.max(1, aktuell.pages) })}
              {aktuell.without_address ? ` · ${t('folk.dialogs.print.withoutAddress', { count: aktuell.without_address })}` : ''}
            </p>
            <div className="grid max-h-80 gap-1 overflow-y-auto rounded-[9px] border border-ink-700 bg-white p-2.5" style={{ gridTemplateColumns: `repeat(${bg.columns}, minmax(0, 1fr))` }}>
              {Array.from({ length: Math.min(erstes - 1, bg.per_sheet) }, (_, i) => (
                <div key={`frei-${i}`} data-testid="print-used" aria-hidden className="min-h-14 rounded border border-dashed border-[#d6ccd3] bg-[#f1edf0]" />
              ))}
              {aktuell.labels.slice(0, Math.max(0, bg.per_sheet - (erstes - 1))).map((e, i) => (
                <div key={i} className="min-h-14 rounded border border-dashed border-[#d6ccd3] px-2 py-1.5 text-[11px] leading-snug text-[#1a1418]">
                  {e.lines.map((zeile, n) => (n < e.name_lines ? <strong key={n} className="block">{zeile}</strong> : <span key={n} className="block">{zeile}</span>))}
                </div>
              ))}
            </div>
          </>
        ) : (
          !fehler && <p className="text-xs text-mist-500">{t('folk.print.loading')}</p>
        )}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
        <button type="button" className="nn-btn nn-btn-ghost" onClick={zu}>{t('common.close')}</button>
        <button type="button" className="nn-btn nn-btn-accent" disabled={!aktuell?.labels.length || laedt} onClick={() => void laden()}>{t('folk.dialogs.print.pdf')}</button>
      </div>
    </Dialog>
  )
}

/** Opens the dialog for a book, a label or the contacts chosen in the list. */
export const etikettenDruck = (wahl: LabelChoice) => oeffnen((zu) => <Druck start={wahl} zu={zu} />)
