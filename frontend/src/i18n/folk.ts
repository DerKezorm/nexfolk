/**
 * The texts of nexfolk's own pages (contacts, address books, devices, sources), one file per part and language in
 * `i18n/folk/<part>.<language>.json`, under `folk.<part>.…`. Kept apart from `de.json`/`en.json` so that each part
 * of the pages has its texts beside it; merged into the shipped languages in `index.ts` and checked by the same tests.
 */

type Texts = Record<string, unknown>

const files = import.meta.glob<Texts>('./folk/*.json', { eager: true, import: 'default' })

function part(language: string): Texts {
  const out: Texts = {}
  for (const [path, texts] of Object.entries(files)) {
    const found = /\/([a-z]+)\.([a-z]{2})\.json$/.exec(path)
    if (found && found[2] === language) out[found[1]] = texts
  }
  return out
}

export const folkDe: Texts = { folk: part('de') }
export const folkEn: Texts = { folk: part('en') }
export const folkFr: Texts = { folk: part('fr') }
