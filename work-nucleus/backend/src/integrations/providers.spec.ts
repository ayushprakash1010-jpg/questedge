import { createHmac } from 'crypto';
import { AuthBridgeProvider } from './bgv/authbridge.client';
import { BgvVendorRouter } from './bgv/bgv.service';
import { IDfyProvider } from './bgv/idfy.client';
import { OnGridProvider } from './bgv/ongrid.client';
import { DigioClient } from './esign/digio.client';
import { ESignService } from './esign/esign.service';
import { LeegalityClient } from './esign/leegality.client';
import { Msg91Client } from './msg91/msg91.client';

const KEY = 'example-key';
const body = Buffer.from('{"id":"doc-1","status":"done"}');
const sign = (payload: Buffer, secret = KEY) =>
  createHmac('sha256', secret).update(payload).digest('hex');

const config = (values: Record<string, string> = {}): any => ({
  get: (key: string, fallback?: string) => values[key] ?? fallback,
});

/** Runs with NODE_ENV=production, as on the live server. */
function inProduction<T>(work: () => T): T {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const restore = () => void (process.env.NODE_ENV = before);
  try {
    const result = work();
    if (result instanceof Promise) return result.finally(restore) as T;
    restore();
    return result;
  } catch (err) {
    restore();
    throw err;
  }
}

describe.each([
  ['Digio', DigioClient, 'DIGIO_WEBHOOK_SECRET', 'x-digio-signature'],
  ['AuthBridge', AuthBridgeProvider, 'AUTHBRIDGE_WEBHOOK_SECRET', 'x-authbridge-signature'],
  ['MSG91', Msg91Client, 'MSG91_WEBHOOK_SECRET', 'x-msg91-signature'],
] as const)('%s webhook signature', (_name, Client, secretKey, header) => {
  const client = new Client(config({ [secretKey]: KEY }));

  it('accepts a message signed with our secret', () => {
    expect(client.verifyWebhook({ [header]: sign(body) }, body)).toBe(true);
  });

  it.each([
    ['there is no signature', {}],
    ['the signature is empty', { [header]: '' }],
    ['the signature is the wrong length', { [header]: 'abc' }],
    ['another secret was used', { [header]: sign(body, 'another-key') }],
    ['the message was changed after signing', { [header]: sign(Buffer.from('{}')) }],
  ])('refuses a message when %s', (_when, headers) => {
    expect(client.verifyWebhook(headers, body)).toBe(false);
  });

  it('refuses everything in production when no secret is set', () => {
    const unset = inProduction(() => new Client(config()));
    for (const secret of ['', 'dev-webhook-secret', 'dev-msg91-secret']) {
      expect(unset.verifyWebhook({ [header]: sign(body, secret) }, body)).toBe(false);
    }
  });
});

describe('reading webhook messages', () => {
  it.each([
    ['document.completed', 'SIGNED'],
    ['document.viewed', 'VIEWED'],
    ['document.expired', 'EXPIRED'],
    ['document.rejected', 'FAILED'],
    ['something.new', 'PENDING'],
  ])('Digio: %s means %s', (event, status) => {
    const client = new DigioClient(config());
    expect(client.parseWebhookEvent({ entity_id: 'doc-1', event })).toEqual({
      providerReqId: 'doc-1',
      status,
    });
  });

  it.each([
    [{ status: 'done', finding: 'clear' }, 'COMPLETED', 'CLEAR'],
    [{ status: 'completed', finding: 'mismatch' }, 'COMPLETED', 'DISCREPANCY'],
    [{ status: 'processing' }, 'IN_PROGRESS', 'PENDING'],
    [{ status: 'failed' }, 'FAILED', 'PENDING'],
    // Anything we do not recognise must never read as a clean result
    [{ status: 'completed', finding: 'not clear' }, 'COMPLETED', 'PENDING'],
  ])('AuthBridge: %j', (message, status, finding) => {
    const client = new AuthBridgeProvider(config());
    expect(client.parseWebhookEvent({ check_id: 'chk-1', ...message })).toMatchObject({
      vendorCheckRefId: 'chk-1',
      status,
      finding,
    });
  });

  it.each([
    ['delivered', 'DELIVERED'],
    ['bounced', 'BOUNCED'],
    ['rejected', 'FAILED'],
  ])('MSG91: %s', (status, expected) => {
    const client = new Msg91Client(config());
    expect(client.parseDeliveryReceipt({ request_id: 'msg-1', status })).toEqual({
      providerId: 'msg-1',
      status: expected,
    });
  });

  it.each([
    ['Delivered', 'DELIVERED'],
    ['message.delivered', 'DELIVERED'],
    ['undelivered', 'FAILED'],
    ['UNDELIVERED', 'FAILED'],
    ['undeliverable', 'FAILED'],
    ['not delivered', 'FAILED'],
    ['notDelivered', 'FAILED'],
    ['delivery failed', 'FAILED'],
    ['failed to deliver', 'FAILED'],
    ['delivery bounced', 'BOUNCED'],
    // Not final, so the message keeps the status it had
    ['delivery pending', undefined],
    ['to be delivered', undefined],
    ['partially delivered', undefined],
    ['sent', undefined],
  ])('MSG91: "%s" means %s', (status, expected) => {
    const receipt = new Msg91Client(config()).parseDeliveryReceipt({ id: 'msg-1', status });
    expect(receipt?.status).toBe(expected);
  });

  it.each([
    ['Complete', 'COMPLETED'],
    ['check.completed', 'COMPLETED'],
    ['completed - not clear', 'COMPLETED'],
    ['incomplete', 'IN_PROGRESS'],
    ['not completed', 'IN_PROGRESS'],
    ['partially_completed', 'IN_PROGRESS'],
    ['abandoned', 'IN_PROGRESS'],
    ['failed to complete', 'FAILED'],
    ['cancelled', 'CANCELLED'],
    ['queued', 'QUEUED'],
  ])('AuthBridge: a check that is "%s" is %s', (status, expected) => {
    const client = new AuthBridgeProvider(config());
    expect(client.parseWebhookEvent({ check_id: 'chk-1', status })?.status).toBe(expected);
  });

  it('ignores a message with no id or no content', () => {
    for (const message of [null, 'text', {}, { status: 'done' }]) {
      expect(new DigioClient(config()).parseWebhookEvent(message)).toBeNull();
      expect(new AuthBridgeProvider(config()).parseWebhookEvent(message)).toBeNull();
      expect(new Msg91Client(config()).parseDeliveryReceipt(message)).toBeNull();
    }
  });
});

describe('asking Digio for the status of a document', () => {
  const statusOf = async (answer: object) => {
    const reply = { ok: true, json: async () => answer } as Response;
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(reply);
    try {
      return await new DigioClient(config()).getStatus('doc-1');
    } finally {
      fetchSpy.mockRestore();
    }
  };

  it.each([
    ['completed', 'SIGNED'],
    ['Signed', 'SIGNED'],
    ['agreement_signed', 'SIGNED'],
    ['unsigned', 'PENDING'],
    ['not signed', 'PENDING'],
    ['notSigned', 'PENDING'],
    ['partially_signed', 'PENDING'],
    ['to be signed', 'PENDING'],
    ['incomplete', 'PENDING'],
    ['requested', 'PENDING'],
    ['sent', 'SENT'],
    ['sent, not signed', 'SENT'],
    ['unsent', 'PENDING'],
    ['consent pending', 'PENDING'],
    ['viewed', 'VIEWED'],
    ['not viewed', 'PENDING'],
    ['expired', 'EXPIRED'],
    ['failed', 'FAILED'],
  ])('reads "%s" as %s', async (status, expected) => {
    for (const answer of [{ agreement_status: status }, { status }]) {
      const result = await statusOf(answer);
      expect(result.status).toBe(expected);
      // Only a signed document has a signing date
      expect(Boolean(result.signedAt)).toBe(expected === 'SIGNED');
    }
  });
});

describe('without provider keys', () => {
  const fetchSpy = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('no network in tests'));
  afterAll(() => fetchSpy.mockRestore());

  const offer = { pdfBuffer: body, fileName: 'offer.pdf', signers: [] };
  const candidate = { fullName: 'Asha Rao', email: 'asha@example.com' } as any;

  it('pretends locally, without calling the provider', async () => {
    const signed = await new DigioClient(config()).createSignRequest(offer);
    expect(signed.providerReqId).toMatch(/^dev-digio-/);
    const checked = await new AuthBridgeProvider(config()).initiateProfile({
      candidate,
      orgRefId: 'org-1',
    });
    expect(checked.vendorRefId).toMatch(/^dev-ab-/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fails in production instead of pretending', async () => {
    await inProduction(async () => {
      await expect(new DigioClient(config()).createSignRequest(offer)).rejects.toThrow(
        'not configured',
      );
      await expect(new LeegalityClient(config()).createSignRequest(offer)).rejects.toThrow(
        'not yet implemented',
      );
      await expect(
        new AuthBridgeProvider(config()).initiateProfile({ candidate, orgRefId: 'org-1' }),
      ).rejects.toThrow('not configured');
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('choosing a provider for an organisation', () => {
  const settingsOf = (settings: unknown): any => ({
    orgSettings: { findUnique: async () => (settings === undefined ? null : { settings }) },
  });
  const digio = new DigioClient(config());
  const leegality = new LeegalityClient(config());
  const bgv = [
    new AuthBridgeProvider(config()),
    new OnGridProvider(),
    new IDfyProvider(),
  ] as const;

  it.each([
    [undefined, 'digio'],
    [{}, 'digio'],
    [{ eSignProvider: 'Leegality' }, 'leegality'],
    [{ eSignProvider: 'unknown' }, 'digio'],
  ])('e-sign with settings %j uses %s', async (settings, name) => {
    const service = new ESignService(settingsOf(settings), digio, leegality);
    await expect(service.getProviderForOrg('org-1')).resolves.toMatchObject({ name });
  });

  it.each([
    [undefined, 'authbridge'],
    [{ bgvProvider: 'OnGrid' }, 'ongrid'],
    [{ bgvProvider: 'idfy' }, 'idfy'],
    [{ bgvProvider: 'unknown' }, 'authbridge'],
  ])('background checks with settings %j use %s', async (settings, name) => {
    const router = new BgvVendorRouter(settingsOf(settings), ...bgv);
    await expect(router.getProviderForOrg('org-1')).resolves.toMatchObject({ name });
  });
});
