import { JoiningService } from './joining.service';
import { BgvWorkers } from '../bgv/services/bgv.workers';

describe('Joining & BGV Worker Retry Propagation', () => {
  it('rethrows worker errors in JoiningService instead of swallowing failures', async () => {
    let registeredHandler: ((jobs: Array<{ data: { offerId: string } }>) => Promise<void>) | undefined;
    const mockQueue: any = {
      ensureQueue: jest.fn().mockResolvedValue(undefined),
      registerWorker: jest.fn((_name: string, fn: any) => {
        registeredHandler = fn;
        return Promise.resolve();
      }),
    };
    const joining = new JoiningService({} as any, mockQueue);
    jest
      .spyOn(joining, 'autoCreateForOffer')
      .mockRejectedValue(new Error('DB transient error'));

    await joining.onModuleInit();
    await expect(
      registeredHandler!([{ data: { offerId: 'offer-1' } }]),
    ).rejects.toThrow('DB transient error');
  });

  it('rethrows worker errors in BgvWorkers for start and poll queues', async () => {
    const handlers: Record<string, (jobs?: any[]) => Promise<void>> = {};
    const mockQueue: any = {
      ensureQueue: jest.fn().mockResolvedValue(undefined),
      scheduleCron: jest.fn().mockResolvedValue(undefined),
      registerWorker: jest.fn((name: string, fn: any) => {
        handlers[name] = fn;
        return Promise.resolve();
      }),
    };
    const mockBgv: any = {
      dispatchPendingChecks: jest.fn().mockRejectedValue(new Error('Vendor timeout')),
      pollOpenChecks: jest.fn().mockRejectedValue(new Error('Poll timeout')),
    };

    const workers = new BgvWorkers(mockQueue, mockBgv);
    await workers.onModuleInit();

    await expect(
      handlers['bgv.start']([{ data: { profileId: 'prof-1' } }]),
    ).rejects.toThrow('Vendor timeout');
    await expect(handlers['bgv.poll']()).rejects.toThrow('Poll timeout');
  });
});
