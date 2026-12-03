import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../../api/client.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatDateTime } from '../../utils/format.js';
import styles from './AuditLogsPage.module.css';

const ACTION_OPTIONS = [
  '',
  'AUTH_LOGIN',
  'PATIENT_CREATE',
  'PATIENT_VIEW',
  'PATIENT_SEARCH',
  'TOOTH_EVENT_CREATE',
  'MEDIA_UPLOAD_REQUEST',
  'MEDIA_CONFIRM',
  'MEDIA_PLAYBACK_URL',
  'MEDIA_DELETE',
  'PAYMENT_CREATE',
  'PAYMENT_REVERSAL',
];

const INITIAL_FILTERS = {
  action: '',
  patientId: '',
  from: '',
  to: '',
};

function buildQuery(filters, beforeId = null) {
  const params = new URLSearchParams();
  if (filters.action) params.set('action', filters.action);
  if (filters.patientId.trim()) params.set('patientId', filters.patientId.trim());
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (beforeId) params.set('beforeId', beforeId);
  const qs = params.toString();
  return `/audit-logs${qs ? `?${qs}` : ''}`;
}

export function AuditLogsPage() {
  const { clinic } = useAuth();
  const [draft, setDraft] = useState(INITIAL_FILTERS);
  const [applied, setApplied] = useState(INITIAL_FILTERS);

  const [logs, setLogs] = useState([]);
  const [nextBeforeId, setNextBeforeId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const loadInitial = useCallback(async (filters) => {
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(buildQuery(filters));
      setLogs(data.logs || []);
      setNextBeforeId(data.nextBeforeId ?? null);
    } catch (err) {
      setError(err?.message || 'Failed to load audit logs.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitial(applied);
  }, [applied, loadInitial]);

  const handleApply = (e) => {
    e.preventDefault();
    setApplied({ ...draft });
  };

  const handleReset = () => {
    setDraft(INITIAL_FILTERS);
    setApplied(INITIAL_FILTERS);
  };

  const handleLoadMore = async () => {
    if (!nextBeforeId || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const data = await apiFetch(buildQuery(applied, nextBeforeId));
      setLogs((prev) => [...prev, ...(data.logs || [])]);
      setNextBeforeId(data.nextBeforeId ?? null);
    } catch (err) {
      setError(err?.message || 'Failed to load older audit logs.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Audit Logs</h1>
          <p className={styles.subtitle}>
            Immutable doctor-only security &amp; clinical trail for{' '}
            <strong>{clinic?.name || 'Clinic'}</strong>.
          </p>
        </div>
      </div>

      <form className={styles.filterCard} onSubmit={handleApply}>
        <div className={styles.filterGrid}>
          <div className={styles.field}>
            <label htmlFor="audit-action" className={styles.label}>
              Action
            </label>
            <select
              id="audit-action"
              className={styles.select}
              value={draft.action}
              onChange={(e) => setDraft((f) => ({ ...f, action: e.target.value }))}
            >
              {ACTION_OPTIONS.map((act) => (
                <option key={act || 'ALL'} value={act}>
                  {act || 'All Actions'}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.field}>
            <label htmlFor="audit-patient" className={styles.label}>
              Patient ID (UUID)
            </label>
            <input
              id="audit-patient"
              type="text"
              className={styles.input}
              placeholder="Optional patient UUID"
              value={draft.patientId}
              onChange={(e) => setDraft((f) => ({ ...f, patientId: e.target.value }))}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="audit-from" className={styles.label}>
              From
            </label>
            <input
              id="audit-from"
              type="date"
              className={styles.input}
              value={draft.from}
              onChange={(e) => setDraft((f) => ({ ...f, from: e.target.value }))}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="audit-to" className={styles.label}>
              To
            </label>
            <input
              id="audit-to"
              type="date"
              className={styles.input}
              value={draft.to}
              onChange={(e) => setDraft((f) => ({ ...f, to: e.target.value }))}
            />
          </div>

          <div className={styles.filterActions}>
            <button type="submit" className={styles.primaryBtn}>
              Apply
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={handleReset}>
              Reset
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      <div className={styles.tableCard}>
        {loading ? (
          <div role="status" className={styles.empty}>
            Loading audit logs…
          </div>
        ) : logs.length === 0 ? (
          <div className={styles.empty}>No audit log entries match the current filters.</div>
        ) : (
          <>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Patient</th>
                  <th>Metadata</th>
                  <th>Source IP</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((log) => {
                  const metaEntries = Object.entries(log.metadata || {});
                  return (
                    <tr key={log.id}>
                      <td className={styles.mono}>{formatDateTime(log.createdAt)}</td>
                      <td>
                        <div className={styles.actorCell}>
                          <span>{log.actorName || log.actorEmail || 'System'}</span>
                          {log.actorRole && <span className={styles.badge}>{log.actorRole}</span>}
                        </div>
                      </td>
                      <td>
                        <span className={`${styles.badge} ${styles.actionBadge}`}>
                          {log.action}
                        </span>
                      </td>
                      <td>
                        {log.patientId ? (
                          <Link to={`/patients/${log.patientId}`} className={styles.patientLink}>
                            {log.patientRegNo || log.patientName || log.patientId}
                          </Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        {metaEntries.length === 0 ? (
                          '—'
                        ) : (
                          <div className={styles.metaTags}>
                            {metaEntries.map(([k, v]) => (
                              <span key={k} className={styles.metaTag}>
                                {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className={styles.mono}>{log.ip || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {nextBeforeId && (
              <div className={styles.footer}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                >
                  {loadingMore ? 'Loading…' : 'Load older logs'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
