import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from '../src/lib/concurrency.js';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('mapWithConcurrency', () => {
  it('keeps the result in the same order as the input', async () => {
    const result = await mapWithConcurrency([30, 10, 20], 2, async (value) => {
      await wait(value);
      return value * 2;
    });

    expect(result).toEqual([60, 20, 40]);
  });

  it('never runs more than the limit at once', async () => {
    let active = 0;
    let peak = 0;

    await mapWithConcurrency(
      Array.from({ length: 12 }, (_, index) => index),
      4,
      async () => {
        active += 1;
        peak = Math.max(peak, active);
        await wait(5);
        active -= 1;
      },
    );

    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
  });

  it('runs every item once', async () => {
    const seen: number[] = [];
    await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (value) => {
      seen.push(value);
    });

    expect(seen.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('handles an empty list and a limit above the item count', async () => {
    await expect(mapWithConcurrency([], 4, async () => 1)).resolves.toEqual([]);
    await expect(mapWithConcurrency([1, 2], 10, async (value) => value)).resolves.toEqual([1, 2]);
  });

  it('stops starting new work after a failure', async () => {
    const started: number[] = [];

    await expect(
      mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (value) => {
        started.push(value);
        if (value === 2) throw new Error('boom');
        await wait(2);
        return value;
      }),
    ).rejects.toThrow('boom');

    expect(started.length).toBeLessThan(6);
  });
});
