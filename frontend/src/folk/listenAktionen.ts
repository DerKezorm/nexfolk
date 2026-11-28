/**
 * The way from the contact list (its context menu and selection bar) to the dialogs "In Liste kopieren …" and "In Liste
 * verschieben …", which the sidebar's part of 0.2.0 builds. The list only calls these two; when both parts meet, only
 * this file changes.
 *
 * PLACEHOLDER until then: today's `verschiebenDialog(ids, fertig)` only moves. Once it is
 * `verschiebenDialog(ids, fertig, art: 'verschieben' | 'kopieren')`, pass `art` on and set `KOPIEREN_DA` to true.
 */
import { verschiebenDialog } from './dialogs'

/** Whether "In Liste kopieren …" can be offered. PLACEHOLDER: false until the sidebar's dialog knows how to copy. */
export const KOPIEREN_DA = false

/** Opens the choice of an address book for `ids`; `fertig` runs once they were moved or copied. */
export function inListe(ids: string[], fertig: () => void, art: 'verschieben' | 'kopieren') {
  // PLACEHOLDER: `verschiebenDialog(ids, fertig, art)` once the dialog takes the kind.
  if (art === 'verschieben') verschiebenDialog(ids, fertig)
}
