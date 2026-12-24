import { findRepeatedBlocks, splitIntoBlocks } from './job-text.util';

describe('job-text.util', () => {
  describe('splitIntoBlocks()', () => {
    it('returns paragraphs, headings and list items as plain text', () => {
      const html =
        '<h3>The role</h3><p>Build <b>React</b>, <em>Node</em> apps.</p><ul><li>5+ years</li><li></li></ul>';
      expect(splitIntoBlocks(html)).toEqual(['The role', 'Build React, Node apps.', '5+ years']);
    });

    it('reads the escaped HTML that Greenhouse sends', () => {
      const html = '&lt;p&gt;We&amp;rsquo;re hiring&amp;nbsp;now&lt;/p&gt;&lt;p&gt;R&amp;amp;D &amp;#8211; Pune&lt;/p&gt;';
      expect(splitIntoBlocks(html)).toEqual(['We’re hiring now', 'R&D – Pune']);
    });

    it('drops scripts and characters the database cannot store', () => {
      expect(splitIntoBlocks('<script>alert(1)</script><p>Safe&#0;text &#xD800;</p>')).toEqual([
        'Safe text',
      ]);
    });

    it('keeps comparisons that only look like tags', () => {
      expect(splitIntoBlocks('Latency < 10 ms and > 5 ms')).toEqual(['Latency < 10 ms and > 5 ms']);
    });
  });

  describe('findRepeatedBlocks()', () => {
    const about = 'We are the leading platform for digital operations.';
    const jobs = ['Designer', 'Recruiter', 'Engineer', 'Analyst'].map((title) => ({
      title,
      blocks: [about, `You will work as ${title}.`],
    }));

    it('finds text used under many different titles', () => {
      expect([...findRepeatedBlocks(jobs, 'PagerDuty')]).toEqual([about.toLowerCase()]);
    });

    it('keeps the text of one role that is open in several cities', () => {
      const sameRole = jobs.map((job) => ({ ...job, title: 'Solutions Architect' }));
      expect(findRepeatedBlocks(sameRole, 'Elastic').size).toBe(0);
    });

    it('needs fewer repeats for text that opens with the company name', () => {
      const other = Array.from({ length: 40 }, (_, i) => ({ title: `Role ${i}`, blocks: [`Text ${i}`] }));
      const variant = ['A', 'B', 'C'].map((title) => ({
        title,
        blocks: ['Stripe is a financial platform.', 'Experience with Python'],
      }));
      expect([...findRepeatedBlocks([...other, ...variant], 'Stripe')]).toEqual([
        'stripe is a financial platform.',
      ]);
    });
  });
});
