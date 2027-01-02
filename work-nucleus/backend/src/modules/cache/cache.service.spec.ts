import { HotCacheService } from './cache.service';

describe('HotCacheService', () => {
  let cache: HotCacheService;

  beforeEach(() => {
    jest.useFakeTimers();
    cache = new HotCacheService();
  });
  afterEach(() => jest.useRealTimers());

  it('returns a value until it expires', async () => {
    await cache.set('key', 'value', 10);
    jest.advanceTimersByTime(9_000);
    await expect(cache.get('key')).resolves.toBe('value');
    jest.advanceTimersByTime(1_001);
    await expect(cache.get('key')).resolves.toBeUndefined();
    expect(cache.stats().size).toBe(0);
  });

  it('forgets a value when asked', async () => {
    await cache.set('key', 'value');
    await cache.del('key');
    await expect(cache.get('key')).resolves.toBeUndefined();
  });

  it('drops the oldest value when it is full', async () => {
    const { maxEntries } = cache.stats();
    for (let i = 0; i <= maxEntries; i++) await cache.set(`key-${i}`, i);
    expect(cache.stats().size).toBe(maxEntries);
    await expect(cache.get('key-0')).resolves.toBeUndefined();
    await expect(cache.get('key-1')).resolves.toBe(1);
    await expect(cache.get(`key-${maxEntries}`)).resolves.toBe(maxEntries);
  });

  describe('wrap', () => {
    it.each([['a value'], [0], [false], [null], ['']])('works %j out only once', async (value) => {
      const produce = jest.fn(async () => value);
      await expect(cache.wrap('key', produce)).resolves.toBe(value);
      await expect(cache.wrap('key', produce)).resolves.toBe(value);
      expect(produce).toHaveBeenCalledTimes(1);
    });

    it('works it out again after it expires', async () => {
      const produce = jest.fn(async () => 'value');
      await cache.wrap('key', produce, 10);
      jest.advanceTimersByTime(10_001);
      await cache.wrap('key', produce, 10);
      expect(produce).toHaveBeenCalledTimes(2);
    });

    it('passes an error on and does not remember it', async () => {
      const produce = jest.fn(async () => 'value').mockRejectedValueOnce(new Error('down'));
      await expect(cache.wrap('key', produce)).rejects.toThrow('down');
      await expect(cache.wrap('key', produce)).resolves.toBe('value');
    });
  });
});
