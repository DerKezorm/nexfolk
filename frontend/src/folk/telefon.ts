/**
 * Telephone numbers shown one way (Befund 1): whatever form a number came in ("+4917624584446", "0163 6178038",
 * "+49 163 6178038"), the page shows it international and grouped the way the country writes it ("+49 176 24584446").
 * The card keeps the number as it was typed or came from the phone; only the display changes. A number without a
 * country code counts as one of the region of the browser (Germany when it names none); one that cannot be read as a
 * number stays as it is.
 */
import { parsePhoneNumberFromString, type CountryCode, type PhoneNumber } from 'libphonenumber-js/min'

/** The region numbers without a country code belong to: the first of the browser's languages that names one. */
export function standardRegion(sprachen: readonly string[] = typeof navigator === 'undefined' ? [] : navigator.languages ?? [navigator.language]): CountryCode {
  for (const sprache of sprachen) {
    const region = sprache?.split('-')[1]
    if (region && /^[A-Za-z]{2}$/.test(region)) return region.toUpperCase() as CountryCode
  }
  return 'DE'
}

function lesen(nr: string, region: CountryCode): PhoneNumber | undefined {
  const roh = nr.trim()
  if (!roh) return undefined
  // "0049 …" is the same as "+49 …".
  const zahl = parsePhoneNumberFromString(roh.replace(/^00(?=[1-9])/, '+'), region)
  return zahl && zahl.isPossible() ? zahl : undefined
}

/** The number as the page shows it: international, grouped; or as it is when it is no number. */
export function telefonText(nr: string, region: CountryCode = standardRegion()): string {
  const zahl = lesen(nr, region)
  if (!zahl) return nr.trim()
  return zahl.formatInternational()
}

/** The number for a `tel:` link: E.164 when it can be read, else its digits and plus. */
export function telefonLink(nr: string, region: CountryCode = standardRegion()): string {
  return lesen(nr, region)?.number ?? nr.replace(/[^\d+]/g, '')
}
