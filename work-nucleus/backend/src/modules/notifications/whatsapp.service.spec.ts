import { maskPhone, toWhatsAppNumber, WhatsappService } from './whatsapp.service';

const message = {
  phone: '98765 43210',
  hasOptedIn: true,
  managerName: 'Meera Iyer',
  title: 'Area Manager',
  status: 'ACTIVE',
  link: 'https://example.com/mandates/1',
};

describe('WhatsApp messages', () => {
  const env = { ...process.env };
  let service: WhatsappService;
  let logs: string[];
  let request: jest.SpyInstance;

  beforeEach(() => {
    process.env.TWILIO_ACCOUNT_SID = 'AC-test';
    process.env.TWILIO_AUTH_TOKEN = 'test-token';
    delete process.env.TWILIO_TEST_RECIPIENT_PHONE;
    logs = [];
    service = new WhatsappService();
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn((service as any).logger, level).mockImplementation((text: any) => void logs.push(text));
    }
    request = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({ sid: 'SM1', status: 'queued' })));
  });
  afterEach(() => {
    process.env = { ...env };
    jest.restoreAllMocks();
  });

  it.each([
    ['9876543210', '+919876543210'],
    ['98765 43210', '+919876543210'],
    ['098765-43210', '+919876543210'],
    ['919876543210', '+919876543210'],
    ['+91 98765 43210', '+919876543210'],
    ['0091 98765 43210', '+919876543210'],
    ['whatsapp:+919876543210', '+919876543210'],
    ['+1 (415) 555-0100', '+14155550100'],
    ['14155550100', '+14155550100'],
    // Unclear, so nobody is guessed at
    ['4155550100', null],
    ['12345', null],
    ['+0123456789', null],
    ['9876543210 ext 5', null],
    ['', null],
    [undefined, null],
  ])('reads %s as %s', (typed, expected) => {
    expect(toWhatsAppNumber(typed)).toBe(expected);
  });

  it('sends to a manager who agreed, with the country code added', async () => {
    await expect(service.sendWhatsAppNotification(message)).resolves.toMatchObject({ success: true });

    const body = new URLSearchParams(request.mock.calls[0][1].body);
    expect(body.get('To')).toBe('whatsapp:+919876543210');
  });

  it.each([false, undefined])('sends nothing when the opt-in is %s, even to the test number', async (hasOptedIn) => {
    process.env.TWILIO_TEST_RECIPIENT_PHONE = '+919999999999';
    await expect(
      service.sendWhatsAppNotification({ ...message, hasOptedIn: hasOptedIn as any }),
    ).resolves.toMatchObject({ success: false, skipped: true });

    expect(request).not.toHaveBeenCalled();
    expect(logs).toEqual([expect.stringContaining('skipped')]);
  });

  it.each([null, '12345'])('skips the number %s without an error', async (phone) => {
    await expect(service.sendWhatsAppNotification({ ...message, phone })).resolves.toMatchObject({
      skipped: true,
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('keeps full numbers out of the logs and the error it returns', async () => {
    const outputs = [await service.sendWhatsAppNotification(message)];
    request.mockResolvedValue(new Response("'To' number whatsapp:+919876543210 is invalid", { status: 400 }));
    outputs.push(await service.sendWhatsAppNotification(message));
    delete process.env.TWILIO_ACCOUNT_SID;
    outputs.push(await service.sendWhatsAppNotification(message));

    expect(outputs.map(({ success }) => success)).toEqual([true, false, true]);
    expect(logs).toHaveLength(3);
    expect(JSON.stringify([logs, outputs])).not.toContain('98765');
    expect(logs.join()).toContain('***3210');
    expect(maskPhone('123')).toBe('***');
  });
});
