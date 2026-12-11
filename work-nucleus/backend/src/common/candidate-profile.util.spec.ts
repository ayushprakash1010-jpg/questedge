import * as zlib from 'zlib';
import {
  buildCandidateBackgroundPatch,
  buildResumeDownloadFilename,
  extractDocxTextFromBuffer,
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
  });
});
