import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatDateOnly, getClinicToday } from '../../utils/format.js';
import styles from './FollowUpsPage.module.css';

const KINDS = ['SITTING', 'RECALL', 'CHECKUP'];

export function PatientFollowUpsTab({ patientId, plans }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [kind, setKind] = useState('RECALL');
  const [dueDate, setDueDate] = useState(getClinicToday());
  const [planId, setPlanId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const loadPatientFollowUps = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [overdue, today, upcoming] = await Promise.all([
        apiFetch('/follow-ups?bucket=overdue'),
        apiFetch('/follow-ups?bucket=today'),
        apiFetch('/follow-ups?bucket=upcoming&days=90'),
      ]);
      const combined = [...(overdue.items || []), ...(today.items || []), ...(upcoming.items || [])];
      setItems(combined.filter((i) => i.patient.id === patientId));
    } catch (err) {
      setError(err?.message || 'Failed to load follow-ups.');
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    loadPatientFollowUps();
  }, [loadPatientFollowUps]);

  const handleSchedule = async (e) => {
    e.preventDefault();
    setError('');
    if (kind === 'SITTING' && !planId) {
      setError('SITTING follow-up requires selecting a treatment plan.');
      return;
    }

    const body = { kind, dueDate };
    if (planId) body.planId = planId;
    if (note.trim()) body.note = note.trim();

    setBusy(true);
    try {
      await apiFetch(`/patients/${patientId}/follow-ups`, {
        method: 'POST',
        body,
      });
      setNote('');
      await loadPatientFollowUps();
    } catch (err) {
      setError(err?.message || 'Failed to schedule follow-up.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <h2 style={{ margin: '0 0 var(--space-4)', fontSize: '1.15rem' }}>Schedule Follow-Up</h2>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      <form className={styles.card} onSubmit={handleSchedule}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', alignItems: 'flex-end' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label htmlFor="pfu-kind">Kind</label>
            <select id="pfu-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label htmlFor="pfu-date">Due Date</label>
            <input
              id="pfu-date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <label htmlFor="pfu-plan">Plan</label>
            <select id="pfu-plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              <option value="">None</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 160 }}>
            <label htmlFor="pfu-note">Note</label>
            <input id="pfu-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <button type="submit" className={styles.primaryBtn} disabled={busy}>
            + Schedule Follow-Up
          </button>
        </div>
      </form>

      {loading ? (
        <div role="status">Loading follow-ups…</div>
      ) : items.length === 0 ? (
        <div className={styles.card}>No pending follow-ups for this patient.</div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Due Date</th>
                <th>Kind</th>
                <th>Plan</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="tabular">{formatDateOnly(i.dueDate)}</td>
                  <td>{i.kind}</td>
                  <td>{i.plan?.title || '—'}</td>
                  <td>{i.note || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
