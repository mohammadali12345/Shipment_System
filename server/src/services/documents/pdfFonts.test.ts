import { describe, expect, it } from 'vitest'
import { visualWords } from './pdfFonts.js'

describe('visualWords', () => {
  it('puts Arabic words right to left and leaves Latin text alone', () => {
    expect(visualWords('City Shoes 15')).toEqual(['City', 'Shoes', '15'])
    expect(visualWords('محل الورد 147')).toEqual(['147', 'الورد', 'محل'])
    expect(visualWords('Beirut, شارع الحمرا')).toEqual(['Beirut,', 'الحمرا', 'شارع'])
    expect(visualWords('محل الورد Main Street 5')).toEqual(['Main', 'Street', '5', 'الورد', 'محل'])
  })
})
