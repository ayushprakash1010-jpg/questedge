import {
  GeminiRateLimiter,
  isGeminiDailyQuotaExhausted,
  isGeminiRateLimitError,
} from './gemini-rate-limiter';

describe('GeminiRateLimiter', () => {
  it('caps concurrent in-flight calls and drains all queued callers cleanly', async () => {
    const limiter = new GeminiRateLimiter({
      maxConcurrent: 2,
      minSpacingMs: 5,
      baseCooldownMs: 100,
      maxCooldownMs: 300,
    });

    let active = 0;
    let peakActive = 0;

    const tasks = Array.from({ length: 6 }, (_, idx) =>
      limiter.run(async () => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        await new Promise((r) => setTimeout(r, 15));
        active -= 1;
        return idx;
      }),
    );

    const results = await Promise.all(tasks);
    expect(results).toEqual([0, 1, 2, 3, 4, 5]);
    expect(peakActive).toBeLessThanOrEqual(2);
    expect(limiter.getSnapshot().activeCount).toBe(0);
    expect(limiter.getSnapshot().queuedCount).toBe(0);
  });

  it('detects 429 RPM throttles vs daily quota exhaustion and applies cooldown', async () => {
    const limiter = new GeminiRateLimiter({
      maxConcurrent: 2,
      minSpacingMs: 0,
      baseCooldownMs: 350,
      maxCooldownMs: 800,
    });

    const rpmErr = Object.assign(new Error('429 Too Many Requests'), { status: 429 });
    const rpmFreeTierMsgErr = new Error(
      'RESOURCE_EXHAUSTED: Quota exceeded for quota metric GenerateRequestsPerMinutePerProjectPerModel-free_tier_requests',
    );
    const dailyErr = new Error('RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel limit reached');

    expect(isGeminiRateLimitError(rpmErr)).toBe(true);
    expect(isGeminiDailyQuotaExhausted(rpmErr)).toBe(false);
    expect(isGeminiDailyQuotaExhausted(rpmFreeTierMsgErr)).toBe(false);
    expect(isGeminiDailyQuotaExhausted(dailyErr)).toBe(true);

    await expect(
      limiter.run(async () => {
        throw rpmErr;
      }),
    ).rejects.toThrow('429');

    expect(limiter.getSnapshot().consecutive429s).toBe(1);
    expect(limiter.getSnapshot().cooldownRemainingMs).toBeGreaterThan(0);

    // Wait briefly for cooldown clear on success
    const val = await limiter.run(async () => 'recovered');
    expect(val).toBe('recovered');
    expect(limiter.getSnapshot().consecutive429s).toBe(0);
  });

  it('reserves a dedicated concurrency slot for high-priority recruiter calls over background traffic', async () => {
    const limiter = new GeminiRateLimiter({
      maxConcurrent: 2,
      minSpacingMs: 0,
      baseCooldownMs: 100,
      maxCooldownMs: 300,
    });

    const events: string[] = [];
    let releaseBg!: () => void;
    const bgGate = new Promise<void>((resolve) => {
      releaseBg = resolve;
    });

    // Launch two slow 'normal' background calls — only 1 should enter immediately, freeing Slot 2 for 'high'
    const bg1 = limiter.run(
      async () => {
        events.push('bg1-start');
        await bgGate;
        events.push('bg1-end');
        return 'bg1';
      },
      { priority: 'normal', maxQueueWaitMs: 2_000 },
    );

    const bg2 = limiter.run(
      async () => {
        events.push('bg2-start');
        return 'bg2';
      },
      { priority: 'normal', maxQueueWaitMs: 2_000 },
    );

    await new Promise((r) => setTimeout(r, 20));
    expect(events).toEqual(['bg1-start']);

    // Recruiter 'high' priority call must execute immediately in Slot 2 even while bg1 & bg2 are waiting
    const highResult = await limiter.run(
      async () => {
        events.push('high-ran');
        return 'high-ok';
      },
      { priority: 'high', maxQueueWaitMs: 500 },
    );

    expect(highResult).toBe('high-ok');
    expect(events).toEqual(['bg1-start', 'high-ran']);

    releaseBg();
    await Promise.all([bg1, bg2]);
    expect(events).toContain('bg2-start');
  });
});
