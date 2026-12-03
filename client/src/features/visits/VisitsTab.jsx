import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatDateTime, parseFdiList } from '../../utils/format.js';
import styles from './VisitsTab.module.css';

export function VisitsTab({ patientId, plans, isDoctor }) {
  const [visits, setVisits] = useState([]);
  const [nextBefore, setNextBefore] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showLogForm, setShowLogForm] = useState(false);
  const [planId, setPlanId] = useState('');
  const [stepId, setStepId] = useState('');
  const [teethInput, setTeethInput] = useState('');
  const [nextSittingDate, setNextSittingDate] = useState('');
  const [nextSittingNote, setNextSittingNote] = useState('');

  const [noteVisitId, setNoteVisitId] = useState(null);
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [prescription, setPrescription] = useState('');
  const [postOp, setPostOp] = useState('');
  const [busy, setBusy] = useState(false);

  const loadVisits = useCallback(
    async (beforeCursor = null) => {
      if (!beforeCursor) setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (beforeCursor) params.set('before', beforeCursor);
        const qs = params.toString();
        const data = await apiFetch(`/patients/${patientId}/visits${qs ? `?${qs}` : ''}`);
        if (beforeCursor) {
          setVisits((prev) => [...prev, ...(data.visits || [])]);
        } else {
          setVisits(data.visits || []);
        }
        setNextBefore(data.nextBefore || null);
      } catch (err) {
        setError(err?.message || 'Failed to load visits.');
      } finally {
        setLoading(false);
      }
    },
    [patientId]
  );

  useEffect(() => {
    loadVisits();
  }, [loadVisits]);

  const selectedPlan = plans.find((p) => p.id === planId) || null;

  const handleLogVisit = async (e) => {
    e.preventDefault();
    setError('');
    const parsedTeeth = parseFdiList(teethInput);
    if (parsedTeeth.error) {
      setError(parsedTeeth.error);
      return;
    }
    if (nextSittingDate && !planId) {
      setError('Select a treatment plan to schedule a next sitting date.');
      return;
    }

    const body = {
      teeth: parsedTeeth.teeth,
    };
    if (planId) body.planId = planId;
    if (stepId) body.stepId = stepId;
    if (nextSittingDate) body.nextSittingDate = nextSittingDate;
    if (nextSittingNote.trim()) body.nextSittingNote = nextSittingNote.trim();

    setBusy(true);
    try {
      await apiFetch(`/patients/${patientId}/visits`, {
        method: 'POST',
        body,
      });
      setPlanId('');
      setStepId('');
      setTeethInput('');
      setNextSittingDate('');
      setNextSittingNote('');
      setShowLogForm(false);
      await loadVisits();
    } catch (err) {
      setError(err?.message || 'Failed to log visit.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveNote = async (e) => {
    e.preventDefault();
    setError('');
    if (!clinicalNotes.trim() && !prescription.trim() && !postOp.trim()) {
      setError('Enter at least one note, prescription, or post-op instruction.');
      return;
    }

    const body = {};
    if (clinicalNotes.trim()) body.clinicalNotes = clinicalNotes.trim();
    if (prescription.trim()) body.prescription = prescription.trim();
    if (postOp.trim()) body.postOp = postOp.trim();

    setBusy(true);
    try {
      await apiFetch(`/visits/${noteVisitId}/notes`, {
        method: 'POST',
        body,
      });
      setNoteVisitId(null);
      setClinicalNotes('');
      setPrescription('');
      setPostOp('');
      await loadVisits();
    } catch (err) {
      setError(err?.message || 'Failed to save note.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className={styles.topBar}>
        <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Visits &amp; Clinical Notes</h2>
        <button
          type="button"
          className={styles.primaryBtn}
          onClick={() => {
            setShowLogForm((v) => !v);
            setError('');
          }}
        >
          {showLogForm ? 'Close' : '+ Log Visit'}
        </button>
      </div>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      {showLogForm && (
        <form className={styles.card} onSubmit={handleLogVisit}>
          <div className={styles.formGrid}>
            <div className={styles.field}>
              <label htmlFor="visit-plan">Treatment Plan (optional)</label>
              <select
                id="visit-plan"
                value={planId}
                onChange={(e) => {
                  setPlanId(e.target.value);
                  setStepId('');
                  if (!e.target.value) {
                    setNextSittingDate('');
                    setNextSittingNote('');
                  }
                }}
              >
                <option value="">None</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="visit-step">Sitting Step (optional)</label>
              <select
                id="visit-step"
                value={stepId}
                onChange={(e) => setStepId(e.target.value)}
                disabled={!selectedPlan}
              >
                <option value="">None</option>
                {selectedPlan?.steps?.map((s) => (
                  <option key={s.id} value={s.id}>
                    #{s.seq} {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className={styles.field}>
              <label htmlFor="visit-teeth">Treated FDI Teeth (comma-separated)</label>
              <input
                id="visit-teeth"
                value={teethInput}
                onChange={(e) => setTeethInput(e.target.value)}
                placeholder="e.g. 36, 37"
              />
            </div>

            <div className={styles.field}>
              <label htmlFor="visit-next-date">Next Sitting Date</label>
              <input
                id="visit-next-date"
                type="date"
                value={nextSittingDate}
                onChange={(e) => setNextSittingDate(e.target.value)}
                disabled={!planId}
              />
            </div>

            <div className={styles.field} style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="visit-next-note">Next Sitting Note</label>
              <input
                id="visit-next-note"
                value={nextSittingNote}
                onChange={(e) => setNextSittingNote(e.target.value)}
                disabled={!planId || !nextSittingDate}
                placeholder="e.g. Obturation & crown prep"
              />
            </div>
          </div>

          <div style={{ marginTop: 'var(--space-3)' }}>
            <button type="submit" className={styles.primaryBtn} disabled={busy}>
              {busy ? 'Saving…' : 'Save Visit'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div role="status">Loading visits…</div>
      ) : visits.length === 0 ? (
        <div className={styles.card}>No visits recorded yet.</div>
      ) : (
        <>
          {visits.map((v) => (
            <article key={v.id} className={styles.card}>
              <div className={styles.visitHeader}>
                <div>
                  <strong className="tabular">{formatDateTime(v.visitedAt)}</strong>{' '}
                  {v.plan && (
                    <span className={styles.badge}>
                      {v.plan.title}
                      {v.step ? ` · #${v.step.seq} ${v.step.title}` : ''}
                    </span>
                  )}
                </div>
                {isDoctor && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      setNoteVisitId(v.id);
                      setClinicalNotes(v.note?.clinicalNotes || '');
                      setPrescription(v.note?.prescription || '');
                      setPostOp(v.note?.postOp || '');
                      setError('');
                    }}
                  >
                    {v.note ? 'Revise Note' : '+ Add Note'}
                  </button>
                )}
              </div>

              {v.teeth.length > 0 && (
                <div style={{ marginBottom: 'var(--space-2)' }}>
                  {v.teeth.map((t) => (
                    <span key={t} className={`${styles.toothChip} tabular`}>
                      #{t}
                    </span>
                  ))}
                </div>
              )}

              {v.note && (
                <div className={styles.noteBox}>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginBottom: 4 }}>
                    Version <span className="tabular">v{v.note.version}</span> ·{' '}
                    {formatDateTime(v.note.createdAt)}
                  </div>
                  {v.note.clinicalNotes && (
                    <p style={{ marginBottom: 4 }}>
                      <strong>Notes:</strong> {v.note.clinicalNotes}
                    </p>
                  )}
                  {v.note.prescription && (
                    <p style={{ marginBottom: 4 }}>
                      <strong>Prescription:</strong> {v.note.prescription}
                    </p>
                  )}
                  {v.note.postOp && (
                    <p style={{ marginBottom: 0 }}>
                      <strong>Post-Op:</strong> {v.note.postOp}
                    </p>
                  )}
                </div>
              )}

              {isDoctor && noteVisitId === v.id && (
                <form className={styles.noteBox} onSubmit={handleSaveNote}>
                  <div className={styles.field} style={{ marginBottom: 'var(--space-2)' }}>
                    <label htmlFor={`cn-${v.id}`}>Clinical Notes</label>
                    <textarea
                      id={`cn-${v.id}`}
                      rows={2}
                      value={clinicalNotes}
                      onChange={(e) => setClinicalNotes(e.target.value)}
                    />
                  </div>
                  <div className={styles.field} style={{ marginBottom: 'var(--space-2)' }}>
                    <label htmlFor={`rx-${v.id}`}>Prescription</label>
                    <textarea
                      id={`rx-${v.id}`}
                      rows={2}
                      value={prescription}
                      onChange={(e) => setPrescription(e.target.value)}
                    />
                  </div>
                  <div className={styles.field} style={{ marginBottom: 'var(--space-2)' }}>
                    <label htmlFor={`po-${v.id}`}>Post-Op Instructions</label>
                    <textarea
                      id={`po-${v.id}`}
                      rows={2}
                      value={postOp}
                      onChange={(e) => setPostOp(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                    <button type="submit" className={styles.primaryBtn} disabled={busy}>
                      Save New Version
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setNoteVisitId(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </article>
          ))}

          {nextBefore && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => loadVisits(nextBefore)}
            >
              Load older visits
            </button>
          )}
        </>
      )}
    </div>
  );
}
