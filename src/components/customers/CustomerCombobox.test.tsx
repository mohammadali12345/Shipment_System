import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Highlight, initials, pickFromRow } from './CustomerCombobox'

const html = (el: React.ReactElement) => renderToStaticMarkup(el)

describe('customer picker helpers', () => {
  it('marks every match of the name, ignoring case', () => {
    expect(html(<Highlight text="Zaher Haddad Zaher" query="zaher" />)).toBe('<mark class="cc-mark">Zaher</mark> Haddad <mark class="cc-mark">Zaher</mark>')
    expect(html(<Highlight text="Ali" query="" />)).toBe('Ali')
    expect(html(<Highlight text="Ali" query="xyz" />)).toBe('Ali')
  })

  it('marks a phone typed with or without spaces on its digits', () => {
    expect(html(<Highlight text="+961 70 123 456" query="70123" digits />)).toBe('+961 <mark class="cc-mark">70 123</mark> 456')
    expect(html(<Highlight text="+961 70 123 456" query="70 12 3" digits />)).toBe('+961 <mark class="cc-mark">70 123</mark> 456')
    // Fewer than 3 digits falls back to plain text matching.
    expect(html(<Highlight text="+961 70 123 456" query="70" digits />)).toBe('+961 <mark class="cc-mark">70</mark> 123 456')
  })

  it('initials and the kept selection', () => {
    expect(initials('Zaher Haddad')).toBe('ZH')
    expect(initials('  ali  ')).toBe('A')
    expect(initials('Sara Nour Khalil')).toBe('SK')
    expect(pickFromRow({ id: '1', code: 'C-0001', name: 'A', phone: '1', secondaryPhone: null, area: 'Beirut', address: null, status: 'ACTIVE', openOrders: 2, goodsWaiting: 1 }))
      .toEqual({ id: '1', name: 'A', code: 'C-0001', phone: '1', area: 'Beirut', address: null, status: 'ACTIVE' })
    expect(initials('أحمد خليل')).toBe('أ')
  })

  it('marks Arabic names whatever the spelling, whole words only, and Arabic digits in a phone', () => {
    expect(html(<Highlight text="أحمد خليل" query="احم" />)).toBe('<mark class="cc-mark">أحمد</mark> خليل')
    expect(html(<Highlight text="فاطمة حسن" query="فاطمه" />)).toBe('<mark class="cc-mark">فاطمة</mark> حسن')
    expect(html(<Highlight text="Haddad Zaher" query="zaher haddad" />)).toBe('<mark class="cc-mark">Haddad</mark> <mark class="cc-mark">Zaher</mark>')
    expect(html(<Highlight text="+961 70 123 456" query="٧٠١٢٣" digits />)).toBe('+961 <mark class="cc-mark">70 123</mark> 456')
    expect(html(<Highlight text="+961 3 123 456" query="03 123" digits />)).toBe('+961 <mark class="cc-mark">3 123</mark> 456')
  })
})
