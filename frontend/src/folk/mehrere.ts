/**
 * What the contact list does with one or several contacts at once (context menu, selection bar, "Bearbeiten" for
 * several): write a mail, save them as a vCard file, change company, department, position, labels and address book
 * of all of them. Every action answers an explicit value, so a dialog can tell success (and close) from a refusal.
 */
import i18n from 'i18next'

import { problemText } from '../lib/errors'
import { saveAsFile } from '../pages/settings/actions'
import { folkApi } from './api'
import type { Kontakt } from './data'
import { notiz } from './host'
import { buch, kontakt, laden, recht } from './store'

const gefunden = (ids: readonly string[]) => ids.map(kontakt).filter((k): k is Kontakt => Boolean(k))
/** Whether the account may change the card itself (an address book it may write into). */
export const schreibbar = (k: Kontakt) => recht(buch(k.buch)) !== 'lesen'
export const schreibbareIds = (ids: readonly string[]) => gefunden(ids).filter(schreibbar).map((k) => k.id)

/** The first mail address of each contact that has one, in the given order. */
export const mailAdressen = (ids: readonly string[]) =>
  gefunden(ids)
    .map((k) => k.mail.find((m) => m.adr.trim())?.adr.trim() ?? '')
    .filter(Boolean)

/** One mail to all of them: `mailto:` with the addresses separated by commas (RFC 6068), `@` left readable. */
export function mailtoVon(ids: readonly string[]): string {
  const adressen = mailAdressen(ids)
  return adressen.length ? 'mailto:' + adressen.map((a) => encodeURIComponent(a).replace(/%40/g, '@')).join(',') : ''
}

/** The contacts as a vCard file: one from its own address, several in one file from the server. */
export async function exportieren(ids: readonly string[]): Promise<boolean> {
  if (!ids.length) return false
  if (ids.length === 1) {
    window.location.assign(`/api/contacts/${encodeURIComponent(ids[0])}/vcard`)
    return true
  }
  try {
    saveAsFile(i18n.t('folk.menu.exportFile'), await folkApi.exportVcf([...ids]))
    return true
  } catch (fehler) {
    notiz(problemText(fehler))
    return false
  }
}

/** What "Bearbeiten" for several changes: filled text fields, labels to give (true) or take (false), a book to move to. */
export type Aenderung = { firma?: string; abteilung?: string; position?: string; etiketten: Record<string, boolean>; buch?: string }
export type Ergebnis = { geaendert: number; uebersprungen: number }

/** Whether `a` changes anything at all. */
export const aendertEtwas = (a: Aenderung) => Boolean(a.firma || a.abteilung || a.position || a.buch || Object.keys(a.etiketten).length)

/**
 * Changes all of `ids` at once: the text fields in one request (`/api/contacts/bulk`, only what is filled), each
 * label given or taken (`/api/contacts/label`, the account's own, allowed in every book), the move into another book
 * (only the contacts the account may change), then one load. Answers how many changed and how many were skipped
 * because they may only be read; a refusal shows as a notice and answers nothing.
 */
export async function massenAendern(ids: readonly string[], a: Aenderung): Promise<Ergebnis | undefined> {
  const alle = [...ids]
  const darf = schreibbareIds(alle)
  const felder = { ...(a.firma ? { org: a.firma } : {}), ...(a.abteilung ? { department: a.abteilung } : {}), ...(a.position ? { title: a.position } : {}) }
  try {
    let karte: { changed: number; skipped: number } | null = null
    if (Object.keys(felder).length) karte = await folkApi.bulk({ ids: alle, ...felder })
    for (const [id, an] of Object.entries(a.etiketten)) await folkApi.label(alle, id, an)
    if (a.buch && darf.length) await folkApi.move(darf, a.buch)
    await laden()
    const aufKarte = Boolean(karte) || Boolean(a.buch)
    const uebersprungen = aufKarte ? (karte?.skipped ?? alle.length - darf.length) : 0
    const geaendert = Object.keys(a.etiketten).length ? alle.length : (karte?.changed ?? darf.length)
    return { geaendert, uebersprungen }
  } catch (fehler) {
    notiz(problemText(fehler))
    await laden().catch(() => undefined)
    return undefined
  }
}
