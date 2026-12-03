import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatDateTime, formatPaise, rupeesToPaise } from '../../utils/format.js';
import styles from './PlansTab.module.css';

const METHODS = ['UPI', 'CASH', 'CARD', 'OTHER'];
const REVERSAL_REASONS = ['DATA_ENTRY_ERROR', 'DUPLICATE', 'REFUND', 'OTHER'];

export function PaymentLedgerPanel({ plan, isDoctor, onBalanceChanged }) {
  const [ledger, setLedger] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [amountRupees, setAmountRupees] = useState('');
  const [method, setMethod] = useState('UPI');
  const [submitting, setSubmitting] = useState(false);

  const [reversingId, setReversingId] = useState(null);
  const [reasonCode, setReasonCode] = useState('DATA_ENTRY_ERROR');

  const idempotencyKeyRef = useRef(crypto.randomUUID());

  const loadLedger = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`/plans/${plan.id}/payments`);
      setLedger(data);
    } catch (err) {
      setError(err?.message || 'Failed to load payments.');
    } finally {
      setLoading(false);
    }
  }, [plan.id]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const handleRecordPayment = async (e) => {
    e.preventDefault();
    setError('');
    const paise = rupeesToPaise(amountRupees);
    if (paise === null || paise < 1) {
      setError('Enter a valid positive amount in ₹ (up to 2 decimal places).');
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch(`/plans/${plan.id}/payments`, {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        body: {
          amountPaise: paise,
          method,
        },
      });
      idempotencyKeyRef.current = crypto.randomUUID();
      setAmountRupees('');
      await Promise.all([loadLedger(), onBalanceChanged()]);
    } catch (err) {
      if (err?.status && err.status >= 400 && err.status < 500) {
        idempotencyKeyRef.current = crypto.randomUUID();
      }
      setError(err?.message || 'Payment failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReversal = async (paymentId) => {
    setError('');
    setSubmitting(true);
    try {
      await apiFetch(`/payments/${paymentId}/reversal`, {
        method: 'POST',
        body: { reasonCode },
      });
      setReversingId(null);
      await Promise.all([loadLedger(), onBalanceChanged()]);
    } catch (err) {
      setError(err?.message || 'Reversal failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const balancePaise = ledger?.balance?.balancePaise ?? plan.balancePaise;
  const canPay = plan.status !== 'CANCELLED' && balancePaise > 0;

  return (
    <div className={styles.ledgerBox}>
      <h4 style={{ margin: '0 0 var(--space-2)' }}>Payments Ledger</h4>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      {loading ? (
        <div role="status">Loading ledger…</div>
      ) : (
        <>
          {ledger?.payments?.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem' }}>
              No payments recorded yet.
            </p>
          ) : (
            <table className={styles.ledgerTable}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Status</th>
                  {isDoctor && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {ledger?.payments?.map((p) => (
                  <tr key={p.id} className={p.amountPaise < 0 ? styles.reversalRow : undefined}>
                    <td className="tabular">{formatDateTime(p.paidAt)}</td>
                    <td>{p.method}</td>
                    <td className="tabular">{formatPaise(p.amountPaise)}</td>
                    <td>
                      {p.amountPaise < 0 ? 'Reversal' : p.reversed ? 'Reversed' : 'Recorded'}
                    </td>
                    {isDoctor && (
                      <td>
                        {p.amountPaise > 0 && !p.reversed && (
                          <button
                            type="button"
                            className={styles.dangerBtn}
                            onClick={() => setReversingId(p.id)}
                            disabled={submitting}
                          >
                            Reverse
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {isDoctor && reversingId && (
            <div className={styles.inlineForm} style={{ marginBottom: 'var(--space-3)' }}>
              <div className={styles.field}>
                <label htmlFor="rev-reason">Reversal Reason</label>
                <select
                  id="rev-reason"
                  value={reasonCode}
                  onChange={(e) => setReasonCode(e.target.value)}
                >
                  {REVERSAL_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                className={styles.dangerBtn}
                onClick={() => handleConfirmReversal(reversingId)}
                disabled={submitting}
              >
                Confirm Reversal
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setReversingId(null)}
              >
                Cancel
              </button>
            </div>
          )}

          <form className={styles.inlineForm} onSubmit={handleRecordPayment}>
            <div className={styles.field}>
              <label htmlFor={`pay-amt-${plan.id}`}>Amount (₹)</label>
              <input
                id={`pay-amt-${plan.id}`}
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                placeholder="e.g. 1500.00"
                disabled={!canPay || submitting}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor={`pay-method-${plan.id}`}>Method</label>
              <select
                id={`pay-method-${plan.id}`}
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                disabled={!canPay || submitting}
              >
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className={styles.primaryBtn} disabled={!canPay || submitting}>
              {submitting ? 'Recording…' : 'Record Payment'}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
