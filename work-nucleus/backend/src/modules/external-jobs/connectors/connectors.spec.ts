import axios from 'axios';
import { NormalizerService } from '../services/normalizer.service';
import { AshbyConnector } from './ashby.connector';
import { CareerjetConnector } from './careerjet.connector';
import { GreenhouseConnector } from './greenhouse.connector';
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

  describe('sources that need a key', () => {
    const get = axios.get as jest.Mock;
    const withKey = { get: () => 'test-key' } as any;
    const refusal = (status: number, data: object) =>
      Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
    beforeEach(() => {
      jest.spyOn(global, 'setTimeout').mockImplementation(((done: () => void) => done()) as any);
    });
    afterEach(() => jest.restoreAllMocks());

    const job = { job_id: 'x1', job_title: 'Engineer', employer_name: 'Acme', job_apply_link: 'https://x.co/1' };

    it('JSearch: asks the current address for jobs in India', async () => {
      answerWith({ status: 'OK', data: { jobs: [job], cursor: null } });
      const { jobs, errors } = await new JSearchConnector(withKey).fetchJobs();
      expect(errors).toEqual([]);
      expect(jobs).toEqual([expect.objectContaining({ sourceId: 'js-x1', title: 'Engineer' })]);
      const [url, options] = get.mock.calls[0];
      expect(url).toBe('https://jsearch.p.rapidapi.com/search-v2');
      expect(options.params).toMatchObject({ country: 'in', num_pages: '1' });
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
      ['JSearch', JSearchConnector, 404, { message: "Endpoint '/search' does not exist" }],
      ['Careerjet', CareerjetConnector, 403, { error: 'Undeclared referrer.' }],
    ])('%s: stops at the first refusal and passes on the reason', async (_name, Connector, status, body) => {
      get.mockRejectedValue(refusal(status, body));
      const { errors } = await new Connector(withKey).fetchJobs();
      expect(get).toHaveBeenCalledTimes(1);
      expect(errors).toEqual([expect.stringContaining(`HTTP ${status}: ${Object.values(body)[0]}`)]);
    });

    it('goes on with the other searches after a passing problem', async () => {
      get.mockRejectedValueOnce(new Error('socket hang up')).mockResolvedValue({ data: { jobs: [] } });
      const { errors } = await new CareerjetConnector(withKey).fetchJobs();
      expect(errors).toEqual(['Careerjet (software engineer): socket hang up']);
      expect(get).toHaveBeenCalledTimes(10);
    });
  });
});
