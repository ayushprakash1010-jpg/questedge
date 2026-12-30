const mockGenerateContent = jest.fn();
jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn(() => ({ models: { generateContent: mockGenerateContent } })),
}));

import { Logger } from '@nestjs/common';
import { sharedGeminiLimiter } from '../../common/ai/gemini-rate-limiter';
import { resetLlmTransportForTests } from '../../common/ai/llm-transport.util';
import { AiScreeningService } from '../ai-screening/ai-screening.service';
import { MandatesService } from './mandates.service';

/**
 * The rule for every hidden role: whatever the AI answers, the client's name, short name and
 * website never reach what candidates and scouts can read. All companies here are made up.
 */
interface HiddenRole {
  jd: string;
  name: string;
  shortName: string;
  website: string;
  answer: Record<string, unknown>;
  /** The user had already ticked "Hide client identity". */
  hiddenByUser?: boolean;
}

const LEAKY = (name: string, shortName: string, website: string) => ({
  title: `${shortName} – Senior Sales Manager at ${name}`,
  department: `${name} Sales`,
  description: `Join ${name}.`,
  requiredExperience: `8+ years, ideally at ${shortName}`,
  educationRequirement: `MBA, as required by ${name}`,
  mandatorySkills: ['B2B Sales', `${shortName} CRM`],
  preferredSkills: ['Negotiation', website],
  workModel: 'On-site',
  employmentType: 'Full-time',
  location: `${name}, Pune`,
  noticePeriodPref: `30 days (${shortName} policy)`,
  teamDescription: `${name} is a leading company founded in 2009. See ${website}.`,
  compensation: { text: `As per ${shortName} norms`, minAmount: null, maxAmount: null },
  displayCompanyName: name,
  displayCompanyDescription: `${shortName} is a leading company.`,
  showPostedVia: true,
  hideClientIdentity: false,
});

const BODY = [
  'Senior Sales Manager',
  'Lead the regional sales team and own its yearly targets.',
  'Skills: B2B Sales, Negotiation',
].join('\n');

const ROLES: Record<string, HiddenRole> = {
  'JD labels the employer and says to keep it confidential': {
    name: 'Farrow Technologies Pvt Ltd',
    shortName: 'Farrow',
    website: 'www.farrowtech.example',
    jd: `Company Farrow Technologies Pvt Ltd\nhttps://www.farrowtech.example\nClient name is confidential\n${BODY}`,
    answer: { isConfidential: true },
  },
  'user hides a client the JD names in its text': {
    name: 'Northwind Labs',
    shortName: 'Northwind',
    website: 'northwindlabs.example',
    jd: `${BODY}\nNorthwind Labs is a leading software company. Apply at northwindlabs.example.`,
    answer: { isConfidential: false },
    hiddenByUser: true,
  },
  'JD only uses the short name': {
    name: 'Q4x Semiconductors',
    shortName: 'Q4x',
    website: 'q4xsemi.example',
    jd: `${BODY}\nAt Q4x you will work with our client's founders. Our client is a chip maker.`,
    answer: { isConfidential: true },
  },
  'AI recognises a client the JD never names': {
    name: 'Harbour Bank',
    shortName: 'Harbour',
    website: 'https://harbourbank.example',
    jd: `Our client is a leading private bank.\n${BODY}`,
    answer: { isConfidential: false },
  },
  'JD is clean apart from a header': {
    name: 'Beaumont Foods',
    shortName: 'Beaumont',
    website: 'beaumontfoods.example',
    jd: `Client: Beaumont Foods (confidential client)\n${BODY}`,
    answer: { isConfidential: true },
  },
};

describe.each(Object.entries(ROLES))('hidden role: %s', (_name, role) => {
  const { jd, name, shortName, website, answer, hiddenByUser = false } = role;
  const core = name.replace(/ Pvt Ltd$/, '');
  const host = website.replace(/^(?:https?:\/\/)?(?:www\.)?/, '');
  const secrets = [name, core, shortName, host, core.replace(/\s+/g, '-')];
  const expectNoSecrets = (value: unknown) => {
    const text = JSON.stringify(value).toLowerCase();
    expect(secrets.filter((secret) => text.includes(secret.toLowerCase()))).toEqual([]);
  };

  const savedClient = {
    id: 'client-1',
    orgId: 'org-1',
    kind: 'CLIENT_COMPANY',
    name,
    website,
    description: `${name} is a leading company.`,
    parentId: null,
    isActive: true,
  };
  let stored: any;
  let savedClients: any[];
  let mandates: MandatesService;

  /** What the form holds after the upload: the AI's fields, and the JD's own wording. */
  const upload = async (hidden = hiddenByUser) => {
    const ai = new AiScreeningService(
      {} as any,
      { get: (key: string) => (key === 'GEMINI_API_KEY' ? 'key' : undefined) } as any,
      {} as any,
    );
    const { employerName, employerWebsite, employerLocation, employerDescription, ...fields } =
      await ai.generateMandate(
        `<job_description_source>\n${jd}\n</job_description_source>`,
        undefined,
        hidden,
      );
    const { isConfidential, internalRefCode, usedFallback, ...form } = fields;
    return {
      detected: { detectedEmployerName: employerName, detectedEmployerWebsite: employerWebsite },
      isConfidential,
      form: { ...form, description: jd, hideClientIdentity: hidden || isConfidential },
    };
  };
  const publish = async (form: any) => {
    await mandates.create('org-1', form);
    await mandates.publish('org-1', stored.id);
    return mandates.findForMarketplace(stored.id);
  };

  beforeEach(() => {
    resetLlmTransportForTests();
    sharedGeminiLimiter.resetForTests();
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    }
    mockGenerateContent.mockReset().mockResolvedValue({
      text: JSON.stringify({
        ...LEAKY(name, shortName, website),
        employerName: name,
        employerWebsite: website,
        ...answer,
      }),
    });
    stored = undefined;
    savedClients = [];
    const findClient = async ({ where }: any) => savedClients.find((c) => c.id === where.id) ?? null;
    mandates = new MandatesService(
      {
        mandate: {
          create: jest.fn(async ({ data }: any) => {
            const id = '12345678-0000-4000-8000-000000000001';
            const clientCompany = savedClients.find((c) => c.id === data.clientCompanyId) ?? null;
            const organization = { id: 'org-1', name: 'Eastgate Talent' };
            stored = { id, status: 'DRAFT', partnerAgency: null, ...data, clientCompany, organization };
            return stored;
          }),
          update: jest.fn(async ({ data }: any) => (stored = { ...stored, ...data })),
          findFirst: jest.fn(async () => stored),
          findUnique: jest.fn(async () => stored),
        },
        clientCompany: { findFirst: findClient, findMany: jest.fn(async () => savedClients) },
        organization: {
          findUnique: jest.fn(async () => ({ id: 'org-1', name: 'Eastgate Talent' })),
        },
      } as any,
      {} as any,
      {} as any,
      { sendWhatsAppNotification: jest.fn() } as any,
      { onMandateStatusChange: jest.fn().mockResolvedValue(undefined) } as any,
    );
  });
  afterEach(() => jest.restoreAllMocks());

  it('is hidden, and nothing filled in for the user gives the client away', async () => {
    const { form } = await upload();
    expect(form.hideClientIdentity).toBe(true);
    const { description, ...filledIn } = form;
    expectNoSecrets(filledIn);
    expect(filledIn).toMatchObject({ title: 'Senior Sales Manager', location: 'Pune' });
    expect(filledIn).not.toHaveProperty('displayCompanyName');
    expect(filledIn).not.toHaveProperty('displayCompanyDescription');
    expect(filledIn).not.toHaveProperty('showPostedVia');
  });

  it('gives nothing away without AI either', async () => {
    mockGenerateContent.mockRejectedValue(new Error('503'));
    const { form } = await upload();
    const { description, ...filledIn } = form;
    expectNoSecrets(filledIn);
  });

  it('is stopped before publishing if the JD names the client, linked or not', async () => {
    const { form, detected } = await upload();
    const isNamed = secrets.some((secret) => jd.toLowerCase().includes(secret.toLowerCase()));

    // Not linked yet: the form asks for this check first, with the employer it found.
    const report = await mandates.checkPublicContent('org-1', { ...form, ...detected } as any);
    expect(Boolean(detected.detectedEmployerName)).toBe(isNamed);
    expect(report.blockers.map((b) => b.field)).toEqual(isNamed ? ['Job description'] : []);

    // Linked: the server refuses by itself.
    savedClients = [savedClient];
    const linked = { ...form, clientCompanyId: savedClient.id };
    if (isNamed) await expect(publish(linked)).rejects.toThrow(/Not published/);
    else expectNoSecrets(await publish(linked));
  });

  it('shows nobody the client once the name is out of the JD', async () => {
    const { form } = await upload();
    savedClients = [savedClient];
    const published = await publish({
      ...form,
      description: BODY,
      clientCompanyId: savedClient.id,
    });
    expectNoSecrets(published);
    expect(stored.status).toBe('ACTIVE');
    expect(stored.publicSlug).toMatch(/^senior-sales-manager-[0-9a-f]{8}$/);
  });
});
