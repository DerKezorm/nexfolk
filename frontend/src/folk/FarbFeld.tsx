/**
 * The color of an address book or a label, as nexnotes' color field of a folder (`folders/ColorField.tsx`): the twelve
 * fixed colors, the own colors used last on this device, and any other through the system's color picker or as
 * `#rrggbb`. Books and labels always keep a color, so there is no "no color". The chosen one carries a check mark in
 * black or white, whichever reads on it; an own color chosen before (also one of a book of before) shows among the own
 * ones, marked.
 */
import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { hexOf, inkOn } from '../lib/color'
import { useDevicePref } from '../lib/devicePref'
import { FARBEN, istFest } from './farben'

/** How many own colors the device keeps at hand. */
const ZULETZT = 6

function zuletztLesen(raw: string | null): string[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(list) ? list.map((item) => hexOf(String(item))).filter((item): item is string => item !== null).slice(0, ZULETZT) : []
  } catch {
    return []
  }
}

function Feld({ hex, label, gewaehlt, waehlen }: { hex: string; label: string; gewaehlt: boolean; waehlen: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={gewaehlt}
      title={label}
      onClick={waehlen}
      className={
        'flex h-8 items-center justify-center rounded-lg outline-offset-2 focus-visible:outline-2 focus-visible:outline-accent-500 ' +
        (gewaehlt ? 'ring-2 ring-mist-100 ring-offset-2 ring-offset-ink-850' : 'border border-ink-600')
      }
      style={{ background: hex }}
      data-color={hex}
    >
      {gewaehlt && <Check aria-hidden className="h-4 w-4" strokeWidth={3} style={{ color: inkOn(hex) }} data-testid="color-chosen" />}
    </button>
  )
}

export function FarbFeld({ wert, onChange }: { wert: string; onChange: (farbe: string) => void }) {
  const { t } = useTranslation()
  const [zuletztRoh, setZuletzt] = useDevicePref('colors', (raw) => raw)
  const zuletzt = zuletztLesen(zuletztRoh)
  const jetzt = hexOf(wert)
  const eigen = jetzt && !istFest(jetzt) ? jetzt : null
  // The own color chosen now stands first among the own ones, also before it was ever taken on this device.
  const eigene = eigen && !zuletzt.includes(eigen) ? [eigen, ...zuletzt].slice(0, ZULETZT) : zuletzt
  const [entwurf, setEntwurf] = useState(eigen ?? '')
  const [falsch, setFalsch] = useState(false)
  const waehler = useRef<HTMLInputElement>(null)

  useEffect(() => setEntwurf(eigen ?? ''), [eigen])

  /** An own color is chosen: it goes first in the row of recent ones. */
  const eigeneNehmen = (hex: string) => {
    setFalsch(false)
    setZuletzt(JSON.stringify([hex, ...zuletzt.filter((item) => item !== hex)].slice(0, ZULETZT)))
    onChange(hex)
  }

  // The system's picker reports every move while it is open ("input") and the result when it closes ("change"): the
  // field follows the moves, the choice is the result.
  useEffect(() => {
    const input = waehler.current
    if (!input) return
    const fertig = () => {
      const hex = hexOf(input.value)
      if (hex) eigeneNehmen(hex)
    }
    input.addEventListener('change', fertig)
    return () => input.removeEventListener('change', fertig)
  })

  const getippt = () => {
    if (!entwurf.trim()) return
    const hex = hexOf(entwurf)
    if (hex) eigeneNehmen(hex)
    else setFalsch(true)
  }

  return (
    <fieldset>
      <legend className="mb-2 text-xs font-semibold tracking-wide text-mist-500 uppercase">{t('folk.dialogs.color')}</legend>
      <div className="grid grid-cols-6 gap-2">
        {FARBEN.map((f) => (
          <Feld key={f.key} hex={f.hex} label={t(`folk.dialogs.look.colors.${f.key}`)} gewaehlt={jetzt === f.hex} waehlen={() => onChange(f.hex)} />
        ))}
        {eigene.map((hex) => (
          <Feld key={hex} hex={hex} label={t('folk.dialogs.look.ownColor', { hex })} gewaehlt={jetzt === hex} waehlen={() => eigeneNehmen(hex)} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm text-mist-300">
          <input
            ref={waehler}
            type="color"
            value={eigen ?? '#7a8890'}
            aria-label={t('folk.dialogs.look.pickColor')}
            onChange={(event) => setEntwurf(event.target.value)}
            className="h-8 w-10 cursor-pointer rounded-lg border border-ink-600 bg-transparent p-0.5"
            data-testid="color-picker"
          />
          {t('folk.dialogs.look.custom')}
        </label>
        <input
          value={entwurf}
          onChange={(event) => {
            setEntwurf(event.target.value)
            setFalsch(false)
          }}
          onBlur={getippt}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            getippt()
          }}
          placeholder="#rrggbb"
          aria-label={t('folk.dialogs.look.hex')}
          aria-invalid={falsch || undefined}
          aria-describedby={falsch ? 'color-hex-wrong' : undefined}
          maxLength={7}
          spellCheck={false}
          className="nn-field w-28 font-mono"
          data-testid="color-hex"
        />
      </div>
      {falsch && (
        <p id="color-hex-wrong" role="alert" className="mt-1 text-xs text-bad-500">
          {t('folk.dialogs.look.hexWrong')}
        </p>
      )}
    </fieldset>
  )
}
