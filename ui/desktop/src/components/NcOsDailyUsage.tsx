import { useEffect, useRef, useState } from 'react';
import type { DailyUsageSnapshot } from '../ncOsDailyUsage';

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const EMPTY: DailyUsageSnapshot = { usage: null, updatedAt: null, stale: true };

function formatUsd(microUsd: number): string {
  return `$${(microUsd / 1_000_000).toFixed(2)}`;
}

export default function NcOsDailyUsage({ active = true }: { active?: boolean }) {
  const [snapshot, setSnapshot] = useState<DailyUsageSnapshot>(EMPTY);
  const requestSequence = useRef(0);

  useEffect(() => {
    if (!active) return;
    let mounted = true;
    const refresh = () => {
      const sequence = ++requestSequence.current;
      void window.electron
        .getNcOsDailyUsage()
        .then((next) => {
          if (mounted && sequence === requestSequence.current) setSnapshot(next);
        })
        .catch(() => {
          if (mounted && sequence === requestSequence.current) {
            setSnapshot((previous) => ({ ...previous, stale: true }));
          }
        });
    };
    refresh();
    const interval = window.setInterval(refresh, REFRESH_INTERVAL_MS);
    window.addEventListener('focus', refresh);
    return () => {
      mounted = false;
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [active]);

  useEffect(() => {
    if (!snapshot.usage || !active) return;
    const delay = snapshot.usage.nextResetEpochSeconds * 1000 - Date.now();
    if (delay <= 0) return;
    let mounted = true;
    const timeout = window.setTimeout(() => {
      const sequence = ++requestSequence.current;
      setSnapshot((previous) => ({ ...previous, usage: null, stale: true }));
      void window.electron
        .getNcOsDailyUsage()
        .then((next) => {
          if (mounted && sequence === requestSequence.current) setSnapshot(next);
        })
        .catch(() => {});
    }, delay);
    return () => {
      mounted = false;
      window.clearTimeout(timeout);
    };
  }, [snapshot.usage, active]);

  const usage = snapshot.usage;
  const afterReset = usage !== null && Date.now() >= usage.nextResetEpochSeconds * 1000;
  const stale =
    snapshot.stale ||
    (snapshot.updatedAt !== null && Date.now() - snapshot.updatedAt >= REFRESH_INTERVAL_MS);
  const updated = snapshot.updatedAt ? new Date(snapshot.updatedAt).toLocaleTimeString() : null;
  const label =
    usage && !afterReset
      ? `${formatUsd(usage.usedMicroUsd)} / ${usage.capMicroUsd === null ? 'No cap' : formatUsd(usage.capMicroUsd)}`
      : 'Usage unavailable';
  const title = afterReset
    ? 'News OS usage awaiting today’s refresh'
    : stale
      ? `News OS usage stale or unavailable${updated ? `; last updated ${updated}` : ''}`
      : `News OS daily usage; updated ${updated}`;

  return (
    <span
      className="no-drag max-w-[180px] truncate text-xs leading-none text-text-secondary"
      aria-label={`${label}. ${title}`}
      title={title}
      data-testid="nc-os-daily-usage"
    >
      {label}
      {stale && usage && !afterReset ? ' (stale)' : ''}
    </span>
  );
}
