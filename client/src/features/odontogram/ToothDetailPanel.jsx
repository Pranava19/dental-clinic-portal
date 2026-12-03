import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatDateTime } from '../../utils/format.js';
import { getToothStatusMeta, TOOTH_STATUS_ORDER } from './fdiConstants.js';
import styles from './OdontogramChart.module.css';

export function ToothDetailPanel({
  patientId,
  fdi,
  detail,
  loading,
  error,
  visits,
  isDoctor,
  onEventCreated,
  onOpenMedia,
}) {
  const [status, setStatus] = useState(detail?.currentStatus || 'HEALTHY');
  const [visitId, setVisitId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(() => {
    setStatus(detail?.currentStatus || 'HEALTHY');
    setVisitId('');
    setNote('');
    setSubmitError('');
  }, [fdi, detail?.currentStatus]);

  if (!fdi) {
    return (
      <aside className={styles.panel} aria-label="Tooth details">
        <p className={styles.mutedText}>
          Select any tooth on the 32-tooth FDI chart to inspect its status history, linked visits,
          and clinical media.
        </p>
      </aside>
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError('');
    setSubmitting(true);
    try {
      await apiFetch(`/patients/${patientId}/teeth/${fdi}/events`, {
        method: 'POST',
        body: {
          status,
          ...(visitId ? { visitId } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setNote('');
      setVisitId('');
      await onEventCreated(fdi);
    } catch (err) {
      setSubmitError(err?.message || 'Failed to update tooth status.');
    } finally {
      setSubmitting(false);
    }
  };

  const currentMeta = getToothStatusMeta(detail?.currentStatus || 'HEALTHY');

  return (
    <aside className={styles.panel} aria-label={`Tooth ${fdi} details`}>
      <div className={styles.panelHeader}>
        <div>
          <h3 className={styles.panelTitle}>Tooth {fdi}</h3>
          <span className={styles.mutedText}>FDI Notation</span>
        </div>
        <span
          className={styles.statusBadge}
          style={{ backgroundColor: currentMeta.badgeBg, color: currentMeta.badgeText }}
        >
          {currentMeta.label}
        </span>
      </div>

      {loading && <div role="status">Loading tooth history…</div>}
      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      {!loading && !error && detail && (
        <>
          {isDoctor && (
            <form className={styles.form} onSubmit={handleSubmit}>
              <div className={styles.field}>
                <label htmlFor="tooth-status-select" className={styles.fieldLabel}>
                  Update Tooth Status
                </label>
                <select
                  id="tooth-status-select"
                  className={styles.select}
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {TOOTH_STATUS_ORDER.map((key) => (
                    <option key={key} value={key}>
                      {getToothStatusMeta(key).label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.field}>
                <label htmlFor="tooth-visit-select" className={styles.fieldLabel}>
                  Linked Visit (optional)
                </label>
                <select
                  id="tooth-visit-select"
                  className={styles.select}
                  value={visitId}
                  onChange={(e) => setVisitId(e.target.value)}
                >
                  <option value="">None</option>
                  {(visits || []).map((v) => (
                    <option key={v.id} value={v.id}>
                      {formatDateTime(v.visitedAt)}
                      {v.plan?.title ? ` — ${v.plan.title}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.field}>
                <label htmlFor="tooth-note-input" className={styles.fieldLabel}>
                  Clinical Note (optional)
                </label>
                <textarea
                  id="tooth-note-input"
                  rows={2}
                  className={styles.textarea}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g., Disto-occlusal caries, planned restoration"
                />
              </div>

              {submitError && (
                <div role="alert" className={styles.errorBox}>
                  {submitError}
                </div>
              )}

              <button type="submit" className={styles.primaryBtn} disabled={submitting}>
                {submitting ? 'Saving…' : 'Save Tooth Status'}
              </button>
            </form>
          )}

          <h4 className={styles.sectionHeading}>Status History</h4>
          {detail.events.length === 0 ? (
            <p className={styles.mutedText}>No recorded events (defaults to Healthy).</p>
          ) : (
            <ul className={styles.list}>
              {detail.events.map((ev) => {
                const meta = getToothStatusMeta(ev.status);
                return (
                  <li key={ev.id} className={styles.listItem}>
                    <div className={styles.itemTop}>
                      <span
                        className={styles.statusBadge}
                        style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                      >
                        {meta.label}
                      </span>
                      <span className={styles.mutedText}>{formatDateTime(ev.recordedAt)}</span>
                    </div>
                    {ev.note && <div>{ev.note}</div>}
                  </li>
                );
              })}
            </ul>
          )}

          <h4 className={styles.sectionHeading}>Linked Visits</h4>
          {detail.visits.length === 0 ? (
            <p className={styles.mutedText}>No visits linked to this tooth.</p>
          ) : (
            <ul className={styles.list}>
              {detail.visits.map((v) => (
                <li key={v.id} className={styles.listItem}>
                  <div className={styles.itemTop}>
                    <strong>{formatDateTime(v.visitedAt)}</strong>
                    {v.plan?.title && <span className={styles.mutedText}>{v.plan.title}</span>}
                  </div>
                  {v.note?.clinicalNotes && <div>{v.note.clinicalNotes}</div>}
                </li>
              ))}
            </ul>
          )}

          <h4 className={styles.sectionHeading}>Linked Media</h4>
          {detail.media.length === 0 ? (
            <p className={styles.mutedText}>No active media linked to this tooth.</p>
          ) : (
            <ul className={styles.list}>
              {detail.media.map((m) => (
                <li key={m.id} className={styles.listItem}>
                  <div className={styles.itemTop}>
                    <span>
                      <strong>{m.kind}</strong> · {m.phase}
                    </span>
                    <button
                      type="button"
                      className={styles.linkBtn}
                      onClick={() => onOpenMedia?.(m)}
                    >
                      View / Play
                    </button>
                  </div>
                  <div className={styles.mutedText}>{formatDateTime(m.createdAt)}</div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </aside>
  );
}
