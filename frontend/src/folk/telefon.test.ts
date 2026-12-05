import { describe, expect, it } from 'vitest'
import { standardRegion, telefonLink, telefonText } from './telefon'

describe('telephone numbers shown one way (Befund 1)', () => {
  it('shows every form of the same kind of number alike', () => {
    expect(telefonText('+4917624584446', 'DE')).toBe('+49 176 24584446')
    expect(telefonText('+49 163 6178038', 'DE')).toBe('+49 163 6178038')
    expect(telefonText('+491716564939', 'DE')).toBe('+49 171 6564939')
    expect(telefonText('0241 957763180', 'DE')).toBe('+49 241 957763180')
    expect(telefonText('0049 174 4993311', 'DE')).toBe('+49 174 4993311')
    expect(telefonText('+43 664 1234567', 'DE')).toBe('+43 664 1234567')
  })

  it('leaves alone what is no number', () => {
    expect(telefonText('112', 'DE')).toBe('112')
    expect(telefonText(' Zentrale ', 'DE')).toBe('Zentrale')
  })

  it('dials the full number', () => {
    expect(telefonLink('0241 957763180', 'DE')).toBe('+49241957763180')
    expect(telefonLink('112', 'DE')).toBe('112')
  })

  it('takes the region from the browser, Germany without one', () => {
    expect(standardRegion(['de-AT', 'de'])).toBe('AT')
    expect(standardRegion(['en'])).toBe('DE')
  })
})
