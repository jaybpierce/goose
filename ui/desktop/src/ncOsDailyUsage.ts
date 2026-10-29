import { execFile } from 'node:child_process';
import { getLoginShellPath } from './loginShellPath';

export interface DailyUsage {
  usedMicroUsd: number;
  capMicroUsd: number | null;
  nextResetEpochSeconds: number;
}

export interface DailyUsageSnapshot {
  usage: DailyUsage | null;
  updatedAt: number | null;
  stale: boolean;
}

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export function parseDailyUsage(raw: string): DailyUsage {
  const status = JSON.parse(raw) as {
    cap_status?: { daily?: { used?: unknown; cap?: unknown } };
    next_reset_epoch_seconds?: unknown;
  };
  const used = status.cap_status?.daily?.used;
  const cap = status.cap_status?.daily?.cap;
  const reset = status.next_reset_epoch_seconds;

  if (
    !Number.isSafeInteger(used) ||
    (used as number) < 0 ||
    (cap !== null && (!Number.isSafeInteger(cap) || (cap as number) < 0)) ||
    !Number.isSafeInteger(reset) ||
    (reset as number) <= 0
  ) {
    throw new Error('Invalid News OS daily usage status');
  }

  return {
    usedMicroUsd: used as number,
    capMicroUsd: cap as number | null,
    nextResetEpochSeconds: reset as number,
  };
}

export function createDailyUsageService(
  read: () => Promise<DailyUsage>,
  now: () => number = Date.now
): () => Promise<DailyUsageSnapshot> {
  let snapshot: DailyUsageSnapshot = { usage: null, updatedAt: null, stale: true };
  let lastAttemptAt: number | null = null;
  let pending: Promise<DailyUsageSnapshot> | null = null;

  return () => {
    const currentTime = now();
    if (snapshot.usage && currentTime >= snapshot.usage.nextResetEpochSeconds * 1000) {
      snapshot = { usage: null, updatedAt: null, stale: true };
      lastAttemptAt = null;
    }
    if (pending) return pending;
    if (lastAttemptAt !== null && currentTime - lastAttemptAt < REFRESH_INTERVAL_MS) {
      return Promise.resolve(snapshot);
    }

    lastAttemptAt = currentTime;
    pending = read()
      .then((usage) => {
        const updatedAt = now();
        if (updatedAt >= usage.nextResetEpochSeconds * 1000) {
          snapshot = { usage: null, updatedAt: null, stale: true };
          lastAttemptAt = null;
        } else {
          snapshot = { usage, updatedAt, stale: false };
        }
        return snapshot;
      })
      .catch(() => {
        snapshot = { ...snapshot, stale: true };
        return snapshot;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };
}

function readDailyUsage(): Promise<DailyUsage> {
  return getLoginShellPath().then(
    (loginShellPath) =>
      new Promise((resolve, reject) => {
        execFile(
          'nc-os',
          ['api', '--method', 'GET', '--path', 'v1/usage/status', '--raw', '--no-cache'],
          {
            timeout: 10000,
            maxBuffer: 16 * 1024,
            env: { ...process.env, PATH: loginShellPath ?? process.env.PATH },
            windowsHide: true,
          },
          (error, stdout) => {
            if (error) {
              reject(error);
              return;
            }
            try {
              resolve(parseDailyUsage(stdout));
            } catch (parseError) {
              reject(parseError);
            }
          }
        );
      })
  );
}

export const getDailyUsage = createDailyUsageService(readDailyUsage);
