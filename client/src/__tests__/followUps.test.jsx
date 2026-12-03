import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { FollowUpsPage } from '../features/followups/FollowUpsPage.jsx';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('FollowUpsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('switching buckets fetches right query param and Mark Done calls PATCH', async () => {
    const calls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, opts) => {
        calls.push({ url, method: opts?.method || 'GET', body: opts?.body });
        if (url.startsWith('/api/v1/follow-ups?bucket=today')) {
          return jsonResponse(200, { bucket: 'today', today: '2026-12-03', hasMore: false, items: [] });
        }
        if (url.startsWith('/api/v1/follow-ups?bucket=overdue')) {
          return jsonResponse(200, {
            bucket: 'overdue',
            today: '2026-12-03',
            hasMore: false,
            items: [
              {
                id: 'fu-1',
                kind: 'SITTING',
                dueDate: '2026-12-01',
                daysOverdue: 2,
                note: 'Crown cementation',
                patient: { id: 'p1', regNo: 'DN-2026-0001', fullName: 'Aarav', phone: '+919876543210' },
                plan: { id: 'pl1', title: 'Crown #36' },
              },
            ],
          });
        }
        if (url.startsWith('/api/v1/follow-ups?bucket=upcoming')) {
          return jsonResponse(200, { bucket: 'upcoming', today: '2026-12-03', hasMore: false, items: [] });
        }
        if (url === '/api/v1/follow-ups/fu-1' && opts?.method === 'PATCH') {
          return jsonResponse(200, { followUp: { id: 'fu-1', status: 'DONE' } });
        }
        return jsonResponse(404, {});
      })
    );

    render(
      <MemoryRouter>
        <FollowUpsPage />
      </MemoryRouter>
    );

    const user = userEvent.setup();
    await screen.findByText(/no pending follow-ups/i);

    await user.click(screen.getByRole('tab', { name: /overdue/i }));
    await screen.findByText('Aarav');
    expect(screen.getByText('2d overdue')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /mark done/i }));
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/v1/follow-ups/fu-1' && c.method === 'PATCH')).toBe(
        true
      );
    });

    await user.click(screen.getByRole('tab', { name: /upcoming/i }));
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/v1/follow-ups?bucket=upcoming')).toBe(true);
    });
  });
});
