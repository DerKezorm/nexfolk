/**
 * The frame's texts spoken for nexfolk: the places where the frame talks of notes (column widths, the line of the about
 * page). Laid over the shipped texts once, before the first render. The areas of the settings and their cards speak
 * with nexfolk's own words in `i18n/*.json` and the words of the ui kit and the shared modules.
 */
import i18n from 'i18next'

function deepReplace(node: unknown): unknown {
  if (typeof node === 'string') return node.replace(/nexfolk/g, 'nexfolk').replace(/NEXFOLK/g, 'NEXFOLK')
  if (Array.isArray(node)) return node.map(deepReplace)
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, deepReplace(v)]))
  return node
}

const de = {
  columns: { list: 'Breite der Kontaktliste' },
}

const en = {
  columns: { list: 'Width of the contact list' },
}

/** In the frame's own sections "Notizen" become "Kontakte"; the few sentences where that is not enough are set below. */
function kontakteStattNotizen(node: unknown): unknown {
  if (typeof node === 'string') return node.replace(/\{\{count\}\} Notiz\b/g, '{{count}} Kontakt').replace(/Notizen/g, 'Kontakte').replace(/notes/g, 'contacts')
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, kontakteStattNotizen(v)]))
  return node
}
const RAHMEN = ['about', 'accounts', 'me', 'server', 'setup', 'session']

const deSaetze = {
  about: { subtitle: 'Kontakte für Familien und kleine Gruppen, selbst gehostet.' },
}

for (const [lang, patch] of [['de', de], ['en', en]] as const) {
  const current = deepReplace(i18n.getResourceBundle(lang, 'translation')) as Record<string, unknown>
  for (const teil of RAHMEN) if (current[teil]) current[teil] = kontakteStattNotizen(current[teil])
  i18n.addResourceBundle(lang, 'translation', current, true, true)
  i18n.addResourceBundle(lang, 'translation', patch, true, true)
  if (lang === 'de') i18n.addResourceBundle(lang, 'translation', deSaetze, true, true)
}
