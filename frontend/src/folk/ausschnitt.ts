/**
 * The square of a contact's photo (every photo, an upload as well as one from Immich): where it lies in the picture,
 * moved and made larger in the dialog "Bildausschnitt" (`Bildausschnitt.tsx`). The same rules as the server's
 * (`avatars.fitted`): never smaller than `MIN`, never larger than the shorter side, never over an edge.
 */

/** Relative: `x` the left edge by the width, `y` the top edge by the height, `size` the side by the shorter side. */
export type Ausschnitt = { x: number; y: number; size: number }
/** A picture to choose the square in: what "Aus Immich" hands over (`face`: the square starts around the face Immich
 * found), what `GET /api/contacts/{id}/photo/source` gives (`kept`: the picture the photo was cut from), or a file
 * chosen here (`picture` then an object URL). */
export type Bildvorlage = { picture: string; width: number; height: number; crop: Ausschnitt; face?: boolean; kept?: boolean }

export const MIN = 0.05

export function gehalten(a: Ausschnitt, breite: number, hoehe: number): Ausschnitt {
  const kurz = Math.min(breite, hoehe)
  const size = Math.min(1, Math.max(MIN, Number.isFinite(a.size) ? a.size : 1))
  const seite = size * kurz
  const x = Math.min(Math.max(0, Number.isFinite(a.x) ? a.x : 0), Math.max(0, (breite - seite) / breite))
  const y = Math.min(Math.max(0, Number.isFinite(a.y) ? a.y : 0), Math.max(0, (hoehe - seite) / hoehe))
  return { x, y, size }
}

/** The largest square in the middle (where nexfolk cut every photo before). */
export function mitte(breite: number, hoehe: number): Ausschnitt {
  const kurz = Math.min(breite, hoehe)
  return { x: (breite - kurz) / 2 / breite, y: (hoehe - kurz) / 2 / hoehe, size: 1 }
}

/** Moved by `dx`, `dy` pixels of the picture. */
export function verschoben(a: Ausschnitt, dx: number, dy: number, breite: number, hoehe: number): Ausschnitt {
  return gehalten({ ...a, x: a.x + dx / breite, y: a.y + dy / hoehe }, breite, hoehe)
}

/** Another size around the same middle (a smaller `size` shows less of the picture, larger). */
export function gezoomt(a: Ausschnitt, size: number, breite: number, hoehe: number): Ausschnitt {
  const kurz = Math.min(breite, hoehe)
  const neu = Math.min(1, Math.max(MIN, size))
  const mx = a.x * breite + (a.size * kurz) / 2
  const my = a.y * hoehe + (a.size * kurz) / 2
  return gehalten({ x: (mx - (neu * kurz) / 2) / breite, y: (my - (neu * kurz) / 2) / hoehe, size: neu }, breite, hoehe)
}

/** Where the picture lies under a square window showing the square `a` (sizes and offsets in % of the window). */
export function ausschnittLage(a: Ausschnitt, breite: number, hoehe: number): { width: string; height: string; left: string; top: string } {
  const seite = a.size * Math.min(breite, hoehe)
  return {
    width: `${(breite / seite) * 100}%`,
    height: `${(hoehe / seite) * 100}%`,
    left: `${(-(a.x * breite) / seite) * 100}%`,
    top: `${(-(a.y * hoehe) / seite) * 100}%`,
  }
}
