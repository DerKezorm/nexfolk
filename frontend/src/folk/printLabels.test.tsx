/**
 * Address labels: the dialog asks the server for what the chosen contacts look like on labels, shows exactly that,
 * and downloads the PDF under the name of the book or label; a refusal is said in the page's words.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

import i18n from '../i18n'
import { Druck } from './PrintDialog'
import { labelsBody, labelsFileName, millimetres, type LabelPreview } from './printLabels'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const preview: LabelPreview = {
  sheet: '3422',
  sheets: [
    { id: '3422', name: 'Avery Zweckform 3422', width: 70, height: 35, columns: 3, per_sheet: 24 },
    { id: 'L7163', name: 'Avery L7163', width: 99.1, height: 38.1, columns: 2, per_sheet: 14 },
  ],
  labels: [{ lines: ['Ruth and Herbert Hollis', 'Lindenstraße 4', '50667 Köln'], name_lines: 1 }],
  pages: 1,
  without_address: 2,
}

let box: HTMLDivElement
let root: Root
const asked: { url: string; body: unknown }[] = []

function serve(pdf: Response = new Response('%PDF-1.4', { status: 200, headers: { 'Content-Type': 'application/pdf' } })) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      asked.push({ url, body: JSON.parse(String(init.body)) })
      if (url.endsWith('/pdf')) return pdf
      const sheet = (JSON.parse(String(init.body)) as { sheet: string }).sheet
      return new Response(JSON.stringify({ ...preview, sheet }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }),
  )
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })

beforeEach(() => {
  asked.length = 0
  box = document.createElement('div')
  document.body.append(box)
  root = createRoot(box)
})

afterEach(async () => {
  act(() => root.unmount())
  box.remove()
  vi.unstubAllGlobals()
  await i18n.changeLanguage('en')
})

describe('what the dialog asks for', () => {
  it('names a book, a label or the chosen contacts, with the sheet, households and the language', () => {
    expect(labelsBody({ art: 'buch', id: 'b1' }, 'L7163', false, 'de')).toEqual({ book: 'b1', sheet: 'L7163', household: false, language: 'de', start: 1 })
    expect(labelsBody({ art: 'etikett', id: 'l1' }, '3422', true, 'en')).toEqual({ label: 'l1', sheet: '3422', household: true, language: 'en', start: 1 })
    expect(labelsBody({ art: 'auswahl', ids: ['c1', 'c2'] }, '3422', true, 'en')).toMatchObject({ contacts: ['c1', 'c2'] })
  })

  it('names the file after the book or label, without what a file system refuses', async () => {
    await i18n.changeLanguage('de')
    expect(labelsFileName('Familie')).toBe('Adressetiketten Familie.pdf')
    expect(labelsFileName('Kita/Schule: "2027"')).toBe('Adressetiketten Kita Schule 2027.pdf')
    expect(labelsFileName(undefined)).toBe('Adressetiketten.pdf')
    await i18n.changeLanguage('en')
    expect(labelsFileName('  ')).toBe('Address labels.pdf')
  })

  it('writes the measurements of a sheet as the language does', () => {
    expect(millimetres(99.1, 'de')).toBe('99,1')
    expect(millimetres(99.1, 'en')).toBe('99.1')
  })
})

describe('the dialog', () => {
  it('shows the labels the server makes and downloads the PDF', async () => {
    serve()
    const made = vi.fn(() => 'blob:labels')
    Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() })
    const clicked: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.download)
    })
    act(() => root.render(<Druck start={{ art: 'auswahl', ids: ['c1', 'c2'] }} zu={() => undefined} />))
    await settle()
    expect(asked[0]).toEqual({ url: '/api/address-labels', body: { contacts: ['c1', 'c2'], sheet: '3422', household: true, language: 'en', start: 1 } })
    expect(box.textContent).toContain('Ruth and Herbert Hollis')
    expect(box.textContent).toContain('50667 Köln')
    expect(box.querySelector('[data-testid="print-count"]')?.textContent).toBe('1 label on 1 sheet · 2 without an address left out')
    const options = [...box.querySelectorAll('select')[1].querySelectorAll('option')].map((o) => o.textContent)
    expect(options).toEqual(['Avery Zweckform 3422 · 70 × 35 mm · 24 per sheet', 'Avery L7163 · 99.1 × 38.1 mm · 14 per sheet'])

    const download = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Download PDF')!
    expect(download.disabled).toBe(false)
    await act(async () => download.click())
    await settle()
    expect(asked.at(-1)?.url).toBe('/api/address-labels/pdf')
    expect(made).toHaveBeenCalledTimes(1)
    expect(clicked).toEqual(['Address labels.pdf'])
    click.mockRestore()
  })

  it('starts on a sheet begun before at its first free label, the places before it empty', async () => {
    serve()
    act(() => root.render(<Druck start={{ art: 'auswahl', ids: ['c1'] }} zu={() => undefined} />))
    await settle()
    const field = box.querySelector<HTMLInputElement>('input[type="number"]')!
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setValue.call(field, '5')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
    expect(asked.at(-1)?.body).toMatchObject({ start: 5 })
    expect(box.querySelectorAll('[data-testid="print-used"]')).toHaveLength(4)
    // Beyond the sheet it stays on the sheet (24 labels on 3422).
    act(() => {
      setValue.call(field, '99')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle()
    expect(asked.at(-1)?.body).toMatchObject({ start: 24 })
  })

  it('never shows the labels of the choice before while the next answer is on its way', async () => {
    serve()
    act(() => root.render(<Druck start={{ art: 'auswahl', ids: ['c1'] }} zu={() => undefined} />))
    await settle()
    expect(box.textContent).toContain('50667 Köln')
    // The answer for the other sheet does not come.
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)))
    const sheet = box.querySelectorAll('select')[1]
    act(() => {
      sheet.value = 'L7163'
      sheet.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()
    expect(box.textContent).not.toContain('50667 Köln')
    expect(box.textContent).toContain('Preparing the labels')
    expect([...box.querySelectorAll('button')].find((b) => b.textContent === 'Download PDF')?.disabled).toBe(true)
  })

  it('says a refusal in the words of the page', async () => {
    serve(new Response(JSON.stringify({ detail: { code: 'no_addresses', message: 'x' } }), { status: 409, headers: { 'Content-Type': 'application/json' } }))
    act(() => root.render(<Druck start={{ art: 'auswahl', ids: ['c1'] }} zu={() => undefined} />))
    await settle()
    const download = [...box.querySelectorAll('button')].find((b) => b.textContent === 'Download PDF')!
    await act(async () => download.click())
    await settle()
    expect(box.querySelector('[role="alert"]')?.textContent).toBe(i18n.t('errors.no_addresses'))
  })
})
