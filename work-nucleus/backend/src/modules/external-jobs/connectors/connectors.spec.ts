import axios from 'axios';
import { NormalizerService } from '../services/normalizer.service';
import { AshbyConnector } from './ashby.connector';
import { GreenhouseConnector } from './greenhouse.connector';
import { HimalayasConnector, getLinkToCheck } from './himalayas.connector';
import { JobicyConnector } from './jobicy.connector';
import { JSearchConnector } from './jsearch.connector';
import { LeverConnector } from './lever.connector';
import { RemoteOKConnector } from './remoteok.connector';

jest.mock('axios');

/** Field names and values follow real answers of each job board. */
describe('external job connectors', () => {
  const normalizer = new NormalizerService();
  const answerWith = (data: unknown) => (axios.get as jest.Mock).mockResolvedValue({ data });

  afterEach(() => jest.resetAllMocks());

  describe('Greenhouse', () => {
    const fetchOne = async (job: object) => {
      answerWith({ jobs: [{ id: 1, title: 'Engineer', absolute_url: 'https://x.co/1', ...job }] });
      const [raw] = await new GreenhouseConnector().fetchJobsForCompany('scaleai');
      return raw;
    };

    it('uses the real company name and keeps the slug', async () => {
      const raw = await fetchOne({ company_name: 'Scale AI ', location: { name: 'Pune' } });
      expect(raw).toMatchObject({ companyName: 'Scale AI', companySlug: 'scaleai' });
      expect((await fetchOne({})).companyName).toBe('scaleai');
    });

    it('takes the place from the offices when the location only names a work style', async () => {
      const raw = await fetchOne({
        location: { name: 'Hybrid' },
        offices: [{ name: 'Bangalore, India' }, { name: 'Bangalore, India' }],
      });
      expect(raw).toMatchObject({ locationRaw: 'Bangalore, India', workplaceType: 'Hybrid' });
      expect(normalizer.normalize(raw, 'greenhouse')).toMatchObject({
        location: 'Bengaluru, Karnataka',
        country: 'IN',
        isRemote: false,
      });
    });

    it('does not treat a plain "Remote" as open when the office names a country', async () => {
      const raw = await fetchOne({ location: { name: 'Remote' }, offices: [{ name: 'Canada' }] });
      expect(normalizer.normalize(raw, 'greenhouse').country).toBe('CA');
    });
  });

  describe('Lever', () => {
    const fetchOne = async (job: object) => {
      answerWith([{ id: 'a1', text: 'Engineer', applyUrl: 'https://jobs.lever.co/a1', ...job }]);
      const [raw] = await new LeverConnector().fetchJobsForCompany('paytm');
      return raw;
    };

    it('reads the country, workplace, all cities and the separate requirement lists', async () => {
      const raw = await fetchOne({
        country: 'IN',
        workplaceType: 'hybrid',
        categories: {
          location: 'Noida, Uttar Pradesh',
          allLocations: ['Noida, Uttar Pradesh', 'Bangalore, Karnataka'],
          commitment: 'On-roll',
        },
        description: '<div>Own the payments platform.</div>',
        lists: [{ text: 'Skills & tools', content: '<li>Java, Spring and Kafka</li>' }],
      });
      expect(normalizer.normalize(raw, 'lever')).toMatchObject({
        location: 'Noida, Uttar Pradesh; Bengaluru, Karnataka',
        city: 'Noida',
        country: 'IN',
        workplaceType: 'Hybrid',
        isRemote: false,
        employmentType: 'FullTime',
        descriptionPlain: 'Own the payments platform. Skills & tools Java, Spring and Kafka',
        extractedSkills: expect.arrayContaining(['Java', 'Spring', 'Kafka']),
      });
    });

    it('reads pay and treats 0 as "not given"', async () => {
      const pay = { currency: 'INR', interval: 'per-month-salary' };
      const raw = await fetchOne({ salaryRange: { ...pay, min: 25000, max: 40000 } });
      expect(normalizer.normalize(raw, 'lever')).toMatchObject({
        salaryMin: 25000,
        salaryMax: 40000,
        salaryCurrency: 'INR',
        salaryPeriod: 'MONTH',
      });
      expect((await fetchOne({ salaryRange: { ...pay, min: 0, max: 0 } })).salaryMin).toBeUndefined();
    });
  });

  describe('Ashby', () => {
    const fetchOne = async (job: object) => {
      answerWith({ jobs: [{ id: 'b1', title: 'Engineer', jobUrl: 'https://x.co/b1', ...job }] });
      const [raw] = await new AshbyConnector().fetchJobsForCompany('baseten');
      return raw;
    };

    it('reads the address, other locations and salary', async () => {
      const raw = await fetchOne({
        location: 'Remote',
        secondaryLocations: [{ location: 'Remote - Canada' }],
        address: {
          postalAddress: { addressLocality: 'New York', addressCountry: 'United States' },
        },
        workplaceType: 'Remote',
        compensation: {
          scrapeableCompensationSalarySummary: '$165K - $330K',
          summaryComponents: [
            { compensationType: 'EquityPercentage', minValue: 0.1 },
            {
              compensationType: 'Salary',
              interval: '1 YEAR',
              currencyCode: 'USD',
              minValue: 165000,
              maxValue: 330000,
            },
          ],
        },
      });
      expect(raw).toMatchObject({ locationRaw: 'Remote; Remote - Canada', city: 'New York' });
      expect(normalizer.normalize(raw, 'ashby')).toMatchObject({
        country: 'CA',
        salaryMin: 165000,
        salaryMax: 330000,
        salaryCurrency: 'USD',
        salaryPeriod: 'YEAR',
        salaryRaw: '$165K - $330K',
      });
    });

    it('does not call a hybrid job remote although Ashby flags it', async () => {
      const raw = await fetchOne({ location: 'San Francisco', isRemote: true, workplaceType: 'Hybrid' });
      expect(raw).toMatchObject({ isRemote: false, workplaceType: 'Hybrid' });
    });
  });

  it('Jobicy: reads the salary fields the API really sends', async () => {
    answerWith({
      jobs: [
        {
          id: 7,
          jobTitle: 'Writer',
          url: 'https://jobicy.com/7',
          salaryMin: 4000,
          salaryMax: 5000,
          salaryCurrency: 'USD',
          salaryPeriod: 'monthly',
        },
      ],
    });
    const { jobs } = await new JobicyConnector().fetchJobs();
    expect(normalizer.normalize(jobs[0], 'jobicy')).toMatchObject({
      salaryMin: 4000,
      salaryMax: 5000,
      salaryPeriod: 'MONTH',
      country: 'WW',
    });
  });

  it('RemoteOK: drops the changing sentence that carries our server address', async () => {
    const withWord = (word: string, tag: string) => [
      { legal: 'notice' },
      {
        id: 9,
        position: 'Engineer',
        url: 'https://remoteok.com/9',
        description: `<p>Build things.</p><br/><br/>Please mention the word **${word}** and tag ${tag} when applying to show you read the job post completely (#${tag}).`,
      },
    ];
    const fetchOne = async () => (await new RemoteOKConnector().fetchJobs()).jobs[0];

    answerWith(withWord('BRAVE', 'RMTI3LjAuMC4x'));
    const first = await fetchOne();
    answerWith(withWord('CALM', 'RMTAuMC4wLjE='));
    const second = await fetchOne();

    expect(first.descriptionHtml).toBe('<p>Build things.</p>');
    expect(normalizer.normalize(first, 'remoteok').contentHash).toBe(
      normalizer.normalize(second, 'remoteok').contentHash,
    );
  });

  describe('RemoteOK: text that was encoded twice', () => {
    /** What the feed makes of a correct text. */
    const twice = (text: string) => Buffer.from(text, 'utf8').toString('latin1');
    const fetchOne = async (job: object) => {
      answerWith([{ legal: 'notice' }, { id: 9, position: 'Engineer', url: 'https://remoteok.com/9', ...job }]);
      return (await new RemoteOKConnector().fetchJobs()).jobs[0];
    };
    const read = async (description: string) => (await fetchOne({ description })).descriptionHtml;

    it('repairs every text of the job and keeps its id and link', async () => {
      const raw = await fetchOne({
        position: 'Engineer \u00e2\u0080\u0093 Payments',
        company: twice('Café Zoë'),
        location: twice('São Paulo'),
        tags: [twice('naïve'), 'java'],
        description: '<p>\u00c2\u00b7\u00c2\u00a0We\u00e2\u0080\u0099re hiring</p>',
      });
      expect(raw).toMatchObject({
        sourceId: '9',
        title: 'Engineer – Payments',
        companyName: 'Café Zoë',
        locationRaw: 'São Paulo',
        tags: ['naïve', 'java'],
        descriptionHtml: '<p>·\u00a0We’re hiring</p>',
        applyUrl: 'https://remoteok.com/9',
      });
    });

    it.each(['₹20 LPA', '“quotes” – €50', 'Škoda', 'हिंदी', '🚀 launch', 'Zażółć gęślą jaźń'])('repairs %s', async (text) => {
      expect(await read(twice(`It’s ${text}`))).toBe(`It’s ${text}`);
    });

    it.each([
      'Café, über, naïve, São Paulo, Zoë',
      '₹20 LPA – “great” pay… 🚀',
      'CAFÉ\u00a0BAR «RÉSUMÉ» ÜBER\u00a0UNS 25\u00b0C',
      'DESCRIÇÃO DA FUNÇÃO\u00a0',
      'plain text',
    ])('leaves correct text alone: %s', async (text) => {
      expect(await read(text)).toBe(text);
    });

    it('repairs only the broken part of a mixed text', async () => {
      expect(await read('Café in Zürich, ₹20 LPA: we\u00e2\u0080\u0099re\u00c2\u00a0hiring')).toBe(
        'Café in Zürich, ₹20 LPA: we’re\u00a0hiring',
      );
      // A sequence that was cut off cannot be read, so it stays.
      expect(await read('Caf\u00c3\u00a9 and \u00e2\u0080')).toBe('Café and \u00e2\u0080');
    });
  });

  describe('Himalayas', () => {
    const get = axios.get as jest.Mock;
    const link = (id: number | string) => `https://himalayas.app/companies/acme/jobs/${id}`;
    const job = (id: number | string, more: object = {}) => ({
      guid: link(id),
      applicationLink: `${link(id)}?utm_source=api`,
      title: `Engineer ${id}`,
      companyName: 'Acme',
      locationRestrictions: ['India'],
      ...more,
    });
    const pageOf = (count: number, start: number) => ({
      data: { jobs: Array.from({ length: count }, (_, i) => job(start + i)) },
    });
    const fetchJobs = () => new HimalayasConnector().fetchJobs();
    const fetchOne = async (more: object) => {
      get.mockResolvedValueOnce({ data: { jobs: [job('a', more)] } }).mockResolvedValueOnce({ data: { jobs: [] } });
      return normalizer.normalize((await fetchJobs()).jobs[0], 'himalayas');
    };
    beforeEach(() => {
      jest.spyOn(global, 'setTimeout').mockImplementation(((done: () => void) => done()) as any);
    });
    afterEach(() => jest.restoreAllMocks());

    it('asks for the newest jobs that name India, and stops at 120', async () => {
      get.mockImplementation(async (_url, { params }) => pageOf(20, params.page * 20));
      const { jobs, totalFetched, errors } = await fetchJobs();
      expect(errors).toEqual([]);
      expect([jobs.length, totalFetched]).toEqual([120, 120]);
      expect(get).toHaveBeenCalledTimes(6);
      expect(get.mock.calls[0]).toEqual([
        'https://himalayas.app/jobs/api/search',
        expect.objectContaining({
          params: { country: 'IN', exclude_worldwide: true, ai_training: 'hide', sort: 'recent', page: 1 },
        }),
      ]);
    });

    it('never asks for more than 7 pages, and skips jobs it has seen', async () => {
      get.mockResolvedValue(pageOf(20, 1));
      expect((await fetchJobs()).jobs).toHaveLength(20);
      expect(get).toHaveBeenCalledTimes(7);
    });

    it('goes on after a short page and stops at an empty one', async () => {
      get.mockResolvedValueOnce(pageOf(3, 1)).mockResolvedValueOnce(pageOf(2, 10)).mockResolvedValue(pageOf(0, 0));
      expect((await fetchJobs()).jobs).toHaveLength(5);
      expect(get).toHaveBeenCalledTimes(3);
    });

    it('keeps the pages it has read when a later one fails, and reports the reason', async () => {
      const limit = { response: { status: 429, data: { message: 'Too many requests' } } };
      get.mockResolvedValueOnce(pageOf(20, 1)).mockRejectedValueOnce(limit);
      const { jobs, errors } = await fetchJobs();
      expect(jobs).toHaveLength(20);
      expect(errors).toEqual(['Himalayas: HTTP 429: Too many requests']);
      get.mockResolvedValueOnce({ data: '<html>' });
      expect((await fetchJobs()).errors).toEqual(['Himalayas: Unexpected response format']);
    });

    it('keeps the apply link exactly as given: it is also the link back to Himalayas', async () => {
      // The address of the employer is offered here to prove that it is never used.
      const stored = await fetchOne({ applyUrl: 'https://boards.greenhouse.io/acme/1', url: 'https://acme.com' });
      expect(stored).toMatchObject({
        sourceName: 'himalayas',
        sourceId: link('a'),
        applyUrl: `${link('a')}?utm_source=api`,
        isActive: true,
      });
    });

    it('skips a job without an apply link', async () => {
      get.mockResolvedValueOnce({ data: { jobs: [job(1, { applicationLink: '' }), job(2)] } }).mockResolvedValue(pageOf(0, 0));
      expect((await fetchJobs()).jobs.map((j) => j.sourceId)).toEqual([link(2)]);
    });

    it('stores a remote job in India with its dates, pay and type', async () => {
      const stored = await fetchOne({
        employmentType: 'Contractor',
        minSalary: 13,
        maxSalary: 54,
        currency: 'USD',
        salaryPeriod: 'hourly',
        categories: ['Machine-Learning'],
        pubDate: 1798130613,
        expiryDate: 1803314612,
      });
      expect(stored).toMatchObject({
        location: 'India (Remote)',
        country: 'IN',
        workplaceType: 'Remote',
        employmentType: 'Contract',
        salaryMin: 13,
        salaryMax: 54,
        salaryCurrency: 'USD',
        salaryPeriod: 'HOUR',
        tags: ['Machine Learning'],
        extractedSkills: ['Machine Learning'],
        postedAt: new Date(1798130613000),
        expiresAt: new Date(1803314612000),
      });
    });

    it('names India first and shortens long lists of countries', async () => {
      const countries = ['Albania', 'Brazil', 'India', 'Japan', 'Kenya'];
      expect(await fetchOne({ locationRestrictions: countries })).toMatchObject({
        location: 'India and 4 other countries (Remote)',
        country: 'IN',
      });
      expect((await fetchOne({ locationRestrictions: ['Austria', 'India'] })).location).toBe('India, Austria (Remote)');
      expect((await fetchOne({ locationRestrictions: [] })).country).toBe('WW');
    });

    it('checks a job at the address made for that, and leaves other links alone', () => {
      const checkLink = 'https://himalayas.app/jobs/api/companies/acme/jobs/a';
      expect(getLinkToCheck(`${link('a')}?utm_source=api`)).toBe(checkLink);
      expect(getLinkToCheck(link('a'))).toBe(checkLink);
      for (const other of [
        'https://remoteok.com/9?x=1',
        'https://himalayas.app/advice',
        'https://himalayas.app.evil.com/companies/acme/jobs/a',
      ]) {
        expect(getLinkToCheck(other)).toBe(other);
      }
    });
  });

  describe('sources that need a key', () => {
    const get = axios.get as jest.Mock;
    const withKey = { get: () => 'test-key' } as any;
    const refusal = (status: number, data: object) =>
      Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
    beforeEach(() => {
      jest.spyOn(global, 'setTimeout').mockImplementation(((done: () => void) => done()) as any);
      setDay(0);
    });
    afterEach(() => jest.restoreAllMocks());

    const DAY = 24 * 60 * 60 * 1000;
    /** 6:00 UTC, when the daily sync runs. Day 0 starts with the first two searches. */
    const setDay = (day: number, hour = 6) =>
      jest.spyOn(Date, 'now').mockReturnValue((20_811 + day) * DAY + hour * 60 * 60 * 1000);

    const job = { job_id: 'x1', job_title: 'Engineer', employer_name: 'Acme', job_apply_link: 'https://x.co/1' };

    it('JSearch: asks the current address for jobs in India', async () => {
      answerWith({ status: 'OK', data: { jobs: [job], cursor: null } });
      const { jobs, errors } = await new JSearchConnector(withKey).fetchJobs();
      expect(errors).toEqual([]);
      expect(jobs).toEqual([expect.objectContaining({ sourceId: 'js-x1', title: 'Engineer' })]);
      const [url, options] = get.mock.calls[0];
      expect(url).toBe('https://jsearch.p.rapidapi.com/search-v2');
      expect(options.params).toMatchObject({ country: 'in', num_pages: '1', date_posted: 'week' });
    });

    it('JSearch: runs two searches a day, and all six within three days', async () => {
      get.mockResolvedValue({ data: { data: { jobs: [] } } });
      const searchesOn = async (day: number, hour?: number) => {
        setDay(day, hour);
        get.mockClear();
        await new JSearchConnector(withKey).fetchJobs();
        return get.mock.calls.map(([, { params }]) => params.query);
      };
      const days = [await searchesOn(0), await searchesOn(1), await searchesOn(2)];
      expect(days).toEqual([
        ['software engineer India', 'frontend developer India'],
        ['backend developer India', 'data scientist Bangalore'],
        ['product manager India', 'full stack developer India'],
      ]);
      expect(await searchesOn(3)).toEqual(days[0]);
      // A manual sync later that day repeats the same two.
      expect(await searchesOn(0, 23)).toEqual(days[0]);
    });

    it('JSearch: still reads the older answer, and reports one it does not know', async () => {
      answerWith({ data: [job] });
      expect((await new JSearchConnector(withKey).fetchJobs()).jobs).toHaveLength(1);
      answerWith({ data: { results: [] } });
      const { jobs, errors } = await new JSearchConnector(withKey).fetchJobs();
      expect(jobs).toEqual([]);
      expect(errors[0]).toBe('JSearch (software engineer India): Unexpected response format');
    });

    it.each([
      [401, { message: 'Invalid API key' }],
      [403, { message: 'You are not subscribed to this API.' }],
      [404, { message: "Endpoint '/search' does not exist" }],
    ])('JSearch: stops at the first refusal (%s) and passes on the reason', async (status, body) => {
      get.mockRejectedValue(refusal(status, body));
      const { errors } = await new JSearchConnector(withKey).fetchJobs();
      expect(get).toHaveBeenCalledTimes(1);
      expect(errors).toEqual([expect.stringContaining(`HTTP ${status}: ${Object.values(body)[0]}`)]);
    });

    it('JSearch: goes on with the other search after a passing problem', async () => {
      get.mockRejectedValueOnce(new Error('socket hang up')).mockResolvedValue({ data: { data: [] } });
      const { errors } = await new JSearchConnector(withKey).fetchJobs();
      expect(errors).toEqual(['JSearch (software engineer India): socket hang up']);
      expect(get).toHaveBeenCalledTimes(2);
    });
  });
});
