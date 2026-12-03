import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { useIdleTimeout } from '../auth/useIdleTimeout.js';

function Probe({ onTimeout }) {
  const { showWarning, secondsRemaining, staySignedIn } = useIdleTimeout({
    enabled: true,
    onTimeout,
  });
  return (
    <div>
      {showWarning ? (
        <div role="status">
          Expiring in {secondsRemaining}s
          <button type="button" onClick={staySignedIn}>
            Stay signed in
          </button>
        </div>
      ) : (
        <span>active</span>
      )}
    </div>
  );
}

describe('useIdleTimeout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('shows warning at 14 minutes and calls onTimeout at 15 minutes', () => {
    const onTimeout = vi.fn();
    render(<Probe onTimeout={onTimeout} />);

    expect(screen.getByText('active')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(14 * 60 * 1000);
    });

    expect(screen.getByRole('status')).toHaveTextContent(/Expiring in/i);
    expect(onTimeout).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(60 * 1000);
    });

    expect(onTimeout).toHaveBeenCalledTimes(1);
  });
});
