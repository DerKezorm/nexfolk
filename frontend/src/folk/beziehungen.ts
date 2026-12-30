/**
 * The kinds of relation nexfolk knows and the other side of each, the same table as the server's
 * (`backend/app/assets/relations.json`, kept equal by `tests/test_relations.py`). A kind says what the other person
 * is to this contact: on Herbert, "Ehefrau – Ruth" means Ruth is Herbert's wife. When saved, the server writes the
 * other side on Ruth ("Ehemann – Herbert", or "Ehepartner" while Herbert's gender is not known); the page only shows
 * beforehand what that will be.
 */
import TABELLE from './beziehungen.json'
import type { Bez, Kontakt } from './data'

type Sprache = 'de' | 'en' | 'fr'
type Geschlecht = 'm' | 'f' | null
type Rolle = { other: string; also?: string[]; de: string[]; en: string[]; fr: string[] }
const ROLLEN = TABELLE.roles as Record<string, Rolle>
const SPRACHEN: Sprache[] = ['de', 'en', 'fr']
const GESCHLECHTER = ['m', 'f', 'n'] as const

export const schluessel = (wort: string) => wort.split(/\s+/).filter(Boolean).join(' ').toLocaleLowerCase('de')

const WOERTER = new Map<string, Partial<Record<Sprache, [string, Geschlecht]>>>()
for (const [rolle, e] of Object.entries(ROLLEN)) {
  for (const sp of SPRACHEN) {
    e[sp].forEach((wort) => {
      const g = new Set(GESCHLECHTER.filter((_, i) => e[sp][i] === wort))
      const geschlecht: Geschlecht = g.size === 1 && !g.has('n') ? ([...g][0] as 'm' | 'f') : null
      const eintrag = WOERTER.get(schluessel(wort)) ?? {}
      eintrag[sp] ??= [rolle, geschlecht]
      WOERTER.set(schluessel(wort), eintrag)
    })
  }
}
for (const [sp, aliase] of Object.entries(TABELLE.aliases) as [Sprache, Record<string, string[]>][]) {
  for (const [wort, [rolle, g]] of Object.entries(aliase)) {
    const eintrag = WOERTER.get(schluessel(wort)) ?? {}
    eintrag[sp] ??= [rolle, g === 'n' ? null : (g as 'm' | 'f')]
    WOERTER.set(schluessel(wort), eintrag)
  }
}

/** The language a word of several languages ("Partner") is read in: the page's. */
export const spracheVon = (sprache: string): Sprache => SPRACHEN.find((s) => sprache.toLowerCase().startsWith(s)) ?? 'de'

function lesen(art: string, sp: Sprache): { rolle: string; geschlecht: Geschlecht; sprache: Sprache } | undefined {
  const t = WOERTER.get(schluessel(art))
  if (!t) return undefined
  const s = t[sp] ? sp : (Object.keys(t)[0] as Sprache)
  const [rolle, geschlecht] = t[s]!
  return { rolle, geschlecht, sprache: s }
}

/** What the other person gets for this contact; `g` is this contact's gender, when known. */
export function gegenstueck(art: string, g: Geschlecht, sp: Sprache): string {
  const k = lesen(art, sp)
  if (!k) return art.split(/\s+/).filter(Boolean).join(' ')
  return ROLLEN[ROLLEN[k.rolle].other][k.sprache][GESCHLECHTER.indexOf(g ?? 'n')]
}

/** Whether `dort` (on the other person, for this contact) is a fitting other side of `hier`. */
export function passt(dort: string, hier: string, sp: Sprache): boolean {
  const a = lesen(hier, sp)
  const b = lesen(dort, sp)
  if (!a || !b) return !a && !b && schluessel(dort) === schluessel(hier)
  const r = ROLLEN[a.rolle]
  return b.rolle === r.other || (r.also ?? []).includes(b.rolle)
}

/** A contact's gender as far as the relations others give it say ("Ehemann", "Mutter"), when they agree. */
export function geschlechtVon(id: string, kontakte: Kontakt[], sp: Sprache): Geschlecht {
  const gesagt = new Set<'m' | 'f'>()
  for (const k of kontakte) {
    if (k.id === id) continue
    for (const b of k.bez) {
      const g = b.kontakt === id ? lesen(b.art, sp)?.geschlecht : null
      if (g) gesagt.add(g)
    }
  }
  return gesagt.size === 1 ? [...gesagt][0] : null
}

/** The words to choose from in the page's language: per kind female, male, then the neutral one. */
export function vorschlaege(sp: Sprache): string[] {
  return [...new Set(Object.values(ROLLEN).flatMap((e) => [e[sp][1], e[sp][0], e[sp][2]]))]
}

const arten = (bez: Bez[], id: string) => bez.filter((b) => b.kontakt === id).map((b) => b.art)
const gleich = (a: string[], b: string[]) => JSON.stringify(a.map(schluessel).sort()) === JSON.stringify(b.map(schluessel).sort())

/**
 * What the other person will say about this contact after saving, as the server writes it: a fitting
 * relation of theirs stays; for a changed pair the other side of the kind; for an unchanged one theirs stays, and
 * only when they have none the other side comes.
 */
export function vorschau(ich: string, art: string, andere: Kontakt, neu: Bez[], vorher: Bez[], g: Geschlecht, sp: Sprache): string {
  const dort = arten(andere.bez, ich)
  const passend = dort.find((x) => passt(x, art, sp))
  if (passend) return passend
  if (dort.length && gleich(arten(neu, andere.id), arten(vorher, andere.id))) return dort[0]
  return gegenstueck(art, g, sp)
}

/** Whether saving has a gap to fill: a relation whose other person can take it but says nothing back. */
export const hatLuecke = (ich: string, bez: Bez[], kontakte: (id: string) => Kontakt | undefined, schreibbar: (k: Kontakt) => boolean) =>
  bez.some((b) => {
    const z = b.kontakt && b.kontakt !== ich ? kontakte(b.kontakt) : undefined
    return Boolean(z && b.art.trim() && schreibbar(z) && !z.bez.some((x) => x.kontakt === ich))
  })

export const bezGeaendert = (neu: Bez[], vorher: Bez[]) =>
  JSON.stringify(neu.filter((b) => b.kontakt).map((b) => [b.art, b.kontakt])) !== JSON.stringify(vorher.filter((b) => b.kontakt).map((b) => [b.art, b.kontakt]))
