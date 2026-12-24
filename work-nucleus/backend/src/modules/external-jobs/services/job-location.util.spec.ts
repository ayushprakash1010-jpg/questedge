import {
  canonicalizeCityNames,
  findCountry,
  findStatedLimit,
  jobsWithinReach,
  namesAPlace,
  resolveJobPlace,
  workplaceFromText,
} from './job-location.util';

describe('job-location.util', () => {
  const countryOf = (locationRaw: string, isRemote = /remote/i.test(locationRaw)) =>
    resolveJobPlace({ locationRaw }, isRemote).country;

  describe('resolveJobPlace()', () => {
    // Location text copied from real postings.
    it.each([
      ['Bangalore, IND', 'Bengaluru, Karnataka', 'Bengaluru'],
      ['Bengaluru, Karnataka, India, APAC', 'Bengaluru, Karnataka', 'Bengaluru'],
      ['Hybrid - Bangalore', 'Bengaluru, Karnataka', 'Bengaluru'],
      ['Aligarh, Uttar Pradesh', 'Aligarh, Uttar Pradesh', 'Aligarh'],
      ['tamil nadu', 'Tamil Nadu, India', undefined],
      ['Bangalore - EC', 'Bengaluru - EC', 'Bengaluru'],
      ['Hyderabad/Bangalore', 'Hyderabad/Bengaluru', 'Hyderabad'],
      ['India Locations', 'India', undefined],
    ])('reads "%s" as India', (locationRaw, location, city) => {
      expect(resolveJobPlace({ locationRaw }, false)).toMatchObject({
        location,
        city,
        country: 'IN',
      });
    });

    it.each([
      ['Remote - India', 'India (Remote)'],
      ['Remote - Bengaluru, India', 'Bengaluru, Karnataka (Remote)'],
      ['Remote, Canada; Remote, India', 'Remote, Canada; Remote, India'],
    ])('labels the remote India job "%s"', (locationRaw, location) => {
      expect(resolveJobPlace({ locationRaw }, true)).toMatchObject({ location, country: 'IN' });
    });

    it.each([
      ['Mexico', 'MX'],
      ['San Francisco', 'US'],
      ['Atlanta; San Francisco', 'US'],
      ['Remote, South Korea', 'KR'],
      ['Remote - US; USA', 'US'],
      ['USA - Remote', 'US'],
      ['United States - Remote', 'US'],
      ['Cambridge, MA', 'US'],
      ['Remote in the United States or Canada', 'US'],
      ['Albuquerque, New Mexico', 'US'],
      ['London, UK', 'GB'],
      ['Remote - UK Only', 'GB'],
      ['Munich, Germany', 'DE'],
      ['Belgrade, Serbia', 'RS'],
      ['Toronto, ON', 'CA'],
      ['Sydney, Australia, APAC', 'AU'],
      ['EMEA', 'ZZ'],
      ['Hyde Park', 'ZZ'],
    ])('does not read "%s" as India', (locationRaw, country) => {
      expect(countryOf(locationRaw)).toBe(country);
    });

    it('reads ", IN" as the US state Indiana', () => {
      expect(countryOf('Indianapolis, IN', false)).toBe('US');
      expect(countryOf('Remote - IN; Remote - MI')).toBe('US');
      // A two-letter country sent by the job board itself still means India.
      expect(resolveJobPlace({ locationRaw: 'Pune, IN', country: 'IN' }, false)).toMatchObject({
        location: 'Pune, Maharashtra',
        country: 'IN',
      });
    });

    it.each([
      'Remote', 'Worldwide', 'Global', 'Remote (Anywhere)', 'Remote, Global', 'All Locations',
      'Remote (APAC, Europe)', '',
    ])('treats remote "%s" as open to people in India', (locationRaw) => {
      expect(countryOf(locationRaw, true)).toBe('WW');
    });

    it('does not treat an on-site or country-limited job as open', () => {
      expect(countryOf('Global', false)).toBe('ZZ');
      expect(countryOf('Remote, Any, United States, AMER')).toBe('US');
      // Only the address tells that this "Remote" job is limited to one country.
      expect(
        resolveJobPlace({ locationRaw: 'Remote', city: 'Boston', country: 'United States' }, true),
      ).toMatchObject({ location: 'Boston, United States (Remote)', country: 'US' });
    });

    it('does not show the head office as the place of an open remote job', () => {
      const place = resolveJobPlace(
        { locationRaw: 'Global', city: 'San Francisco', country: 'United States' },
        true,
      );
      expect(place).toEqual({ location: 'Global (Remote)', country: 'WW' });
    });

    it('names no country when nothing is known', () => {
      expect(resolveJobPlace({}, false)).toEqual({ country: 'ZZ' });
      expect(resolveJobPlace({}, true)).toEqual({ location: 'Remote', country: 'WW' });
    });
  });

  it('findCountry() ignores the everyday words "us" and "can"', () => {
    expect(findCountry('Join us where you can')).toBeUndefined();
    expect(findCountry('Remote, US')).toBe('US');
  });

  describe('jobsWithinReach()', () => {
    const jobs = [
      { id: 'pune', country: 'IN', city: 'Pune', location: 'Pune, Maharashtra' },
      { id: 'india', country: 'IN', city: null, location: 'India (Remote)' },
      { id: 'open', country: 'WW', city: null, location: 'Remote' },
      { id: 'dallas', country: 'US', city: null, location: 'Dallas, TX' },
      { id: 'warsaw', country: 'PL', city: null, location: 'Warsaw, Poland' },
      { id: 'emea', country: 'ZZ', city: null, location: 'EMEA (Remote)' },
      // Saved by the old code: "IN" only meant that the place was unknown.
      { id: 'old-remote', country: 'IN', city: null, location: 'Remote' },
      { id: 'old-onsite', country: 'IN', city: null, location: 'IN' },
      { id: 'no-country', location: 'Anywhere' },
    ];
    const reach = (...places: string[]) => jobsWithinReach(jobs, places).map((job) => job.id);
    const always = ['pune', 'india', 'open', 'no-country'];

    it.each([
      [[]],
      [['Bengaluru', 'Remote']],
      // Tamil Nadu, Goa and Andaman, not Tennessee, Georgia and Angola.
      [['Salem, TN', 'Panaji, GA', 'Port Blair, AN']],
      [['Anywhere']],
      [['Remote, India']],
    ])('keeps only India and open remote jobs for %j', (places) => {
      expect(reach(...places)).toEqual(always);
    });

    it('adds jobs abroad in a country or city the person named', () => {
      expect(reach('USA')).toEqual(['pune', 'india', 'open', 'dallas', 'no-country']);
      expect(reach('Pune', 'Warsaw')).toEqual(['pune', 'india', 'open', 'warsaw', 'no-country']);
      expect(reach('EMEA')).toContain('emea');
    });
  });

  it('namesAPlace() tells places from work styles', () => {
    expect(['Remote', 'Hybrid', 'In-Office', 'N/A', 'LOCATION', ''].some(namesAPlace)).toBe(false);
    expect(['Remote - India', 'Hybrid, London', 'EMEA'].every(namesAPlace)).toBe(true);
  });

  it('workplaceFromText() reads the work style', () => {
    expect(workplaceFromText('Remote - India')).toBe('Remote');
    expect(workplaceFromText('Distributed')).toBe('Remote');
    expect(workplaceFromText('Hybrid - Bangalore')).toBe('Hybrid');
    expect(workplaceFromText('Pune')).toBe('OnSite');
  });

  it('canonicalizeCityNames() replaces old city names inside longer text', () => {
    expect(canonicalizeCityNames('Bangalore / Gurgaon')).toBe('Bengaluru / Gurugram');
    expect(canonicalizeCityNames('Delhi, India')).toBe('Delhi, India');
  });

  describe('findStatedLimit()', () => {
    it.each([
      // LaBottega USA on Remote OK, filed there without any location.
      ['DO NOT APPLY IF YOU ARE NOT CURRENTLY LIVING IN THE UNITED STATES OF AMERICA. La Bottega USA is looking for a representative', 'US'],
      ['Please do not apply unless you are based in Canada.', 'CA'],
      // Lemon.io on Remotive, filed there under "APAC".
      ['We work with developers based in 75+ eligible countries across Europe, Latin America and the Caribbean, the U.S. and Canada, selected countries in Asia and the Middle East (Japan, Singapore, South Korea, the Philippines, Indonesia), Oceania (Australia, New Zealand).', 'ZZ'],
    ])('reads the limit in "%s"', (text, country) => {
      expect(findStatedLimit(text)).toBe(country);
    });

    it.each([
      ['Please do not apply if you do not have Partner experience. We are based in the United States.'],
      ['Do not apply if you are based in the United States.'],
      ['Do not apply unless you are living in India or the United States.'],
      ['Eligible countries: Japan, Singapore, India, Australia, Canada, Germany and France.'],
      ['Eligible countries: any country, for example Japan, Canada, Germany, France, Spain, Italy.'],
      ['Our offices are in the United States, Canada, Japan, Germany and France.'],
      [''],
      [undefined],
    ])('sees no limit in "%s"', (text) => {
      expect(findStatedLimit(text)).toBeUndefined();
    });
  });
});
