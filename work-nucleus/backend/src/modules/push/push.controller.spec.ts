import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { PushController } from './push.controller';

describe('PushController', () => {
  it('rejects unprovisioned callers and cross-user push endpoint hijacking', async () => {
    const prismaMock: any = {
      pushSubscription: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        deleteMany: jest.fn(),
        findMany: jest.fn(),
      },
    };
    const controller = new PushController(prismaMock);
    const payload = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/sub-1',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    };

    await expect(
      controller.subscribe(
        { id: undefined, auth0Sub: 'auth0|new', isProvisioned: false },
        payload,
      ),
    ).rejects.toThrow(UnauthorizedException);

    prismaMock.pushSubscription.findUnique.mockResolvedValueOnce({
      userId: 'victim-user-1',
    });
    await expect(
      controller.subscribe(
        { id: 'attacker-user-1', isProvisioned: true },
        payload,
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(prismaMock.pushSubscription.update).not.toHaveBeenCalled();
    expect(prismaMock.pushSubscription.create).not.toHaveBeenCalled();

    prismaMock.pushSubscription.findUnique.mockResolvedValueOnce({
      userId: 'owner-user-1',
    });
    prismaMock.pushSubscription.update.mockResolvedValueOnce({
      id: 'sub-row-1',
      userId: 'owner-user-1',
      ...payload,
    });
    const res = await controller.subscribe(
      { id: 'owner-user-1', isProvisioned: true },
      payload,
    );
    expect(res.userId).toBe('owner-user-1');
    expect(prismaMock.pushSubscription.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { endpoint: payload.endpoint },
      }),
    );
  });
});
