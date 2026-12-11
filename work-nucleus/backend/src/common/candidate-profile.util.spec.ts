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
});
