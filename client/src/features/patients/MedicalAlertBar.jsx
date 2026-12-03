import { useState } from 'react';
import { apiFetch } from '../../api/client.js';
import styles from './MedicalAlertBar.module.css';

const ALERT_TYPES = [
  'DRUG_ALLERGY',
  'DIABETES',
  'HYPERTENSION',
  'BLOOD_THINNER',
  'ASTHMA',
  'PREGNANCY',
  'CUSTOM',
];

const SEVERITIES = ['HIGH', 'MEDIUM', 'LOW'];

export function MedicalAlertBar({ patientId, alerts, isDoctor, onChanged }) {
  const [showAdd, setShowAdd] = useState(false);
  const [type, setType] = useState('DRUG_ALLERGY');
  const [severity, setSeverity] = useState('HIGH');
  const [detail, setDetail] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editDetail, setEditDetail] = useState('');
  const [editSeverity, setEditSeverity] = useState('HIGH');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const hasHigh = alerts.some((a) => a.severity === 'HIGH');

  const handleAdd = async (e) => {
    e.preventDefault();
    setError('');
    if ((type === 'DRUG_ALLERGY' || type === 'CUSTOM') && !detail.trim()) {
      setError('Detail is required for DRUG_ALLERGY and CUSTOM alerts.');
      return;
    }

    setBusy(true);
    try {
      const payload = { type, severity };
      if (detail.trim()) payload.detail = detail.trim();
      await apiFetch(`/patients/${patientId}/alerts`, {
        method: 'POST',
        body: payload,
      });
      setDetail('');
      setShowAdd(false);
      await onChanged();
    } catch (err) {
      setError(err?.message || 'Failed to add alert.');
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async (alertId) => {
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/alerts/${alertId}`, {
        method: 'PATCH',
        body: { isActive: false },
      });
      await onChanged();
    } catch (err) {
      setError(err?.message || 'Failed to resolve alert.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/alerts/${editingId}`, {
        method: 'PATCH',
        body: {
          severity: editSeverity,
          detail: editDetail.trim() ? editDetail.trim() : null,
        },
      });
      setEditingId(null);
      await onChanged();
    } catch (err) {
      setError(err?.message || 'Failed to update alert.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Medical alerts"
      className={hasHigh ? `${styles.bar} ${styles.barHigh}` : styles.bar}
    >
      <div className={styles.barHeader}>
        <h2 className={styles.barTitle}>Medical Alerts</h2>
        {isDoctor && (
          <button
            type="button"
            className={styles.addBtn}
            onClick={() => {
              setShowAdd((v) => !v);
              setError('');
            }}
          >
            {showAdd ? 'Close' : '+ Add Alert'}
          </button>
        )}
      </div>

      {alerts.length === 0 ? (
        <p className={styles.calmText}>No known medical alerts.</p>
      ) : (
        <div className={styles.alertList}>
          {alerts.map((a) => (
            <div key={a.id} className={`${styles.alertChip} ${styles[`sev${a.severity}`]}`}>
              <strong>{a.severity}</strong>
              <span>{a.type}</span>
              {a.detail && <span>— {a.detail}</span>}
              {isDoctor && (
                <>
                  <button
                    type="button"
                    className={styles.chipAction}
                    onClick={() => {
                      setEditingId(a.id);
                      setEditDetail(a.detail || '');
                      setEditSeverity(a.severity);
                      setError('');
                    }}
                    disabled={busy}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    className={styles.chipAction}
                    onClick={() => handleResolve(a.id)}
                    disabled={busy}
                  >
                    Resolve
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" className={styles.errorText}>
          {error}
        </div>
      )}

      {isDoctor && showAdd && (
        <form className={styles.inlineForm} onSubmit={handleAdd}>
          <div className={styles.inlineField}>
            <label htmlFor="alert-type">Type</label>
            <select id="alert-type" value={type} onChange={(e) => setType(e.target.value)}>
              {ALERT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.inlineField}>
            <label htmlFor="alert-severity">Severity</label>
            <select
              id="alert-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.inlineField} style={{ flex: 1, minWidth: '180px' }}>
            <label htmlFor="alert-detail">Detail</label>
            <input
              id="alert-detail"
              value={detail}
              onChange={(e) => setDetail(e.target.value)}
              placeholder="e.g. Penicillin allergy"
            />
          </div>

          <button type="submit" className={styles.addBtn} disabled={busy}>
            Save Alert
          </button>
        </form>
      )}

      {isDoctor && editingId && (
        <form className={styles.inlineForm} onSubmit={handleSaveEdit}>
          <div className={styles.inlineField}>
            <label htmlFor="edit-alert-sev">Severity</label>
            <select
              id="edit-alert-sev"
              value={editSeverity}
              onChange={(e) => setEditSeverity(e.target.value)}
            >
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.inlineField} style={{ flex: 1, minWidth: '180px' }}>
            <label htmlFor="edit-alert-detail">Detail</label>
            <input
              id="edit-alert-detail"
              value={editDetail}
              onChange={(e) => setEditDetail(e.target.value)}
            />
          </div>
          <button type="submit" className={styles.addBtn} disabled={busy}>
            Update
          </button>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => setEditingId(null)}
          >
            Cancel
          </button>
        </form>
      )}
    </section>
  );
}
