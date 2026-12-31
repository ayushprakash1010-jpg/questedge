import { HttpStatus } from '@nestjs/common';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let controller: HealthController;
  const mockPrisma = {
    $queryRaw: jest.fn(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new HealthController(mockPrisma as any);
  });

  it('skips database query by default on GET /health', async () => {
    const res = await controller.check(undefined, undefined);
    expect(res.status).toBe('ok');
    expect(res.db).toBe('skipped');
    expect(res.service).toBe('questedge-backend');
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('queries database on GET /health?db=true', async () => {
    mockPrisma.$queryRaw.mockResolvedValueOnce([{ '?column?': 1 }]);
    const res = await controller.check('true', undefined);
    expect(res.status).toBe('ok');
    expect(res.db).toBe('ok');
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('skips database query on /health/live', async () => {
    const res = await controller.live();
    expect(res.status).toBe('ok');
    expect(res.db).toBe('skipped');
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('returns 503 degraded on /health/ready when database query fails', async () => {
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('DB unreachable'));
    const mockRes = { status: jest.fn() };
    const result = await controller.ready(mockRes as any);
    expect(result.status).toBe('degraded');
    expect(result.db).toBe('down');
    expect(mockRes.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });

  it('answers 503 on /health/ready after 3 seconds when the database does not reply', async () => {
    jest.useFakeTimers();
    try {
      mockPrisma.$queryRaw.mockReturnValueOnce(new Promise(() => undefined));
      const mockRes = { status: jest.fn() };
      const pending = controller.ready(mockRes as any);
      await jest.advanceTimersByTimeAsync(3_000);

      await expect(pending).resolves.toMatchObject({ status: 'degraded', db: 'down' });
      expect(mockRes.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    } finally {
      jest.useRealTimers();
    }
  });
});
