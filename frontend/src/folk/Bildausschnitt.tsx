/**
 * "Bildausschnitt": the square of a contact's photo, for every photo (a file chosen, one from Immich, the photo the
 * contact has). The picture lies under a square window; dragging moves it, the slider, the mouse wheel and + / − make
 * it larger or smaller, the arrow keys move it in steps. The corners are dimmed: many phones show a contact round.
 * A photo from Immich starts around the face Immich found (the dialog says so), any other in the middle or where it was
 * cut last time. "Übernehmen" hands the square back; the editor keeps it until "Sichern".
 */
import { Minus, Plus, ScanFace } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '../components/Dialog'
import { ausschnittLage, gehalten, gezoomt, MIN, verschoben, type Ausschnitt, type Bildvorlage } from './ausschnitt'

/** The smallest side of the square in pixels of the picture: a photo of 512 pixels is not cut from fewer than half. */
const KLEINSTE_SEITE = 256

export function Bildausschnitt({ vorlage, onTake, onClose }: { vorlage: Bildvorlage; onTake: (ausschnitt: Ausschnitt) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const { width: breite, height: hoehe } = vorlage
  const kurz = Math.min(breite, hoehe)
  const kleinste = Math.min(1, Math.max(MIN, KLEINSTE_SEITE / kurz))
  const [a, setA] = useState<Ausschnitt>(() => gehalten(vorlage.crop, breite, hoehe))
  const fenster = useRef<HTMLDivElement>(null)
  const zug = useRef<{ x: number; y: number; id: number } | null>(null)
  const seite = a.size * kurz

  /** Screen pixels to pixels of the picture, at the window's size now. */
  const massstab = () => seite / (fenster.current?.getBoundingClientRect().width || 1)
  const zoom = (size: number) => setA((jetzt) => gezoomt(jetzt, Math.max(kleinste, size), breite, hoehe))

  const runter = (ev: PointerEvent<HTMLDivElement>) => {
    zug.current = { x: ev.clientX, y: ev.clientY, id: ev.pointerId }
    ev.currentTarget.setPointerCapture?.(ev.pointerId)
  }
  const weiter = (ev: PointerEvent<HTMLDivElement>) => {
    const z = zug.current
    if (!z || z.id !== ev.pointerId) return
    const m = massstab()
    const dx = (z.x - ev.clientX) * m
    const dy = (z.y - ev.clientY) * m
    zug.current = { ...z, x: ev.clientX, y: ev.clientY }
    setA((jetzt) => verschoben(jetzt, dx, dy, breite, hoehe))
  }
  const hoch = (ev: PointerEvent<HTMLDivElement>) => {
    if (zug.current?.id === ev.pointerId) zug.current = null
  }
  const rad = (ev: WheelEvent<HTMLDivElement>) => {
    zoom(a.size * (ev.deltaY > 0 ? 1.1 : 1 / 1.1))
  }
  const taste = (ev: KeyboardEvent<HTMLDivElement>) => {
    const schritt = seite * 0.04
    const wege: Record<string, [number, number]> = { ArrowLeft: [-schritt, 0], ArrowRight: [schritt, 0], ArrowUp: [0, -schritt], ArrowDown: [0, schritt] }
    if (wege[ev.key]) {
      ev.preventDefault()
      const [dx, dy] = wege[ev.key]
      setA((jetzt) => verschoben(jetzt, dx, dy, breite, hoehe))
    } else if (ev.key === '+' || ev.key === '=') {
      ev.preventDefault()
      zoom(a.size / 1.1)
    } else if (ev.key === '-') {
      ev.preventDefault()
      zoom(a.size * 1.1)
    }
  }

  // The picture under the window: as large as the square is to the window, moved so that the square fills it.
  const bild = ausschnittLage(a, breite, hoehe)
  // The slider runs from the whole picture (left) to the closest (right).
  const regler = Math.round(((1 - a.size) / Math.max(0.0001, 1 - kleinste)) * 100)

  return (
    <Dialog title={t('folk.editor.crop.title')} onClose={onClose}>
      <div className="space-y-4" data-testid="bildausschnitt">
        <p className="text-sm text-mist-400">{t('folk.editor.crop.hint')}</p>
        {vorlage.face && (
          <p className="flex items-start gap-2 text-xs text-mist-400" data-testid="bildausschnitt-gesicht">
            <ScanFace className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {t('folk.editor.crop.face')}
          </p>
        )}
        <div
          ref={fenster}
          role="img"
          tabIndex={0}
          aria-label={t('folk.editor.crop.window')}
          aria-describedby="bildausschnitt-tasten"
          className="relative mx-auto aspect-square w-full max-w-72 cursor-grab touch-none overflow-hidden rounded-[12px] bg-ink-900 outline-none select-none focus-visible:ring-2 focus-visible:ring-[var(--color-accent-500)] active:cursor-grabbing"
          onPointerDown={runter}
          onPointerMove={weiter}
          onPointerUp={hoch}
          onPointerCancel={hoch}
          onWheel={rad}
          onKeyDown={taste}
          data-testid="bildausschnitt-fenster"
        >
          <img src={vorlage.picture} alt="" draggable={false} className="pointer-events-none absolute max-w-none" style={bild} data-testid="bildausschnitt-bild" />
          <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full shadow-[0_0_0_999px_rgba(0,0,0,0.38)] ring-1 ring-white/70" />
        </div>
        <span id="bildausschnitt-tasten" className="sr-only">{t('folk.editor.crop.keys')}</span>
        <div className="flex items-center gap-2">
          <button type="button" className="nn-btn nn-btn-ghost px-2" aria-label={t('folk.editor.crop.smaller')} onClick={() => zoom(a.size * 1.15)} disabled={a.size >= 1}>
            <Minus className="h-4 w-4" aria-hidden />
          </button>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={regler}
            disabled={kleinste >= 1}
            onChange={(ev) => zoom(1 - (Number(ev.target.value) / 100) * (1 - kleinste))}
            aria-label={t('folk.editor.crop.zoom')}
            className="min-w-0 flex-1 accent-[var(--color-accent-500)]"
            data-testid="bildausschnitt-regler"
          />
          <button type="button" className="nn-btn nn-btn-ghost px-2" aria-label={t('folk.editor.crop.larger')} onClick={() => zoom(a.size / 1.15)} disabled={a.size <= kleinste}>
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <p className="text-xs text-mist-500">{t('folk.editor.crop.round')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="nn-btn nn-btn-ghost" onClick={onClose}>{t('folk.editor.cancel')}</button>
          <button type="button" className="nn-btn nn-btn-accent" onClick={() => onTake(a)} data-testid="bildausschnitt-nehmen">{t('folk.editor.crop.take')}</button>
        </div>
      </div>
    </Dialog>
  )
}

/** The bytes of a `data:` address, as a picture to send. */
export function alsBlob(adresse: string): Blob {
  const [kopf, daten = ''] = adresse.split(',', 2)
  const art = /^data:([^;,]+)/.exec(kopf)?.[1] ?? 'image/jpeg'
  const roh = atob(daten)
  const bytes = new Uint8Array(roh.length)
  for (let i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i)
  return new Blob([bytes], { type: art })
}
