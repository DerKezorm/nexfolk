/**
 * A contact's picture: its photo where the card has one (a new address with every version, so a new photo is no
 * stale one from the cache), initials where it has none or the photo cannot be loaded, and the editor's choice
 * before it is saved.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import { leererKontakt } from './store'
import { KontaktBild } from './ui'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let box: HTMLDivElement
let root: Root

beforeEach(() => {
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(() => {
  act(() => root.unmount())
  box.remove()
})

const ruth = { ...leererKontakt('b1'), id: 'c 1', vor: 'Ruth', nach: 'Hollis', etag: 'e7' }

describe('the picture of a contact', () => {
  it('shows the photo of the card, at an address of this version', () => {
    act(() => root.render(<KontaktBild k={{ ...ruth, foto: true }} />))
    expect(box.querySelector('img')?.getAttribute('src')).toBe('/api/contacts/c%201/photo?v=e7')
  })

  it('shows the initials without a photo, and when the photo cannot be loaded', () => {
    act(() => root.render(<KontaktBild k={ruth} />))
    expect(box.querySelector('img')).toBeNull()
    expect(box.textContent).toBe('RH')
    act(() => root.render(<KontaktBild k={{ ...ruth, foto: true }} />))
    act(() => box.querySelector('img')!.dispatchEvent(new Event('error')))
    expect(box.querySelector('img')).toBeNull()
    expect(box.textContent).toBe('RH')
  })

  it('shows what the editor chose, or nothing when it removes the photo', () => {
    act(() => root.render(<KontaktBild k={{ ...ruth, foto: true }} bild="blob:chosen" />))
    expect(box.querySelector('img')?.getAttribute('src')).toBe('blob:chosen')
    act(() => root.render(<KontaktBild k={{ ...ruth, foto: true }} bild={null} />))
    expect(box.querySelector('img')).toBeNull()
  })
})
