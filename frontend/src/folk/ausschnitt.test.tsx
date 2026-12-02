/**
 * The crop of a contact's photo: every photo goes through "Bildausschnitt" before it is kept, a file chosen as well as
 * one from Immich; the square goes with the picture to `PUT /api/contacts/{id}/photo`. "Aus Immich" shows only while
 * the account's Immich is connected, opens at the person of the contact's name and hands its picture, with the square
 * around the face, to the same dialog.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

import '../i18n'
import { fotoAusImmich, useImmich } from '../immich/api'
import { buchVon, folkApi } from './api'
import { gehalten, gezoomt, mitte, verschoben, type Bildvorlage } from './ausschnitt'
import { Bildausschnitt } from './Bildausschnitt'
import { ContactEditor } from './ContactEditor'
import { Host } from './host'
import { leererKontakt, S } from './store'

vi.mock('./api', async (importOriginal) => {
  const echt = await importOriginal<typeof import('./api')>()
  return { ...echt, folkApi: { ...echt.folkApi, preparePhoto: vi.fn(), photoSource: vi.fn(), setPhoto: vi.fn(), removePhoto: vi.fn(), state: vi.fn() } }
})
vi.mock('../immich/api', async (importOriginal) => {
  const echt = await importOriginal<typeof import('../immich/api')>()
  return { ...echt, useImmich: vi.fn(() => null), fotoAusImmich: vi.fn() }
})
// The dialog of the module has its own tests (neximmich.test.tsx); here it stands in as a button that picks one.
vi.mock('../vendor/neximmich', async (importOriginal) => {
  const echt = await importOriginal<typeof import('../vendor/neximmich')>()
  return {
    ...echt,
    ImmichPicker: ({ personName, single, title, copies, onPick, onClose }: { personName?: string; single?: boolean; title?: string; copies?: string; onPick: (a: { id: string }[], form: string) => Promise<void>; onClose: () => void }) => (
      <button type="button" data-testid="picker" data-person={personName} data-single={String(single)} data-title={title} data-copies={copies} onClick={async () => { await onPick([{ id: 'asset-1' }], 'preview'); onClose() }}>
        picker
      </button>
    ),
  }
})

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const PIXEL = 'data:image/jpeg;base64,/9j/'
const VORLAGE: Bildvorlage = { picture: PIXEL, width: 1600, height: 800, crop: { x: 0.25, y: 0, size: 1 } }

let box: HTMLDivElement
let root: Root
const byTest = (id: string) => box.querySelector<HTMLElement>(`[data-testid="${id}"]`)

beforeEach(() => {
  S.ich = 1
  S.buecher = [buchVon({ id: 'b1', name: 'Familie', color: '#8a4f7d', owner: 1, right: 'own', origin: '', count: 1, shares: [], source: null, moved: null }, 1)]
  S.kontakte = [{ ...leererKontakt('b1'), id: 'c1', vor: 'Zoë', nach: 'Beispiel', etag: 'e1', foto: true }]
  vi.mocked(folkApi.preparePhoto).mockReset().mockResolvedValue(VORLAGE)
  vi.mocked(folkApi.photoSource).mockReset().mockResolvedValue({ ...VORLAGE, crop: { x: 0.5, y: 0, size: 0.5 }, kept: true })
  vi.mocked(folkApi.setPhoto).mockReset().mockResolvedValue({} as never)
  vi.mocked(folkApi.removePhoto).mockReset().mockResolvedValue({} as never)
  vi.mocked(folkApi.state).mockReset().mockRejectedValue(new Error('offline'))
  vi.mocked(useImmich).mockReset().mockReturnValue(null)
  vi.mocked(fotoAusImmich).mockReset().mockResolvedValue({ ...VORLAGE, crop: { x: 0.6, y: 0.1, size: 0.3 }, face: true })
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
})

describe('the square in the picture', () => {
  it('stays inside, keeps its middle when it grows, and is never smaller than the least', () => {
    expect(gehalten({ x: 0.9, y: -1, size: 0.5 }, 1600, 800)).toEqual({ x: 0.75, y: 0, size: 0.5 })
    expect(gehalten({ x: Number.NaN, y: 0, size: 0 }, 1600, 800).size).toBe(0.05)
    expect(mitte(1600, 800)).toEqual({ x: 0.25, y: 0, size: 1 })
    const naeher = gezoomt({ x: 0.25, y: 0, size: 1 }, 0.5, 1600, 800)
    expect(naeher).toEqual({ x: 0.375, y: 0.25, size: 0.5 })
    // Larger again at the edge: moved in, not over it.
    expect(gezoomt({ x: 0.75, y: 0.5, size: 0.5 }, 1, 1600, 800)).toEqual({ x: 0.5, y: 0, size: 1 })
    expect(verschoben({ x: 0.25, y: 0, size: 1 }, 2000, 0, 1600, 800)).toEqual({ x: 0.5, y: 0, size: 1 })
  })
})

describe('the dialog "Bildausschnitt"', () => {
  it('moves with the arrow keys, zooms with + and hands the square over', async () => {
    const genommen = vi.fn()
    act(() => root.render(<Bildausschnitt vorlage={VORLAGE} onTake={genommen} onClose={() => undefined} />))
    const fenster = byTest('bildausschnitt-fenster')!
    expect(byTest('bildausschnitt-gesicht')).toBeNull()
    act(() => fenster.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })))
    act(() => fenster.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
    act(() => byTest('bildausschnitt-nehmen')!.click())
    const [a] = genommen.mock.calls[0] as [{ x: number; y: number; size: number }]
    expect(a.size).toBeCloseTo(1 / 1.1, 5)
    // Grown around the middle, then moved right by a step of 4 % of its side.
    const seite = a.size * 800
    expect(a.x * 1600).toBeCloseTo(800 - seite / 2 + seite * 0.04, 3)
    // The picture lies under the window so that the square fills it.
    expect(byTest('bildausschnitt-bild')!.style.width).toBe(`${(1600 / seite) * 100}%`)
  })

  it('says when it starts around a face, and zooms no closer than half the photo in pixels', () => {
    act(() => root.render(<Bildausschnitt vorlage={{ ...VORLAGE, face: true }} onTake={() => undefined} onClose={() => undefined} />))
    expect(byTest('bildausschnitt-gesicht')?.textContent).toContain('Immich')
    const regler = byTest('bildausschnitt-regler') as HTMLInputElement
    act(() => {
      const setze = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setze.call(regler, '100')
      regler.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const seite = parseFloat(byTest('bildausschnitt-bild')!.style.width) / 100
    // The window shows 256 pixels of the picture at most closely: 1600 / 256 = 625 %.
    expect(seite * 100).toBeCloseTo(625, 3)
  })
})

const editor = (id?: string, buch?: string) => (
  <MemoryRouter>
    <ContactEditor id={id} vorgabeBuch={buch} zurueck="/kontakte" />
    <Host />
  </MemoryRouter>
)

async function warten() {
  await act(async () => {
    await new Promise((fertig) => setTimeout(fertig, 0))
  })
}

async function sichern() {
  await act(async () => {
    box.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}

describe('the photo in the contact editor', () => {
  it('goes through the crop with a file chosen, and the square goes along with "Sichern"', async () => {
    act(() => root.render(editor('c1')))
    const wahl = box.querySelector<HTMLInputElement>('input[type="file"]')!
    const datei = new File([new Uint8Array([1, 2, 3])], 'IMG_1.HEIC', { type: 'image/heic' })
    Object.defineProperty(wahl, 'files', { value: [datei] })
    await act(async () => {
      wahl.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await warten()
    expect(folkApi.preparePhoto).toHaveBeenCalledWith(datei)
    expect(byTest('bildausschnitt')).not.toBeNull()
    act(() => byTest('bildausschnitt-nehmen')!.click())
    expect(byTest('bildausschnitt')).toBeNull()
    await sichern()
    expect(folkApi.setPhoto).toHaveBeenCalledTimes(1)
    const [id, bild, ausschnitt] = vi.mocked(folkApi.setPhoto).mock.calls[0]
    expect(id).toBe('c1')
    expect(bild).toBeInstanceOf(Blob)
    expect(ausschnitt).toEqual({ x: 0.25, y: 0, size: 1 })
  })

  it('shows a new photo at once in the photo part with its square, and lets both "Sichern" save it (finding 02.12.2026)', async () => {
    const sichernKnoepfe = () => [...box.querySelectorAll<HTMLButtonElement>('button[type="submit"]')]
    vi.mocked(useImmich).mockReturnValue({ state: 'connected', picker: { accepts: ['image'], limit: null, forms: ['preview'], albums: true, people: true } } as never)
    act(() => root.render(editor('c1')))
    expect(sichernKnoepfe()).toHaveLength(2)
    expect(sichernKnoepfe().every((knopf) => knopf.disabled)).toBe(true)
    // The photo the contact has shows in the photo part too.
    expect(byTest('foto-vorschau')?.dataset.neu).toBe('nein')
    act(() => byTest('foto-immich')!.click())
    await act(async () => byTest('picker')!.click())
    await warten()
    act(() => byTest('bildausschnitt-nehmen')!.click())
    const vorschau = byTest('foto-vorschau')!
    expect(vorschau.dataset.neu).toBe('ja')
    const bild = vorschau.querySelector('img')!
    expect(bild.getAttribute('src')).toBe(PIXEL)
    // The square around the face (0.3 of the shorter side, 800 px): the picture is 1600 / 240 of the window wide.
    expect(parseFloat(bild.style.width)).toBeCloseTo((1600 / 240) * 100, 3)
    expect(sichernKnoepfe().every((knopf) => !knopf.disabled)).toBe(true)
    // Removed: nothing to show, still something to save.
    act(() => [...box.querySelectorAll('button')].find((knopf) => knopf.textContent === 'Remove picture')!.click())
    expect(byTest('foto-vorschau')).toBeNull()
    expect(sichernKnoepfe().every((knopf) => !knopf.disabled)).toBe(true)
    await act(async () => sichernKnoepfe()[1].click())
    expect(folkApi.removePhoto).toHaveBeenCalledWith('c1')
  })

  it('moves the square of the photo the contact has from the picture it was cut from', async () => {
    act(() => root.render(editor('c1')))
    await act(async () => byTest('foto-ausschnitt')!.click())
    await warten()
    expect(folkApi.photoSource).toHaveBeenCalledWith('c1')
    act(() => byTest('bildausschnitt-nehmen')!.click())
    await sichern()
    expect(vi.mocked(folkApi.setPhoto).mock.calls[0][2]).toEqual({ x: 0.5, y: 0, size: 0.5 })
  })

  it('offers "Aus Immich" only while Immich is connected, at the person of the contact, around the face', async () => {
    act(() => root.render(editor('c1')))
    expect(byTest('foto-immich')).toBeNull()
    vi.mocked(useImmich).mockReturnValue({ state: 'connected', picker: { accepts: ['image'], limit: null, forms: ['preview'], albums: true, people: true } } as never)
    act(() => root.render(editor('c1')))
    act(() => byTest('foto-immich')!.click())
    const picker = byTest('picker')!
    expect(picker.dataset.person).toBe('Zoë Beispiel')
    expect(picker.dataset.single).toBe('true')
    expect(picker.dataset.title).toContain('Zoë Beispiel')
    // A contact's photo is chosen, not attached: nexfolk's own line about the copy (immich 0.1.2).
    expect(picker.dataset.copies).toContain('a copy in the contact')
    await act(async () => picker.click())
    await warten()
    expect(fotoAusImmich).toHaveBeenCalledWith('asset-1', 'preview', { contact: 'c1', name: 'Zoë Beispiel' })
    expect(byTest('bildausschnitt-gesicht')).not.toBeNull()
    act(() => byTest('bildausschnitt-nehmen')!.click())
    await sichern()
    expect(vi.mocked(folkApi.setPhoto).mock.calls[0][2]).toEqual({ x: 0.6, y: 0.1, size: 0.3 })
  })

  it('takes a photo from Immich for a contact not saved yet into the book it goes into', async () => {
    S.kontakte = []
    vi.mocked(useImmich).mockReturnValue({ state: 'connected', picker: { accepts: ['image'], limit: null, forms: ['preview'], albums: true, people: true } } as never)
    act(() => root.render(editor(undefined, 'b1')))
    act(() => byTest('foto-immich')!.click())
    await act(async () => byTest('picker')!.click())
    await warten()
    expect(fotoAusImmich).toHaveBeenCalledWith('asset-1', 'preview', { book: 'b1', name: '' })
  })
})
