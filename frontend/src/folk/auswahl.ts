/**
 * The selection of the contact list (Befund N5): it only ever holds what the list shows right now. A label taken off,
 * a move, a deletion, another filter or a load from the server (also another account's change) takes contacts out of
 * the view; the selection shrinks with them, so every action of the selection bar and of the context menu acts on
 * visible contacts only, never on 46 that are no longer there.
 */
import { useState } from 'react'

/** The kind of data a dragged row carries: the ids of the contacts as JSON (the sidebar's books take it). */
export const ZIEH_TYP = 'application/x-nexfolk-contacts'

/** The ticked ids among the contacts shown, in the order they are shown; `null` while nothing is being selected. */
export function sichtbareAuswahl(auswahl: readonly string[] | null, gezeigt: readonly { id: string }[]): string[] | null {
  if (!auswahl) return null
  const an = new Set(auswahl)
  return gezeigt.filter((k) => an.has(k.id)).map((k) => k.id)
}

/**
 * The selection of a list of `gezeigt`: the ticked ids that are shown (`null` while not selecting), and how to set it.
 * What leaves the view is dropped from the kept state as well, so it does not come back ticked when it returns.
 */
export function useAuswahl(gezeigt: readonly { id: string }[]) {
  const [gemerkt, setGemerkt] = useState<string[] | null>(null)
  const auswahl = sichtbareAuswahl(gemerkt, gezeigt)
  // Adjusting state while rendering (React's own pattern): the next render already has the shorter selection.
  if (gemerkt && auswahl && auswahl.length !== gemerkt.length) setGemerkt(auswahl)
  return [auswahl, setGemerkt] as const
}

/** What a dragged row takes along: the whole selection when the row is part of it, else that contact alone. */
export const zugIds = (id: string, auswahl: readonly string[] | null): string[] => (auswahl?.includes(id) ? [...auswahl] : [id])

/** The start of dragging contacts (desktop only): their ids for the sidebar's books, copy or move, a small picture
 * that says how many. */
export function ziehenBeginnen(e: React.DragEvent, ids: string[], text: string) {
  e.dataTransfer.setData(ZIEH_TYP, JSON.stringify(ids))
  e.dataTransfer.effectAllowed = 'copyMove'
  if (typeof e.dataTransfer.setDragImage !== 'function') return
  const bild = document.createElement('div')
  bild.textContent = text
  bild.className = 'fixed -top-24 left-0 rounded-lg border border-ink-700 bg-ink-850 px-2.5 py-1 text-[13px] font-semibold text-mist-100'
  document.body.append(bild)
  e.dataTransfer.setDragImage(bild, -8, -8)
  // The browser takes its picture at once; the element is not needed after that.
  setTimeout(() => bild.remove(), 0)
}
