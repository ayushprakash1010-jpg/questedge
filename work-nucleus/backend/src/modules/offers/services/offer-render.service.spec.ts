import { OfferStatus } from '@prisma/client';
import { OfferESignService } from './offer-esign.service';
import {
  extractPdfBlocks,
  normalizePdfText,
  renderOfferPdfBuffer,
} from './offer-pdf-renderer';
import { OfferRenderService } from './offer-render.service';

describe('Offer PDF Export (pdfkit)', () => {
  it('generates a valid PDF binary from offer HTML without Chromium', async () => {
    const buf = await renderOfferPdfBuffer({
      orgName: 'Acme & Co',
      candidateName: 'Priya Sharma',
      candidateEmail: 'priya@example.com',
      roleTitle: 'Senior Engineer',
      department: 'Platform',
      expiresAt: '2026-12-31',
      branding: { primaryColor: '#1d4ed8', fontFamily: 'Inter, sans-serif' },
      compensation: {
        currency: 'INR',
        fixedAnnual: '2400000',
        variableAnnual: '300000',
        joiningBonus: '100000',
        retentionBonus: '0',
      },
      bodyHtml: `
        <h2>Welcome to Acme</h2>
        <p>Dear Priya,</p>
        <p>Compensation includes ₹24,00,000 fixed salary.</p>
        <ul>
          <li>Flexible remote policy</li>
          <li>Health coverage</li>
        </ul>
        <script>alert("xss")</script>
      `,
    });

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(buf.toString('latin1')).toContain('%%EOF');
    expect(buf.length).toBeGreaterThan(800);
    // Regression check: footer drawing below margins.bottom must never emit phantom blank pages
    const pageCountMatches = buf.toString('latin1').match(/\/Type\s*\/Page\b/g) || [];
    expect(pageCountMatches).toHaveLength(1);
  });

  it('normalizes WinAnsi-unsupported symbols like ₹ and parses HTML blocks safely', () => {
    expect(normalizePdfText('₹50,000 — “Bonus”')).toBe('INR 50,000 -- "Bonus"');

    const blocks = extractPdfBlocks(
      `<h1>Title</h1><p>First<br/>Second</p><ul><li>Item &amp; 1</li></ul><hr/><script>bad()</script>`,
    );
    expect(blocks).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'paragraph', text: 'First\nSecond' },
      { kind: 'list', text: 'Item & 1' },
      { kind: 'rule', text: '' },
    ]);
  });

  it('OfferRenderService.render uploads a .pdf artifact with application/pdf ContentType', async () => {
    const prismaMock: any = {
      offer: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'offer-1',
          orgId: 'org-1',
          expiresAt: new Date('2026-12-15T00:00:00.000Z'),
          organization: { id: 'org-1', name: 'Acme Corp' },
          template: {
            body: '<p>Hello {{candidate.name}}, welcome as {{role.title}}.</p>',
            brandingJson: { primaryColor: '#0f172a' },
          },
          compensation: {
            currency: 'INR',
            fixedAnnual: { toString: () => '1800000' },
            variableAnnual: { toString: () => '200000' },
            joiningBonus: { toString: () => '0' },
            retentionBonus: { toString: () => '0' },
          },
          application: {
            candidate: { name: 'Aarav Patel', email: 'aarav@example.com' },
            hiringPlan: {
              title: 'Backend Hiring',
              designation: 'Staff Backend Engineer',
              department: 'Engineering',
            },
          },
          docVersions: [{ version: 2, s3Key: 'offers/org-1/offer-1/v2.html' }],
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      offerDocVersion: {
        create: jest.fn().mockResolvedValue({}),
      },
      $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
    };
    const configMock: any = {
      get: jest.fn((key: string) =>
        key === 'S3_BUCKET' ? 'questedge-test' : undefined,
      ),
    };

    const service = new OfferRenderService(prismaMock, configMock);
    const sendSpy = jest
      .spyOn((service as any).s3, 'send')
      .mockResolvedValue({});
    jest
      .spyOn(service, 'signedUrl')
      .mockResolvedValue('https://s3.example/signed');

    const res = await service.render('offer-1');

    // A name nobody can guess from the offer
    expect(res.s3Key).toMatch(/^offers\/org-1\/offer-1\/[0-9a-f-]{36}\.pdf$/);
    expect(res.version).toBe(3);
    expect(res.pdfUrl).toBe('https://s3.example/signed');

    const putCmd = sendSpy.mock.calls[0][0] as any;
    expect(putCmd.input.Key).toBe(res.s3Key);
    expect(putCmd.input.ContentType).toBe('application/pdf');
    expect(putCmd.input.Body.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Finalizing with AI/custom body mentioning "fixed annual" persists customBody and still keeps 1-page PDF + comp table
    const customRes = await service.render(
      'offer-1',
      'Dear Aarav,\n\nYour package includes a fixed annual salary of INR 18,00,000.',
    );
    expect(customRes.version).toBe(3);
    expect(prismaMock.offer.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          customBody:
            'Dear Aarav,\n\nYour package includes a fixed annual salary of INR 18,00,000.',
        }),
      }),
    );
  });

  it('OfferESignService re-renders legacy .html offer documents into .pdf before e-sign initiation', async () => {
    const prismaMock: any = {
      offer: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'offer-legacy',
          orgId: 'org-1',
          status: OfferStatus.APPROVED,
          candidateToken: 'tok-1',
          organization: { name: 'Acme Corp' },
          application: {
            candidate: {
              name: 'Neha Verma',
              email: 'neha@example.com',
              phone: null,
            },
            mandate: null,
            hiringPlan: {
              designation: 'Product Manager',
              organization: { name: 'Acme Corp' },
            },
          },
          signatureRequest: null,
          docVersions: [{ version: 1, s3Key: 'offers/org-1/offer-legacy/v1.html' }],
        }),
        update: jest.fn().mockResolvedValue({}),
      },
      eSignRequest: {
        upsert: jest.fn().mockResolvedValue({ id: 'es-1', status: 'SENT' }),
      },
    };
    const renderMock: any = {
      render: jest.fn().mockResolvedValue({
        s3Key: 'offers/org-1/offer-legacy/v2.pdf',
        pdfUrl: 'https://s3.example/v2.pdf',
        version: 2,
      }),
      getBuffer: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.3 mock')),
    };
    const providerMock = {
      name: 'digio',
      createSignRequest: jest.fn().mockResolvedValue({
        providerReqId: 'ref-1',
        signingUrl: 'https://sign.example/1',
      }),
    };
    const esignMock: any = {
      getProviderForOrg: jest.fn().mockResolvedValue(providerMock),
    };

    const service = new OfferESignService(
      prismaMock,
      esignMock,
      renderMock,
      {} as any,
      {} as any,
      {} as any,
    );

    await service.initiate('org-1', 'offer-legacy');

    expect(renderMock.render).toHaveBeenCalledWith('offer-legacy');
    expect(renderMock.getBuffer).toHaveBeenCalledWith(
      'offers/org-1/offer-legacy/v2.pdf',
    );
  });
});
