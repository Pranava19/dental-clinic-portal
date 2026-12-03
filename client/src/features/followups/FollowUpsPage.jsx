import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../api/client.js';
import { formatDateOnly } from '../../utils/format.js';
import styles from './FollowUpsPage.module.css';

const BUCKETS = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'today', label: 'Today' },
  { key: 'upcoming', label: 'Upcoming 14d' },
];

export function FollowUpsPage() {
  const [bucket, setBucket] = useState('today');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reschedId, setReschedId] = useState(null);
  const [reschedDate, setReschedDate] = useState('');
  const [busy, setBusy] = useState(false);

  const loadQueue = useCallback(async (targetBucket) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch(`/follow-ups?bucket=${targetBucket}`);
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load follow-up queue.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadQueue(bucket);
  }, [bucket, loadQueue]);

  const handleStatus = async (id, status) => {
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/follow-ups/${id}`, {
        method: 'PATCH',
        body: { status },
      });
      await loadQueue(bucket);
    } catch (err) {
      setError(err?.message || 'Failed to update follow-up.');
    } finally {
      setBusy(false);
    }
  };

  const handleReschedule = async (e) => {
    e.preventDefault();
    if (!reschedDate) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/follow-ups/${reschedId}`, {
        method: 'PATCH',
        body: { dueDate: reschedDate },
      });
      setReschedId(null);
      setReschedDate('');
      await loadQueue(bucket);
    } catch (err) {
      setError(err?.message || 'Failed to reschedule.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className={styles.headerRow}>
        <h1 style={{ margin: 0, fontSize: '1.5rem' }}>Follow-Up Queue</h1>
        {data?.today && (
          <span className="tabular" style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Clinic today: {formatDateOnly(data.today)}
          </span>
        )}
      </div>

      <div className={styles.tabs} role="tablist" aria-label="Follow-up buckets">
        {BUCKETS.map((b) => (
          <button
            key={b.key}
            type="button"
            role="tab"
            aria-selected={bucket === b.key}
            className={bucket === b.key ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn}
            onClick={() => setBucket(b.key)}
          >
            {b.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      {reschedId && (
        <form className={styles.card} onSubmit={handleReschedule}>
          <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
            <label htmlFor="resched-date">New Due Date:</label>
            <input
              id="resched-date"
              type="date"
              value={reschedDate}
              onChange={(e) => setReschedDate(e.target.value)}
            />
            <button type="submit" className={styles.primaryBtn} disabled={busy}>
              Save Date
            </button>
            <button
              type="button"
              className={styles.actionBtn}
              onClick={() => setReschedId(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div role="status">Loading queue…</div>
      ) : data?.items?.length === 0 ? (
        <div className={styles.card}>No pending follow-ups in this bucket.</div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Due Date</th>
                <th>Patient</th>
                <th>Kind</th>
                <th>Plan / Note</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data?.items?.map((item) => (
                <tr key={item.id}>
                  <td className="tabular">
                    {formatDateOnly(item.dueDate)}{' '}
                    {item.daysOverdue > 0 && (
                      <span className={styles.overdueBadge}>{item.daysOverdue}d overdue</span>
                    )}
                  </td>
                  <td>
                    <Link to={`/patients/${item.patient.id}`}>{item.patient.fullName}</Link>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }} className="tabular">
                      {item.patient.regNo} · {item.patient.phone}
                    </div>
                  </td>
                  <td>{item.kind}</td>
                  <td>
                    {item.plan?.title && <div>{item.plan.title}</div>}
                    {item.note && (
                      <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                        {item.note}
                      </div>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => handleStatus(item.id, 'DONE')}
                      disabled={busy}
                    >
                      Mark Done
                    </button>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => {
                        setReschedId(item.id);
                        setReschedDate(item.dueDate);
                      }}
                      disabled={busy}
                    >
                      Reschedule
                    </button>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => handleStatus(item.id, 'CANCELLED')}
                      disabled={busy}
                    >
                      Cancel
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
