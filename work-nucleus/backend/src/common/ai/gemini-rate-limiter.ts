/**
 * Shared process-wide Gemini rate limiter & concurrency gate.
 *
 * Designed for single-instance Node runtimes (e.g. Render Free + Gemini Free API)
 * where background workers (`ResumeScoringWorker`), interactive matching (`AiMatchingService`),
 * and batch ranking (`ResumeRankingService`) share the same project RPM/TPM quota.
 */

export interface GeminiRateLimiterOptions {
  /** Maximum concurrent in-flight Gemini requests across all services. */
  maxConcurrent?: number;
  /** Minimum delay (ms) between consecutive request dispatches. */
  minSpacingMs?: number;
  /** Base cooldown (ms) applied to queued dispatches when a 429 occurs. */
  baseCooldownMs?: number;
  /** Maximum cooldown cap (ms) across consecutive 429 responses. */
  maxCooldownMs?: number;
}

export interface GeminiDispatchOptions {
  /** Optional logical caller tag for diagnostics (e.g. 'resume-ranking'). */
  tag?: string;
  /** Dispatch priority: interactive recruiter ranking uses 'high'; background/matching use 'normal'/'low'. */
  priority?: 'high' | 'normal' | 'low';
  /** Maximum time (ms) a queued request waits for a concurrency slot before executing/failing. */
  maxQueueWaitMs?: number;
  /** Set to false when the caller pauses only the affected model; quotas are per model. */
  pauseAllOnRateLimit?: boolean;
}

/**
 * Checks whether an error indicates an HTTP 429 / Gemini RPM/TPM throttle.
 */
export function isGeminiRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; code?: number | string; message?: string };
  if (e.status === 429 || e.code === 429) return true;
  const msg = String(e.message || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('too many requests') ||
    msg.includes('quota')
  );
}

/**
 * Checks whether a Gemini error specifically indicates daily quota (RPD) exhaustion
 * where short retries on the same model will not succeed until reset.
 */
export function isGeminiDailyQuotaExhausted(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const msg = String((err as { message?: string }).message || '').toLowerCase();
  return (
    msg.includes('perday') ||
    msg.includes('per_day') ||
    msg.includes('requestsperday') ||
    msg.includes('daily limit') ||
    msg.includes('daily quota') ||
    // The free tier reports a model it doesn't include as "limit: 0".
    /limit: 0\b/.test(msg)
  );
}

interface QueuedWaiter {
  priority: 'high' | 'normal' | 'low';
  resolve: () => void;
  reject: (err: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export class GeminiRateLimiter {
  private readonly maxConcurrent: number;
  private readonly minSpacingMs: number;
  private readonly baseCooldownMs: number;
  private readonly maxCooldownMs: number;

  private activeCount = 0;
  private nonHighActiveCount = 0;
  private lastDispatchAt = 0;
  private cooldownUntil = 0;
  private consecutive429s = 0;
  private readonly highQueue: QueuedWaiter[] = [];
  private readonly queue: QueuedWaiter[] = [];
  private drainScheduled = false;
  private drainTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: GeminiRateLimiterOptions = {}) {
    this.maxConcurrent = Math.max(1, options.maxConcurrent ?? 2);
    this.minSpacingMs = Math.max(0, options.minSpacingMs ?? 280);
    this.baseCooldownMs = Math.max(100, options.baseCooldownMs ?? 4_000);
    this.maxCooldownMs = Math.max(this.baseCooldownMs, options.maxCooldownMs ?? 12_000);
  }

  /**
   * Executes `fn` under the shared concurrency cap, priority queueing, and adaptive 429 cooldown.
   * When `maxConcurrent >= 2`, at least one concurrency slot is always reserved for `'high'` priority
   * interactive calls so background cron jobs or candidate matching cannot starve recruiters.
   */
  async run<T>(
    fn: () => Promise<T>,
    options: GeminiDispatchOptions = {},
  ): Promise<T> {
    const priority = options.priority ?? 'normal';
    await this.acquireSlot(options.maxQueueWaitMs ?? 45_000, priority);
    try {
      const result = await fn();
      this.consecutive429s = 0;
      return result;
    } catch (err) {
      if (
        options.pauseAllOnRateLimit !== false &&
        isGeminiRateLimitError(err)
      ) {
        this.recordRateLimit(err);
      }
      throw err;
    } finally {
      this.releaseSlot(priority);
    }
  }

  /**
   * Records a 429/throttle signal from outside the limiter (or internally on error)
   * so queued calls pause briefly rather than triggering a cascade of 429s.
   */
  recordRateLimit(err?: unknown): number {
    this.consecutive429s = Math.min(4, this.consecutive429s + 1);
    const multiplier = Math.pow(1.6, this.consecutive429s - 1);
    // Keep daily exhaustion pauses brief so callers quickly fail over to another model or heuristic scorer.
    const cap = isGeminiDailyQuotaExhausted(err) ? 1_000 : this.maxCooldownMs;
    const durationMs = Math.min(cap, Math.round(this.baseCooldownMs * multiplier));
    this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + durationMs);
    this.scheduleDrain();
    return durationMs;
  }

  /**
   * Returns current snapshot metrics (useful for diagnostics and tests).
   */
  getSnapshot() {
    return {
      activeCount: this.activeCount,
      nonHighActiveCount: this.nonHighActiveCount,
      queuedCount: this.highQueue.length + this.queue.length,
      highQueuedCount: this.highQueue.length,
      cooldownRemainingMs: Math.max(0, this.cooldownUntil - Date.now()),
      consecutive429s: this.consecutive429s,
    };
  }

  /**
   * Resets internal pacing/cooldown state (primarily for deterministic unit testing).
   */
  resetForTests(): void {
    this.cooldownUntil = 0;
    this.lastDispatchAt = 0;
    this.consecutive429s = 0;
    if (this.drainTimer) {
      clearTimeout(this.drainTimer);
      this.drainTimer = null;
    }
    this.drainScheduled = false;
  }

  private acquireSlot(
    maxQueueWaitMs: number,
    priority: 'high' | 'normal' | 'low',
  ): Promise<void> {
    if (this.canDispatchNow(priority)) {
      this.markDispatched(priority);
      return Promise.resolve();
    }

    const targetQueue = priority === 'high' ? this.highQueue : this.queue;
    return new Promise<void>((resolve, reject) => {
      const waiter: QueuedWaiter = {
        priority,
        resolve,
        reject,
      };
      if (maxQueueWaitMs > 0) {
        waiter.timer = setTimeout(() => {
          const idx = targetQueue.indexOf(waiter);
          if (idx >= 0) {
            targetQueue.splice(idx, 1);
          }
          reject(new Error('Gemini rate-limiter queue wait exceeded timeout'));
        }, maxQueueWaitMs);
        waiter.timer.unref?.();
      }
      if (priority === 'normal') {
        // Insert 'normal' before 'low' waiters
        const firstLowIdx = this.queue.findIndex((w) => w.priority === 'low');
        if (firstLowIdx >= 0) {
          this.queue.splice(firstLowIdx, 0, waiter);
        } else {
          this.queue.push(waiter);
        }
      } else {
        targetQueue.push(waiter);
      }
      this.scheduleDrain();
    });
  }

  private releaseSlot(priority: 'high' | 'normal' | 'low'): void {
    if (this.activeCount > 0) {
      this.activeCount -= 1;
    }
    if (priority !== 'high' && this.nonHighActiveCount > 0) {
      this.nonHighActiveCount -= 1;
    }
    this.drainQueue();
  }

  private canDispatchNow(
    priority: 'high' | 'normal' | 'low',
    now = Date.now(),
  ): boolean {
    if (this.activeCount >= this.maxConcurrent) return false;
    // Reserve at least one slot exclusively for 'high' priority interactive calls when maxConcurrent >= 2
    if (
      priority !== 'high' &&
      this.maxConcurrent >= 2 &&
      this.nonHighActiveCount >= this.maxConcurrent - 1
    ) {
      return false;
    }
    if (now < this.cooldownUntil) return false;
    if (this.minSpacingMs > 0 && now - this.lastDispatchAt < this.minSpacingMs) {
      return false;
    }
    return true;
  }

  private markDispatched(
    priority: 'high' | 'normal' | 'low',
    now = Date.now(),
  ): void {
    this.activeCount += 1;
    if (priority !== 'high') {
      this.nonHighActiveCount += 1;
    }
    this.lastDispatchAt = now;
  }

  private drainQueue(): void {
    while (this.highQueue.length > 0 && this.canDispatchNow('high')) {
      const next = this.highQueue.shift();
      if (!next) break;
      if (next.timer) {
        clearTimeout(next.timer);
      }
      this.markDispatched('high');
      next.resolve();
    }
    while (this.queue.length > 0 && this.canDispatchNow(this.queue[0].priority)) {
      const next = this.queue.shift();
      if (!next) break;
      if (next.timer) {
        clearTimeout(next.timer);
      }
      this.markDispatched(next.priority);
      next.resolve();
    }
    if (this.highQueue.length > 0 || this.queue.length > 0) {
      this.scheduleDrain();
    }
  }

  private scheduleDrain(): void {
    if (this.drainScheduled || (this.highQueue.length === 0 && this.queue.length === 0)) {
      return;
    }

    const now = Date.now();
    const waitCooldown = Math.max(0, this.cooldownUntil - now);
    const waitSpacing = Math.max(0, this.lastDispatchAt + this.minSpacingMs - now);
    const delayMs = Math.max(15, waitCooldown, waitSpacing);

    this.drainScheduled = true;
    this.drainTimer = setTimeout(() => {
      this.drainScheduled = false;
      this.drainTimer = null;
      this.drainQueue();
    }, delayMs);
    this.drainTimer.unref?.();
  }
}

export const sharedGeminiLimiter = new GeminiRateLimiter({
  maxConcurrent: 4,
  minSpacingMs: 280,
  baseCooldownMs: 4_000,
  maxCooldownMs: 12_000,
});

/**
 * Convenience wrapper using the process-wide shared Gemini limiter.
 */
export function withGeminiRateLimit<T>(
  fn: () => Promise<T>,
  options?: GeminiDispatchOptions,
): Promise<T> {
  return sharedGeminiLimiter.run(fn, options);
}
