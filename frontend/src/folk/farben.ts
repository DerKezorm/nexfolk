/**
 * The colors of address books and labels, as nexnotes has them for its folders (`folders/palette.ts`): twelve fixed
 * ones, and any own one as `#rrggbb`, chosen in the kit's `ColorField` (ui 1.6.0). The server keeps a hex value for each, as before; a fixed color is its hex, so a
 * book of before with a color of its own (`#8a4f7d`) simply shows that as an own color.
 */
import type { TFunction } from 'i18next'

import { hexOf, readableColor } from '../lib/color'
import { prefKey } from '../lib/devicePref'
import type { ColorChoice } from '../vendor/nexui'

export type FesteFarbe = { key: string; hex: string }

// The texts are `folk.dialogs.look.colors.<key>`.
export const FARBEN: FesteFarbe[] = [
  { key: 'honey', hex: '#f2c14e' },
  { key: 'orange', hex: '#fb923c' },
  { key: 'red', hex: '#fb7185' },
  { key: 'berry', hex: '#e36fd8' },
  { key: 'violet', hex: '#a78bfa' },
  { key: 'blue', hex: '#60a5fa' },
  { key: 'sky', hex: '#38bdf8' },
  { key: 'teal', hex: '#2dd4bf' },
  { key: 'green', hex: '#4ade80' },
  { key: 'lime', hex: '#a3e635' },
  { key: 'gray', hex: '#9a9aa8' },
  { key: 'silver', hex: '#d4d4d8' },
]

const FEST = new Set(FARBEN.map((f) => f.hex))

/** Whether `hex` is one of the twelve fixed colors. */
export const istFest = (hex: string) => FEST.has(hexOf(hex) ?? '')

/** What a new address book and a new label start with. */
export const BUCH_FARBE = '#4ade80'
export const ETIKETT_FARBE = '#f2c14e'

/** A stored color as a symbol shows it: a fixed one as it is, an own one made to read on light and dark pages alike
 * (as nexnotes draws its folders); something that is no color in the dimmed text color. */
export function farbeZeigen(farbe: string): string {
  const hex = hexOf(farbe)
  if (!hex || !farbe.trim().startsWith('#')) return 'var(--color-mist-500)'
  return FEST.has(hex) ? hex : readableColor(hex)
}

/** The twelve as the fixed colors of the kit's `ColorField`, named in the page's language. Books and labels always
 * keep a color, so there is no "no color"; a fixed color is stored as its hex, as before. */
export function farbWahl(t: TFunction): ColorChoice[] {
  return FARBEN.map((f) => ({ value: f.hex, fill: f.hex, label: t(`folk.dialogs.look.colors.${f.key}`) }))
}

/** Where this browser keeps the own colors used last, per account: where nexfolk kept them before ui 1.6.0
 *  (`lib/devicePref`, `nexfolk.colors.<account>`, 0 before the account is known), so none is lost. */
export function zuletztFarben(account: number | null): string {
  return prefKey('colors', account ?? 0)
}
