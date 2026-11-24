/** One dialog and one short notice at a time, over every page of the shell (registered in `SHELL_PARTS`). */
import { useSyncExternalStore, type ReactNode } from 'react'

type Zustand = { dialog: ((close: () => void) => ReactNode) | null; notiz: string | null; version: number }
const z: Zustand = { dialog: null, notiz: null, version: 0 }
const hoerer = new Set<() => void>()
const melden = () => {
  z.version++
  hoerer.forEach((h) => h())
}
let notizZeit: ReturnType<typeof setTimeout> | undefined

export function oeffnen(dialog: (close: () => void) => ReactNode) {
  z.dialog = dialog
  melden()
}
export function schliessen() {
  z.dialog = null
  melden()
}
export function notiz(text: string) {
  z.notiz = text
  melden()
  clearTimeout(notizZeit)
  notizZeit = setTimeout(() => {
    z.notiz = null
    melden()
  }, 3600)
}

export function Host() {
  useSyncExternalStore(
    (h) => {
      hoerer.add(h)
      return () => hoerer.delete(h)
    },
    () => z.version,
  )
  return (
    <>
      {z.dialog?.(schliessen)}
      {z.notiz && (
        <div role="status" className="fixed bottom-6 left-1/2 z-[70] max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[12px] border border-ink-700 bg-ink-850 px-4 py-2.5 text-sm text-mist-100 shadow-xl shadow-black/30">
          {z.notiz}
        </div>
      )}
    </>
  )
}
