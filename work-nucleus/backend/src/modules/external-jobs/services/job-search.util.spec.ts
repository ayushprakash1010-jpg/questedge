import { matchesWholeWords, readSearch, searchTermClauses } from './job-search.util';

describe('job-search.util', () => {
  const words = (text: string) => readSearch(text).map((term) => term.word);
  const finds = (search: string, job: object) => matchesWholeWords(job, readSearch(search));

  describe('readSearch()', () => {
    it('keeps at most four useful words', () => {
      expect(words('React jobs in Pune')).toEqual(['react', 'pune']);
      expect(words('  ')).toEqual([]);
      expect(words('one two three four five')).toHaveLength(4);
      // Better than an empty search.
      expect(words('jobs in')).toEqual(['jobs', 'in']);
    });

    it.each([
      ['golang', 'Go'],
      ['nodejs', 'Node.js'],
      ['ml', 'Machine Learning'],
      ['aws', 'AWS'],
      ['aws', 'Aws'],
      ['sql', 'Postgresql'],
    ])('knows that "%s" can be stored as the skill "%s"', (typed, stored) => {
      expect(readSearch(typed)[0].skills).toContain(stored);
    });

    it('recognises a skill of two words from both of them', () => {
      for (const term of readSearch('machine learning')) {
        expect(term.skills).toContain('Machine Learning');
      }
      expect(readSearch('react developer')[0].skills).not.toContain('React Native');
    });
  });

  describe('searchTermClauses()', () => {
    const clausesFor = (text: string) => JSON.stringify(searchTermClauses(readSearch(text)[0]));

    it('looks at title, company, department, place and skills, never at descriptions', () => {
      const clauses = searchTermClauses(readSearch('kafka')[0]);
      expect(new Set(clauses.flatMap(Object.keys))).toEqual(
        new Set(['title', 'companyName', 'department', 'location', 'extractedSkills']),
      );
    });

    it('also looks for the current name of a city and for the other spelling of a job', () => {
      expect(clausesFor('bangalore')).toContain('"location":{"contains":"Bengaluru"');
      expect(clausesFor('fullstack')).toContain('"title":{"contains":"full stack"');
      expect(clausesFor('developer')).toContain('"title":{"contains":"engineer"');
    });

    it('finds jobs that only name an Indian city when someone types "india"', () => {
      expect(clausesFor('india')).toContain('{"country":"IN"}');
    });
  });

  describe('matchesWholeWords()', () => {
    it.each([
      ['ai', { title: 'Retail Sales Manager', location: 'Mumbai, Maharashtra' }],
      ['hr', { title: 'Chrome Platform Lead' }],
      ['rust', { title: 'Head of Trust and Safety' }],
      ['go', { companyName: 'Google', department: 'Governance' }],
      ['java', { title: 'JavaScript Developer', extractedSkills: ['Javascript'] }],
      ['Java', { title: 'JavaScript Developer' }],
      ['intern', { title: 'Senior Internal Audit Analyst' }],
    ])('"%s" does not find %j', (search, job) => {
      expect(finds(search, job)).toBe(false);
    });

    it.each([
      ['ai', { title: 'Senior AI/ML Engineer' }],
      ['ai', { title: 'Data Scientist', extractedSkills: ['Ai'] }],
      ['hr', { department: 'HR & Admin' }],
      ['golang', { title: 'Backend Engineer', extractedSkills: ['Go'] }],
      ['java', { title: 'Senior Java Developer' }],
      ['c++', { title: 'C++ Engineer' }],
      ['.net', { title: 'ASP.NET Developer' }],
      ['dev', { title: 'Software Developer' }],
      ['test', { title: 'Software Testing Lead' }],
      ['blr', { title: 'Designer', location: 'Bengaluru, Karnataka' }],
      ['intern', { title: 'Marketing Internship' }],
      ['front end', { title: 'Senior Frontend Engineer' }],
      ['dev ops', { title: 'DevOps Engineer' }],
    ])('"%s" finds %j', (search, job) => {
      expect(finds(search, job)).toBe(true);
    });

    it('leaves longer words to the database', () => {
      expect(readSearch('engineer react')).toEqual([
        expect.not.objectContaining({ wholeWord: expect.anything() }),
        expect.not.objectContaining({ wholeWord: expect.anything() }),
      ]);
    });
  });
});
