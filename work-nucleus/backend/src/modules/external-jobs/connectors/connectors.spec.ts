import axios from 'axios';
import { NormalizerService } from '../services/normalizer.service';
import { AshbyConnector } from './ashby.connector';
import { GreenhouseConnector } from './greenhouse.connector';
import { JobicyConnector } from './jobicy.connector';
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
});
