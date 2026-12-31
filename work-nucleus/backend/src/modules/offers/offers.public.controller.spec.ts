import { ValidationPipe } from '@nestjs/common';
import { prismaTable } from '../../../test/mocks/prisma-rows';
import { CreateOfferDto } from './dto/create-offer.dto';
import { OffersPublicController } from './offers.public.controller';
import { OffersService } from './offers.service';

/** Every value the public offer page must never receive contains "QZ". */
const SECRET = /qz/i;

const compensation = {
  fixedAnnual: '1800000',
  variableAnnual: '200000',
  joiningBonus: '0',
  retentionBonus: '0',
  currency: 'INR',
};
const offerRow = {
  id: 'offer-1',
  orgId: 'QZ-org',
  status: 'SENT',
  candidateToken: 'tok',
  employerDisplayName: 'Confidential Lender',
  expiresAt: null,
  acceptedAt: null,
  declinedAt: null,
  customBody: 'Dear Asha',
  generatedDocUrl: 'offers/QZ-org/offer-1/v2.pdf',
  createdById: 'QZ-user',
  approvalChain: [{ role: 'HR', userId: 'QZ-approver', comment: 'QZCLIENT agreed to pay more' }],
  negotiationLog: [{ type: 'NOTE', comment: 'QZ will go up to 20L' }],
  organization: { id: 'QZ-org', name: 'QZACCOUNT' },
  template: { id: 'QZ-template', name: 'QZCLIENT letter', brandingJson: { note: 'QZ' } },
  compensation: { ...compensation, id: 'QZ-comp', orgId: 'QZ-org', esop: 'QZ', breakup: { note: 'QZ' } },
  signatureRequest: { id: 'QZ-sign', status: 'SENT', sentAt: null, signedAt: null, raw: 'QZ' },
  application: {
    id: 'QZ-app',
    selectionNotes: 'QZCLIENT liked them',
    candidate: { id: 'QZ-cand', name: 'Asha Rao', email: 'asha@example.com', phone: 'QZ' },
    hiringPlan: { id: 'QZ-plan', title: 'QZCLIENT plan', designation: 'QZ-0004 Area Manager', department: 'Sales' },
    mandate: {
      title: 'Area Manager',
      hideClientIdentity: true,
      displayCompanyName: 'Confidential Lender',
      organization: { id: 'QZ-org', name: 'QZACCOUNT' },
      clientCompany: { id: 'QZ-client', name: 'QZCLIENT' },
      partnerAgency: { name: 'QZAGENCY' },
    },
  },
};

const acceptedAt = new Date('2026-12-29T09:00:00Z');
const signedUrl = jest.fn(async () => 'https://files.example/letter');
const controller = new OffersPublicController(
  new OffersService({ offer: prismaTable([offerRow]) } as any, {} as any, {} as any),
  { signedUrl } as any,
  { acceptViaPortal: async () => ({ ...offerRow, status: 'ACCEPTED', acceptedAt }) } as any,
);

describe('OffersPublicController', () => {
  it('returns only what the public offer page shows', async () => {
    const view = await controller.get('tok');

    expect(view).toEqual({
      id: 'offer-1',
      status: 'SENT',
      expiresAt: null,
      acceptedAt: null,
      declinedAt: null,
      customBody: 'Dear Asha',
      employerDisplayName: 'Confidential Lender',
      organization: { name: 'Confidential Lender' },
      compensation,
      signatureRequest: { status: 'SENT', sentAt: null, signedAt: null },
      application: {
        candidate: { name: 'Asha Rao', email: 'asha@example.com' },
        hiringPlan: { designation: 'Area Manager', department: 'Sales' },
      },
    });
    expect(JSON.stringify(view)).not.toMatch(SECRET);
  });

  it.each([
    ['viewed', () => controller.viewed('tok'), 'VIEWED'],
    ['accept', () => controller.accept('tok', { signerName: 'Asha Rao', code: '123456' }), 'ACCEPTED'],
    ['decline', () => controller.decline('tok', { reason: 'OTHER' }), 'DECLINED'],
    ['negotiate', () => controller.negotiate('tok', { comment: 'Can we talk?' }), 'SENT'],
  ])('returns only the new status after "%s"', async (_action, act, status) => {
    const result = await act();

    expect(result).toMatchObject({ status });
    expect(Object.keys(result).sort()).toEqual(['acceptedAt', 'declinedAt', 'status']);
  });

  it('returns a signed document link, but not where the file is stored', async () => {
    expect(await controller.document('tok')).toEqual({ url: 'https://files.example/letter' });
    expect(signedUrl).toHaveBeenCalledWith(offerRow.generatedDocUrl);
  });

  it('opens the letter with a link made at that moment', async () => {
    expect(await controller.openDocument('tok')).toEqual({
      url: 'https://files.example/letter',
      statusCode: 302,
    });
  });

  it('says so when there is no letter yet', async () => {
    const empty = new OffersPublicController(
      new OffersService(
        { offer: prismaTable([{ ...offerRow, generatedDocUrl: null, signedDocUrl: null }]) } as any,
        {} as any,
        {} as any,
      ),
      { signedUrl } as any,
      {} as any,
    );
    expect(await empty.document('tok')).toEqual({ url: null });
    await expect(empty.openDocument('tok')).rejects.toThrow('not ready yet');
  });

  it('does not find an offer with a wrong token', async () => {
    await expect(controller.get('wrong')).rejects.toThrow('Offer not found');
    await expect(controller.document('wrong')).rejects.toThrow('Offer not found');
    await expect(controller.openDocument('wrong')).rejects.toThrow('Offer not found');
  });
});

describe('CreateOfferDto', () => {
  const ids = {
    applicationId: '0b7e3a52-8f0b-4c57-9a55-0f7f1f0f4a01',
    templateId: '0b7e3a52-8f0b-4c57-9a55-0f7f1f0f4a02',
  };
  // The same options as main.ts
  const pipe = new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true });
  const parse = (body: object) => pipe.transform(body, { type: 'body', metatype: CreateOfferDto });

  it('accepts an optional legal employer of up to 160 characters', async () => {
    await expect(parse(ids)).resolves.toMatchObject(ids);
    await expect(
      parse({ ...ids, employerDisplayName: 'Bright Lending Pvt Ltd' }),
    ).resolves.toMatchObject({ employerDisplayName: 'Bright Lending Pvt Ltd' });
    await expect(parse({ ...ids, employerDisplayName: 'x'.repeat(161) })).rejects.toThrow();
  });
});
