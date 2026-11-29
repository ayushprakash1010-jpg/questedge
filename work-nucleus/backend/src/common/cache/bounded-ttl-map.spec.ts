import { BoundedTtlMap } from './bounded-ttl-map';

describe('BoundedTtlMap', () => {
  it('deletes expired entries on read and sweeps expired entries when inserting at capacity', () => {
    const nowSpy = jest.spyOn(Date, 'now');
    let now = 1_700_000_000_000;
    nowSpy.mockImplementation(() => now);
    try {
      const cache = new BoundedTtlMap<string, string>(2, 1000);
      cache.set('a', 'val-a');
      cache.set('b', 'val-b');

      now += 1500;
      // Expired entry is deleted on read
      expect(cache.get('a')).toBeUndefined();
      expect(cache.size).toBe(1);

      // Add c and expired b gets pruned before evicting c
      cache.set('c', 'val-c');
      cache.set('d', 'val-d');
      expect(cache.size).toBe(2);
      expect(cache.get('b')).toBeUndefined();
      expect(cache.get('c')).toBe('val-c');
      expect(cache.get('d')).toBe('val-d');
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('evicts the least-recently-used entry when capacity is reached with live entries', () => {
    const cache = new BoundedTtlMap<string, number>(2, 60_000);
    cache.set('k1', 1);
    cache.set('k2', 2);

    // Touch k1 so k2 becomes least-recently-used
    expect(cache.get('k1')).toBe(1);

    cache.set('k3', 3);
    expect(cache.size).toBe(2);
    expect(cache.get('k2')).toBeUndefined();
    expect(cache.get('k1')).toBe(1);
    expect(cache.get('k3')).toBe(3);

    // Updating existing key preserves other live entry
    cache.set('k1', 10);
    expect(cache.size).toBe(2);
    expect(cache.get('k1')).toBe(10);
    expect(cache.get('k3')).toBe(3);
  });
});
