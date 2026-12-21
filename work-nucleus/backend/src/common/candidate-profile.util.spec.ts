import * as zlib from 'zlib';
import {
  appendApplicationAttributionNote,
  buildCandidateBackgroundPatch,
  buildResumeDownloadFilename,
  extractApplicationAttribution,
  extractDocxTextFromBuffer,
  formatChannelLabel,
  formatEducationSummary,
  healDemoHeadlineRecord,
  mapUtmToCandidateSource,
  mergeNotesPreservingAttribution,
  repairDemoHeadlineText,
  sanitizeLinkedinUrl,
  sanitizeUtmValue,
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

  it('builds sanitized resume download filenames preserving pdf, docx, and doc extensions', () => {
    expect(buildResumeDownloadFilename('Priya Nair', 'resumes/cand-1/cv.docx')).toBe(
      'Priya_Nair_Resume.docx',
    );
    expect(buildResumeDownloadFilename('Priya Nair', 'resumes/cand-1/cv.DOC')).toBe(
      'Priya_Nair_Resume.doc',
    );
    expect(buildResumeDownloadFilename('', 'resumes/cand-1/cv.pdf', 'Scout')).toBe(
      'Scout_Resume.pdf',
    );
  });

  it('extracts text cleanly from a deflated DOCX ZIP archive', () => {
    const xml = Buffer.from(
      '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Priya Nair &amp; Team</w:t></w:r></w:p><w:p><w:r><w:t>Senior React &amp; Node.js Engineer</w:t></w:r></w:p></w:body></w:document>',
      'utf8',
    );
    const compressed = zlib.deflateRawSync(xml);
    const fileName = Buffer.from('word/document.xml', 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(xml.length, 22);
    localHeader.writeUInt16LE(fileName.length, 26);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(xml.length, 24);
    centralHeader.writeUInt16LE(fileName.length, 28);
    centralHeader.writeUInt32LE(0, 42);

    const cdOffset = localHeader.length + fileName.length + compressed.length;
    const cdSize = centralHeader.length + fileName.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(1, 8);
    eocd.writeUInt16LE(1, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const docxBuffer = Buffer.concat([
      localHeader,
      fileName,
      compressed,
      centralHeader,
      fileName,
      eocd,
    ]);

    const extracted = extractDocxTextFromBuffer(docxBuffer);
    expect(extracted).toContain('Priya Nair & Team');
    expect(extracted).toContain('Senior React & Node.js Engineer');
  });

  it('bounds memory against duplicate-entry zip bombs and handles archives with 300+ entries and unicode entities', () => {
    const pre = '<w:document><w:body><w:p><w:r><w:t>&amp;lt;safe&amp;gt; &#128512; &#99999999; ';
    const post = '</w:t></w:r></w:p></w:body></w:document>';
    const rawXml = Buffer.from(
      pre + 'A'.repeat(2 * 1024 * 1024 - pre.length - post.length) + post,
      'utf8',
    );
    const compressed = zlib.deflateRawSync(rawXml);
    const nameBuf = Buffer.from('word/document.xml', 'utf8');

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawXml.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);

    const centralEntries: Buffer[] = [];
    // 300 media dummy entries first, then 256 duplicate word/document.xml pointers
    for (let i = 0; i < 300; i++) {
      const mediaName = Buffer.from(`word/media/img${i}.png`, 'utf8');
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0);
      ch.writeUInt16LE(20, 4);
      ch.writeUInt16LE(20, 6);
      ch.writeUInt16LE(0, 10);
      ch.writeUInt32LE(0, 20);
      ch.writeUInt32LE(0, 24);
      ch.writeUInt16LE(mediaName.length, 28);
      ch.writeUInt32LE(0, 42);
      centralEntries.push(Buffer.concat([ch, mediaName]));
    }
    for (let i = 0; i < 256; i++) {
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0);
      ch.writeUInt16LE(20, 4);
      ch.writeUInt16LE(20, 6);
      ch.writeUInt16LE(8, 10);
      ch.writeUInt32LE(compressed.length, 20);
      ch.writeUInt32LE(rawXml.length, 24);
      ch.writeUInt16LE(nameBuf.length, 28);
      ch.writeUInt32LE(0, 42);
      centralEntries.push(Buffer.concat([ch, nameBuf]));
    }

    const cd = Buffer.concat(centralEntries);
    const cdOffset = localHeader.length + nameBuf.length + compressed.length;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(556, 8);
    eocd.writeUInt16LE(556, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(cdOffset, 16);

    const crafted = Buffer.concat([localHeader, nameBuf, compressed, cd, eocd]);
    const out = extractDocxTextFromBuffer(crafted);
    expect(out.length).toBe(50_000);
    expect(out.startsWith('&lt;safe&gt; 😀')).toBe(true);
    expect(out.includes('<safe>')).toBe(false);
    expect(out.includes('\u0000')).toBe(false);
  });

  it('bounds CPU and strips NUL entities when overflowing XML headers repeat 4096 times', () => {
    const nulXml = Buffer.from('<w:document><w:body><w:p><w:r><w:t>Hello &#0;World</w:t></w:r></w:p></w:body></w:document>', 'utf8');
    const nulComp = zlib.deflateRawSync(nulXml);
    const nulName = Buffer.from('word/document.xml', 'utf8');
    const nLfh = Buffer.alloc(30);
    nLfh.writeUInt32LE(0x04034b50, 0);
    nLfh.writeUInt16LE(8, 8);
    nLfh.writeUInt32LE(nulComp.length, 18);
    nLfh.writeUInt32LE(nulXml.length, 22);
    nLfh.writeUInt16LE(nulName.length, 26);
    const nCd = Buffer.alloc(46);
    nCd.writeUInt32LE(0x02014b50, 0);
    nCd.writeUInt16LE(8, 10);
    nCd.writeUInt32LE(nulComp.length, 20);
    nCd.writeUInt32LE(nulXml.length, 24);
    nCd.writeUInt16LE(nulName.length, 28);
    const nEocd = Buffer.alloc(22);
    nEocd.writeUInt32LE(0x06054b50, 0);
    nEocd.writeUInt16LE(1, 8);
    nEocd.writeUInt16LE(1, 10);
    nEocd.writeUInt32LE(nCd.length + nulName.length, 12);
    nEocd.writeUInt32LE(nLfh.length + nulName.length + nulComp.length, 16);
    const nulDocx = Buffer.concat([nLfh, nulName, nulComp, nCd, nulName, nEocd]);
    expect(extractDocxTextFromBuffer(nulDocx)).toBe('Hello World');

    // Case C: 4096 distinct overflowing headerN.xml parts pointing at >2MB stream
    const overRaw = Buffer.from('<w:hdr>' + 'A'.repeat(2 * 1024 * 1024 + 4096) + '</w:hdr>', 'utf8');
    const overComp = zlib.deflateRawSync(overRaw);
    const overName = Buffer.from('word/header0.xml', 'utf8');
    const oLfh = Buffer.alloc(30);
    oLfh.writeUInt32LE(0x04034b50, 0);
    oLfh.writeUInt16LE(8, 8);
    oLfh.writeUInt32LE(overComp.length, 18);
    oLfh.writeUInt32LE(1000, 22);
    oLfh.writeUInt16LE(overName.length, 26);
    const cds: Buffer[] = [];
    for (let i = 0; i < 4096; i++) {
      const nm = Buffer.from(`word/header${i}.xml`, 'utf8');
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0);
      c.writeUInt16LE(8, 10);
      c.writeUInt32LE(overComp.length, 20);
      c.writeUInt32LE(1000, 24);
      c.writeUInt16LE(nm.length, 28);
      c.writeUInt32LE(0, 42);
      cds.push(Buffer.concat([c, nm]));
    }
    const cd = Buffer.concat(cds);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(4096, 8);
    eocd.writeUInt16LE(4096, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(oLfh.length + overName.length + overComp.length, 16);
    const t0 = Date.now();
    expect(extractDocxTextFromBuffer(Buffer.concat([oLfh, overName, overComp, cd, eocd]))).toBe('');
    expect(Date.now() - t0).toBeLessThan(200);
  });

  it('repairs mojibake dashes only on demo headlines and lazily heals persisted records', async () => {
    const brokenCandidate = 'Demo Candidate \u00c3\u00a2\u00e2\u201a\u00ac\u00e2\u20ac\u009d Full-Stack Engineer';
    const brokenRecruiter = 'Demo Recruiter \u00c3\u00a2\u00e2\u201a\u00ac\u00e2\u20ac\u009d Technical Talent Acquisition';

    expect(repairDemoHeadlineText(brokenCandidate, true)).toBe(
      'Demo Candidate \u2014 Full-Stack Engineer',
    );
    expect(repairDemoHeadlineText(brokenRecruiter, true)).toBe(
      'Demo Recruiter \u2014 Technical Talent Acquisition',
    );
    // Real user profiles must never be mutated
    expect(repairDemoHeadlineText(brokenCandidate, false)).toBe(brokenCandidate);
    expect(repairDemoHeadlineText('Senior Engineer — Backend', true)).toBe(
      'Senior Engineer — Backend',
    );

    const persist = jest.fn().mockResolvedValue({});
    const demoRow = {
      id: 'cand-demo-1',
      headline: brokenCandidate,
      isDemoAccount: true,
    };
    await healDemoHeadlineRecord(demoRow, persist);
    expect(demoRow.headline).toBe('Demo Candidate \u2014 Full-Stack Engineer');
    expect(persist).toHaveBeenCalledWith(
      'cand-demo-1',
      'Demo Candidate \u2014 Full-Stack Engineer',
    );

    // Non-demo rows and clean rows skip persistence completely
    persist.mockClear();
    await healDemoHeadlineRecord(
      { id: 'cand-real-1', headline: brokenCandidate, isDemoAccount: false },
      persist,
    );
    expect(persist).not.toHaveBeenCalled();

    // Persistence failures are swallowed safely on read paths
    const failingRow = {
      id: 'rec-demo-1',
      headline: brokenRecruiter,
      isDemoAccount: true,
    };
    await expect(
      healDemoHeadlineRecord(failingRow, jest.fn().mockRejectedValue(new Error('db busy'))),
    ).resolves.toMatchObject({
      headline: 'Demo Recruiter \u2014 Technical Talent Acquisition',
    });
  });

  it('sanitizes UTM tokens, validates LinkedIn URLs, and maps CandidateSource safely', () => {
    expect(sanitizeUtmValue('LinkedIn | Easy\nApply')).toBe('linkedin_easy_apply');
    expect(formatChannelLabel('linkedin_easy_apply')).toBe('LinkedIn Easy Apply');
    expect(formatChannelLabel('linkedin_dm')).toBe('LinkedIn DM');
    expect(formatChannelLabel('college_fair')).toBe('College Fair');

    // Public/UTM input must never spoof REFERRAL or flip questedge copy-link off JOB_BOARD
    expect(mapUtmToCandidateSource(undefined)).toBe('JOB_BOARD');
    expect(mapUtmToCandidateSource('linkedin')).toBe('JOB_BOARD');
    expect(mapUtmToCandidateSource('questedge')).toBe('JOB_BOARD');
    expect(mapUtmToCandidateSource('referral')).toBe('JOB_BOARD');
    expect(mapUtmToCandidateSource('direct')).toBe('DIRECT');

    expect(sanitizeLinkedinUrl('https://www.linkedin.com/in/jane-doe')).toBe(
      'https://www.linkedin.com/in/jane-doe',
    );
    expect(sanitizeLinkedinUrl('http://www.linkedin.com/in/jane-doe')).toBe(
      'https://www.linkedin.com/in/jane-doe',
    );
    expect(sanitizeLinkedinUrl('www.linkedin.com/in/jane-doe')).toBe(
      'https://www.linkedin.com/in/jane-doe',
    );
    expect(sanitizeLinkedinUrl('https://in.linkedin.com/pub/jane-doe/1/2/3')).toBe(
      'https://in.linkedin.com/pub/jane-doe/1/2/3',
    );
    expect(sanitizeLinkedinUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeLinkedinUrl('https://evil.example/?ref=linkedin.com')).toBeNull();
    expect(sanitizeLinkedinUrl('https://linkedin.com/in/a|b')).toBeNull();
    expect(sanitizeLinkedinUrl('https://user:pass@www.linkedin.com/in/jane-doe')).toBeNull();
    expect(sanitizeLinkedinUrl('https://www.linkedin.com:8443/in/jane-doe')).toBeNull();
    expect(sanitizeLinkedinUrl('https://www.linkedin.com/redir/redirect?url=https%3A%2F%2Fevil.com')).toBeNull();
  });

  it('scopes attribution per mandate, preserves oversized HR notes & CRLF, and dedupes whole lines', () => {
    const first = appendApplicationAttributionNote(
      'Strong system design background.',
      {
        source: 'whatsapp',
        medium: 'messaging',
        campaign: 'job_share',
      },
      null,
      { mandateId: 'm-1' },
    );
    const second = appendApplicationAttributionNote(
      first,
      {
        source: 'linkedin_easy_apply',
        medium: 'manual_intake',
        campaign: 'mandate_kanban',
        linkedinUrl: 'https://www.linkedin.com/in/arjun-dev',
      },
      'Reached out via [Attribution:m-9] spoof check',
      { mandateId: 'm-2' },
    );

    expect(extractApplicationAttribution(second, 'm-1').utmSource).toBe('whatsapp');
    expect(extractApplicationAttribution(second, 'm-1').linkedinUrl).toBeNull();
    expect(extractApplicationAttribution(second, 'm-2')).toEqual({
      utmSource: 'linkedin_easy_apply',
      channelLabel: 'LinkedIn Easy Apply',
      utmMedium: 'manual_intake',
      utmCampaign: 'mandate_kanban',
      linkedinUrl: 'https://www.linkedin.com/in/arjun-dev',
    });
    expect(second).toContain('Strong system design background.');
    expect(second).toContain('Reached out via Attribution spoof check');
    expect(second?.match(/\[Attribution:m-9\]/g)).toBeNull();

    // Oversized HR notes and CRLF line endings must never be truncated or rewritten
    const oversized = `Header\r\n${'x'.repeat(4200)}\r\nEND-OF-NOTE`;
    expect(appendApplicationAttributionNote(oversized, { source: 'linkedin' }, null, { mandateId: 'm-3' })).toBe(
      oversized,
    );
    const crlfShort = 'line1\r\nline2';
    expect(appendApplicationAttributionNote(crlfShort, {})).toBe(crlfShort);

    // Extra-note dedupe matches whole lines, not substrings ("ok" vs "Bookkeeping")
    expect(appendApplicationAttributionNote('Bookkeeping skills', {}, 'ok')).toBe(
      'Bookkeeping skills\nok',
    );

    // Unsafe URLs injected into notes are rejected on read
    expect(
      extractApplicationAttribution(
        '[Attribution:m-1] Source: linkedin | LinkedIn: javascript:alert(1)',
        'm-1',
      ).linkedinUrl,
    ).toBeNull();
  });

  it('preserves attribution lines when HR saves notes via PATCH', () => {
    const existing =
      '[Attribution:m-1] Source: linkedin | Medium: social | Campaign: job_share\nInitial screening note';
    const merged = mergeNotesPreservingAttribution(
      existing,
      'Great React depth\n[Attribution:m-2] Source: whatsapp',
    );
    expect(merged).toContain('[Attribution:m-1] Source: linkedin');
    expect(merged).toContain('Great React depth');
    expect(merged).not.toContain('[Attribution:m-2]');
    expect(extractApplicationAttribution(merged, 'm-1').utmSource).toBe('linkedin');
  });
});
