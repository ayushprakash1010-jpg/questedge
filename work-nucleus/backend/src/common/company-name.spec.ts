import { companyNameKey } from './company-name';

describe('companyNameKey', () => {
  it.each([
    ['Acme Labs', 'ACME LABS'],
    ['Acme Labs', '  acme   labs '],
    ['Acme Labs', 'Acme-Labs'],
    ['Acme Labs', 'AcmeLabs'],
    ['Acme Labs', 'Acme Labs Pvt. Ltd.'],
    ['Acme Labs', 'Acme Labs Pvt.Ltd'],
    ['Acme Labs', 'Acme Labs Private Limited'],
    ['Acme Labs', 'Acme Labs, L.L.P.'],
    ['Smith & Sons', 'Smith and Sons'],
    ['ACME', 'ＡＣＭＥ'],
  ])('is the same for "%s" and "%s"', (a, b) => {
    expect(companyNameKey(b)).toBe(companyNameKey(a));
  });

  it.each([
    ['Acme Labs', 'Acme Lab'],
    ['Acme Labs', 'Acme Labs India'],
    ['Limited Brands', 'Brands'],
    ['आशा', 'आश'],
    ['+++', '***'],
  ])('is different for "%s" and "%s"', (a, b) => {
    expect(companyNameKey(b)).not.toBe(companyNameKey(a));
  });

  it('is empty only without a name', () => {
    expect([companyNameKey(''), companyNameKey('  '), companyNameKey(null)]).toEqual(['', '', '']);
    expect(companyNameKey('Company')).toBe('company');
  });
});
