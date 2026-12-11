import {
  buildCandidateBackgroundPatch,
  formatEducationSummary,
} from './candidate-profile.util';

describe('candidate-profile.util', () => {
  it('formats education values from strings, arrays, JSON, and objects', () => {
    expect(formatEducationSummary(null)).toBeNull();
    expect(formatEducationSummary('  MBA in HR  ')).toBe('MBA in HR');
    expect(
      formatEducationSummary([
        'MBA (Sister Nivedita University)',
        'B.A. (Calcutta University)',
      ]),
    ).toBe('MBA (Sister Nivedita University) · B.A. (Calcutta University)');
    expect(
      formatEducationSummary([
        { degree: 'MBA', field: 'HR', institution: 'SNU', year: 2026 },
      ]),
    ).toBe('MBA in HR — SNU, 2026');
    expect(
      formatEducationSummary('["B.Tech CSE", "M.Tech AI"]'),
    ).toBe('B.Tech CSE · M.Tech AI');
  });

  it('only backfills missing candidate fields and rejects invalid numbers', () => {
    const patch = buildCandidateBackgroundPatch(
      {
        currentRole: 'Existing Role',
        currentCompany: null,
        experienceYears: null,
        education: '',
        expectedCtc: 900000,
        noticePeriodDays: null,
      },
      {
        currentRole: 'Overwrite Attempt',
        currentCompany: 'Work India',
        experienceYears: 4.24,
        education: 'MBA — SNU',
        expectedCtc: 1500000,
        noticePeriodDays: 30,
      },
    );

    expect(patch).toEqual({
      currentCompany: 'Work India',
      education: 'MBA — SNU',
      experienceYears: 4.2,
      noticePeriodDays: 30,
    });
    expect(patch.currentRole).toBeUndefined();
    expect(patch.expectedCtc).toBeUndefined();
  });
});
