import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { PlansTab } from '../features/plans/PlansTab.jsx';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const samplePlan = {
  id: 'plan-1',
  patientId: 'pat-1',
  title: 'RCT #36',
  diagnosis: 'Pulpitis',
  status: 'ACTIVE',
  estimatePaise: 500000,
  paidPaise: 150000,
  balancePaise: 350000,
  steps: [{ id: 'step-1', seq: 1, title: 'Access', status: 'PENDING' }],
};

describe('PlansTab & PaymentLedgerPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('renders balance, records payment with Idempotency-Key and integer paise; DOCTOR sees Reverse while ASSISTANT does not', async () => {
    const paymentPosts = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, opts) => {
        if (url === '/api/v1/plans/plan-1/payments' && (!opts?.method || opts.method === 'GET')) {
          return jsonResponse(200, {
            balance: { estimatePaise: 500000, paidPaise: 150000, balancePaise: 350000 },
            payments: [
              {
                id: 'pay-1',
                visitId: null,
                amountPaise: 150000,
                method: 'UPI',
                reversesId: null,
                reversed: false,
                paidAt: '2026-01-15T10:00:00Z',
              },
            ],
          });
        }
        if (url === '/api/v1/plans/plan-1/payments' && opts?.method === 'POST') {
          paymentPosts.push({
            headers: Object.fromEntries(opts.headers.entries()),
            body: JSON.parse(opts.body),
          });
          return jsonResponse(201, {
            payment: { id: 'pay-2', amountPaise: 100000, method: 'UPI' },
            balance: { estimatePaise: 500000, paidPaise: 250000, balancePaise: 250000 },
          });
        }
        return jsonResponse(404, {});
      })
    );

    const onChanged = vi.fn(async () => {});
    const { rerender } = render(
      <PlansTab patientId="pat-1" plans={[samplePlan]} isDoctor={false} onPlansChanged={onChanged} />
    );

    expect(screen.getByText('₹5,000.00')).toBeInTheDocument();
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getByText('₹3,500.00')).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /payments & ledger/i }));
    await screen.findByText('Payments Ledger');
    expect(screen.queryByRole('button', { name: /^reverse$/i })).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/amount \(₹\)/i), '1000.00');
    await user.click(screen.getByRole('button', { name: /record payment/i }));

    await waitFor(() => {
      expect(paymentPosts).toHaveLength(1);
    });
    expect(paymentPosts[0].headers['idempotency-key']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(paymentPosts[0].body.amountPaise).toBe(100000);

    // Rerender as DOCTOR -> Reverse button visible
    rerender(
      <PlansTab patientId="pat-1" plans={[samplePlan]} isDoctor={true} onPlansChanged={onChanged} />
    );
    expect(screen.getByRole('button', { name: /^reverse$/i })).toBeInTheDocument();
  });
});
