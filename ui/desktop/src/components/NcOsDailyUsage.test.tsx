import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NcOsDailyUsage from './NcOsDailyUsage';

const getOriginalUsage = window.electron.getNcOsDailyUsage;

afterEach(() => {
  window.electron.getNcOsDailyUsage = getOriginalUsage;
});

describe('NcOsDailyUsage', () => {
  it('shows daily dollars against the cap without a link', async () => {
    window.electron.getNcOsDailyUsage = vi.fn().mockResolvedValue({
      usage: {
        usedMicroUsd: 9_660_835,
        capMicroUsd: 100_000_000,
        nextResetEpochSeconds: Math.floor(Date.now() / 1000) + 3600,
      },
      updatedAt: Date.now(),
      stale: false,
    });

    render(<NcOsDailyUsage />);

    const label = await screen.findByTestId('nc-os-daily-usage');
    await waitFor(() => expect(label).toHaveTextContent('$9.66 / $100.00'));
    expect(label.closest('a')).toBeNull();
    expect(window.electron.getNcOsDailyUsage).toHaveBeenCalledTimes(1);
  });

  it('shows the last known amount as stale after a failed refresh', async () => {
    window.electron.getNcOsDailyUsage = vi.fn().mockResolvedValue({
      usage: {
        usedMicroUsd: 12_500_000,
        capMicroUsd: 50_000_000,
        nextResetEpochSeconds: Math.floor(Date.now() / 1000) + 3600,
      },
      updatedAt: Date.now() - 60_000,
      stale: true,
    });

    render(<NcOsDailyUsage />);

    await waitFor(() =>
      expect(screen.getByTestId('nc-os-daily-usage')).toHaveTextContent('$12.50 / $50.00 (stale)')
    );
  });

  it('reads usage only for the active chat session', async () => {
    window.electron.getNcOsDailyUsage = vi.fn().mockResolvedValue({
      usage: {
        usedMicroUsd: 3_000_000,
        capMicroUsd: 10_000_000,
        nextResetEpochSeconds: Math.floor(Date.now() / 1000) + 3600,
      },
      updatedAt: Date.now(),
      stale: false,
    });

    const { rerender } = render(<NcOsDailyUsage active={false} />);
    expect(window.electron.getNcOsDailyUsage).not.toHaveBeenCalled();

    rerender(<NcOsDailyUsage active />);
    await waitFor(() =>
      expect(screen.getByTestId('nc-os-daily-usage')).toHaveTextContent('$3.00 / $10.00')
    );
    expect(window.electron.getNcOsDailyUsage).toHaveBeenCalledTimes(1);
  });

  it('never mistakes unavailable usage for zero spending', async () => {
    window.electron.getNcOsDailyUsage = vi.fn().mockRejectedValue(new Error('offline'));

    render(<NcOsDailyUsage />);

    await waitFor(() =>
      expect(screen.getByTestId('nc-os-daily-usage')).toHaveAttribute(
        'title',
        'News OS usage stale or unavailable'
      )
    );
    expect(screen.getByTestId('nc-os-daily-usage')).toHaveTextContent('Usage unavailable');
  });
});
