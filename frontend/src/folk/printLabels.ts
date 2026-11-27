/**
 * Address labels: what the dialog asks the server for. The server decides what goes on each label (households,
 * which address, the country) and makes the PDF, so the preview shows exactly what will be printed.
 */
import i18n from 'i18next'

import { api } from '../api/client'

/** Which contacts: a book, one of the own labels, or the contacts chosen in the list. */
export type LabelChoice = { art: 'buch'; id: string } | { art: 'etikett'; id: string } | { art: 'auswahl'; ids: string[] }

export type LabelSheet = { id: string; name: string; width: number; height: number; columns: number; per_sheet: number }
export type LabelPreview = {
  sheet: string
  sheets: LabelSheet[]
  labels: { lines: string[]; name_lines: number }[]
  pages: number
  start?: number
  without_address: number
}

/** `start`: the first free label of a sheet begun before, counted from 1 along the rows. */
export function labelsBody(choice: LabelChoice, sheet: string, household: boolean, language = i18n.language, start = 1) {
  const which = choice.art === 'buch' ? { book: choice.id } : choice.art === 'etikett' ? { label: choice.id } : { contacts: choice.ids }
  return { ...which, sheet, household, language: language || '', start }
}

export const labelsPreview = (body: ReturnType<typeof labelsBody>) => api<LabelPreview>('/api/address-labels', { method: 'POST', body })
export const labelsPdf = (body: ReturnType<typeof labelsBody>) => api<Blob>('/api/address-labels/pdf', { method: 'POST', body, blob: true })

/** The name of the downloaded file: "Adressetiketten Familie.pdf"; without the characters a file system refuses. */
export function labelsFileName(name: string | undefined): string {
  const clean = (name ?? '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').replace(/\s+/g, ' ').trim()
  return `${clean ? i18n.t('folk.print.fileName', { name: clean }) : i18n.t('folk.print.fileNameAll')}.pdf`
}

/** A measurement of a sheet in the page's language ("99,1" in German). */
export function millimetres(value: number, language = i18n.language): string {
  try {
    return new Intl.NumberFormat(language || 'en').format(value)
  } catch {
    return String(value)
  }
}
