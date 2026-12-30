import {
  findExperience,
  findJobTitle,
  isUsableJobDescription,
  normalizeDepartment,
  normalizeExperience,
  StatedPay,
  toAnnualPay,
} from './jd-fields.util';

describe('toAnnualPay', () => {
  const pay = (
    minAmount: unknown,
    maxAmount: unknown,
    unit: string,
    period = '',
    currency = 'INR',
  ): StatedPay => ({ minAmount, maxAmount, unit, period, currency });

  it.each<[string, StatedPay, number | null, number | null]>([
    ['6-10 LPA', pay(6, 10, 'LPA', 'year'), 600_000, 1_000_000],
    ['LPA is annual whatever period is given', pay(6, 10, 'lpa', 'month'), 600_000, 1_000_000],
    ['₹70,000+ per month', pay('70,000+', null, 'absolute', 'month'), 840_000, null],
    ['up to 12 lakh', pay(null, 12, 'lakh'), null, 1_200_000],
    ['1.2 crore', pay(1.2, 1.2, 'crore', 'year'), 12_000_000, 12_000_000],
    ['₹6,00,000 with no period', pay('6,00,000', null, 'absolute'), 600_000, null],
    ['rupees mislabelled as LPA', pay(600_000, 1_000_000, 'LPA', 'year'), 600_000, 1_000_000],
    ['$90k a year', pay(90, 120, 'thousand', 'year', 'USD'), 90_000, 120_000],
    ['unknown unit', pay(6, 10, ''), null, null],
    ['₹70,000 with no period', pay(70_000, null, 'absolute'), null, null],
    ['an hourly rate', pay(500, 800, 'absolute', 'hour'), null, null],
    ['a reversed range', pay(10, 6, 'LPA'), null, null],
    ['zero, words and overflow', pay(0, 'negotiable', 'LPA'), null, null],
    ['more than the column holds', pay(99_999, null, 'crore'), null, null],
  ])('%s', (_name, stated, min, max) => {
    expect(toAnnualPay(stated)).toMatchObject({ compensationMin: min, compensationMax: max });
  });

  it('only assumes rupees for Indian units', () => {
    expect(toAnnualPay({ minAmount: 6, unit: 'LPA' }).currency).toBe('INR');
    expect(toAnnualPay({ minAmount: 90, unit: 'thousand' }).currency).toBe('');
    expect(toAnnualPay(undefined)).toEqual({
      compensationMin: null,
      compensationMax: null,
      currency: '',
    });
  });
});

describe('normalizeExperience', () => {
  it.each([
    ['3 to 5 years', '3-5 years'],
    ['Between 3 and 5 years in lending', '3-5 years'],
    ['Minimum 5+ yrs of relevant experience', '5+ years'],
    ['2.5-4 years', '2.5-4 years'],
    ['1.5 years', '1.5+ years'],
    ['Up to 2 years', 'Up to 2 years'],
    ['Maximum of 3 years', 'Up to 3 years'],
    ['6-12 months', '6-12 months'],
    ['6 months to 1 year', '6 months to 1 year'],
    ['Freshers welcome', 'Freshers welcome'],
    [undefined, ''],
  ])('%s -> %s', (value, expected) => {
    expect(normalizeExperience(value)).toBe(expected);
  });
});

describe('normalizeDepartment', () => {
  it.each([
    ['engineering', '', 'Engineering'],
    ['HR', '', 'Human Resources (HR)'],
    ['Inside Sales', '', 'Sales'],
    ['Treasury', '', 'Treasury'],
    ['', 'Manager - Cyber Security', 'Engineering'],
    ['', 'Senior Technical Sales Engineer', 'Sales'],
    ['', 'Throughput Lead', ''],
    [null, undefined, ''],
  ])('%s / %s -> %s', (department, title, expected) => {
    expect(normalizeDepartment(department, title)).toBe(expected);
  });
});

describe('findJobTitle and findExperience', () => {
  it('reads labelled values', () => {
    const jd = 'Company Northwind Labs\nJob Title: Product Sales Specialist\nExperience: 3 to 6 years';
    expect(findJobTitle(jd)).toBe('Product Sales Specialist');
    expect(findExperience(jd)).toBe('3-6 years');
  });

  it('never takes a company line or a sentence as the title', () => {
    expect(findJobTitle('Company Northwind Engineer Labs\nRegional Sales Manager | Northwind')).toBe(
      'Regional Sales Manager',
    );
    expect(findJobTitle('We need an engineer who cares.\nApply now')).toBe('');
    expect(findExperience('Founded 12 years ago')).toBe('');
  });
});

describe('isUsableJobDescription', () => {
  const body = 'You will lead the regional sales team and own the monthly targets. '.repeat(3);

  it('needs real sentences, not just headings', () => {
    expect(isUsableJobDescription(body)).toBe(true);
    expect(isUsableJobDescription('ABOUT THE ROLE\nKEY RESPONSIBILITIES\nREQUIREMENTS:')).toBe(false);
    expect(isUsableJobDescription(undefined)).toBe(false);
  });

  it('rejects a draft that lost most of long notes', () => {
    expect(isUsableJobDescription(body, 'x'.repeat(3_000))).toBe(false);
    expect(isUsableJobDescription(body, 'short notes')).toBe(true);
  });
});
