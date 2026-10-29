import { describe, expect, it, vi } from 'vitest';
import { createDailyUsageService, parseDailyUsage, type DailyUsage } from './ncOsDailyUsage';

const usage: DailyUsage = {
  usedMicroUsd: 9_660_835,
  capMicroUsd: 100_000_000,
  nextResetEpochSeconds: 2000,
};

describe('parseDailyUsage', () => {
  it('reads the personal daily used amount, cap and reset from the CLI response', () => {
    expect(
      parseDailyUsage(
        JSON.stringify({
          cap_status: { daily: { used: 9_660_835, cap: 100_000_000 } },
          next_reset_epoch_seconds: 2000,
        })
      )
    ).toEqual(usage);
  });

  it('preserves an absent cap without inventing a zero', () => {
    expect(
      parseDailyUsage(
        JSON.stringify({
          cap_status: { daily: { used: 0, cap: null } },
          next_reset_epoch_seconds: 2000,
        })
      ).capMicroUsd
    ).toBeNull();
  });

  it.each([
    '{}',
    'not json',
    '{"cap_status":{"daily":{"used":0,"cap":0}},"next_reset_epoch_seconds":null}',
    '{"cap_status":{"daily":{"used":-1,"cap":1}},"next_reset_epoch_seconds":2000}',
    '{"cap_status":{"daily":{"used":1,"cap":-1}},"next_reset_epoch_seconds":2000}',
  ])('rejects incomplete or invalid status: %s', (raw) => {
    expect(() => parseDailyUsage(raw)).toThrow();
  });
});

describe('createDailyUsageService', () => {
  it('shares in-flight requests and throttles all windows to one request per five minutes', async () => {
    let currentTime = 1000;
    const read = vi.fn(async () => usage);
    const getUsage = createDailyUsageService(read, () => currentTime);

    const first = getUsage();
    expect(getUsage()).toBe(first);
    expect(await first).toEqual({ usage, updatedAt: 1000, stale: false });
    currentTime += 4 * 60 * 1000;
    expect(await getUsage()).toEqual({ usage, updatedAt: 1000, stale: false });
    expect(read).toHaveBeenCalledTimes(1);
    currentTime += 60 * 1000;
    expect(await getUsage()).toEqual({ usage, updatedAt: currentTime, stale: false });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('allows an immediate post-reset refresh when an in-flight request returns expired data', async () => {
    let currentTime = 1000;
    const postResetUsage = { ...usage, usedMicroUsd: 0, nextResetEpochSeconds: 3000 };
    const read = vi.fn().mockResolvedValueOnce(usage).mockResolvedValueOnce(postResetUsage);
    const getUsage = createDailyUsageService(read, () => currentTime);

    const pending = getUsage();
    currentTime = usage.nextResetEpochSeconds * 1000;
    expect(await pending).toEqual({ usage: null, updatedAt: null, stale: true });
    expect(await getUsage()).toEqual({
      usage: postResetUsage,
      updatedAt: currentTime,
      stale: false,
    });
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps a failed reading stale and never carries it past the daily reset', async () => {
    let currentTime = 1000;
    const read = vi
      .fn()
      .mockResolvedValueOnce(usage)
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'));
    const getUsage = createDailyUsageService(read, () => currentTime);

    expect((await getUsage()).stale).toBe(false);
    currentTime += 5 * 60 * 1000;
    expect(await getUsage()).toEqual({ usage, updatedAt: 1000, stale: true });
    currentTime = usage.nextResetEpochSeconds * 1000;
    expect(await getUsage()).toEqual({ usage: null, updatedAt: null, stale: true });
    expect(read).toHaveBeenCalledTimes(3);
  });
});
