import { useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatPaise, rupeesToPaise } from '../../utils/format.js';
import { PaymentLedgerPanel } from './PaymentLedgerPanel.jsx';
import styles from './PlansTab.module.css';

const PLAN_STATUSES = ['ACTIVE', 'COMPLETED', 'CANCELLED'];
const STEP_STATUSES = ['PENDING', 'DONE', 'SKIPPED'];

export function PlansTab({ patientId, plans, isDoctor, onPlansChanged }) {
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [estimateRupees, setEstimateRupees] = useState('');
  const [stepTitles, setStepTitles] = useState(['']);

  const [openLedgerPlanId, setOpenLedgerPlanId] = useState(null);
  const [addingStepPlanId, setAddingStepPlanId] = useState(null);
  const [newStepTitle, setNewStepTitle] = useState('');
  const [editingPlanId, setEditingPlanId] = useState(null);
  const [editPlanForm, setEditPlanForm] = useState({});

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleCreatePlan = async (e) => {
    e.preventDefault();
    setError('');
    const estimatePaise = rupeesToPaise(estimateRupees);
    if (estimatePaise === null) {
      setError('Enter a valid estimate in ₹ (up to 2 decimal places).');
      return;
    }
    const steps = stepTitles.map((s) => s.trim()).filter(Boolean).map((t) => ({ title: t }));
    if (title.trim().length < 2) {
      setError('Plan title must be at least 2 characters.');
      return;
    }
    if (steps.length === 0) {
      setError('Add at least one sitting step.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        title: title.trim(),
        estimatePaise,
        steps,
      };
      if (diagnosis.trim()) payload.diagnosis = diagnosis.trim();
      await apiFetch(`/patients/${patientId}/plans`, {
        method: 'POST',
        body: payload,
      });
      setTitle('');
      setDiagnosis('');
      setEstimateRupees('');
      setStepTitles(['']);
      setShowCreate(false);
      await onPlansChanged();
    } catch (err) {
      setError(err?.message || 'Failed to create treatment plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddStep = async (planId) => {
    if (!newStepTitle.trim()) return;
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/plans/${planId}/steps`, {
        method: 'POST',
        body: { title: newStepTitle.trim() },
      });
      setNewStepTitle('');
      setAddingStepPlanId(null);
      await onPlansChanged();
    } catch (err) {
      setError(err?.message || 'Failed to add sitting step.');
    } finally {
      setBusy(false);
    }
  };

  const handleStepStatus = async (stepId, status) => {
    setError('');
    setBusy(true);
    try {
      await apiFetch(`/plan-steps/${stepId}`, {
        method: 'PATCH',
        body: { status },
      });
      await onPlansChanged();
    } catch (err) {
      setError(err?.message || 'Failed to update step status.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePlanEdit = async (e) => {
    e.preventDefault();
    setError('');
    const estimatePaise = rupeesToPaise(editPlanForm.estimateRupees);
    if (estimatePaise === null) {
      setError('Invalid estimate in ₹.');
      return;
    }
    setBusy(true);
    try {
      await apiFetch(`/plans/${editingPlanId}`, {
        method: 'PATCH',
        body: {
          title: editPlanForm.title.trim(),
          diagnosis: editPlanForm.diagnosis.trim() ? editPlanForm.diagnosis.trim() : null,
          estimatePaise,
          status: editPlanForm.status,
        },
      });
      setEditingPlanId(null);
      await onPlansChanged();
    } catch (err) {
      setError(err?.message || 'Failed to update plan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className={styles.topBar}>
        <h2 style={{ margin: 0, fontSize: '1.15rem' }}>Treatment Plans &amp; Fees</h2>
        {isDoctor && (
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              setShowCreate((v) => !v);
              setError('');
            }}
          >
            {showCreate ? 'Close' : '+ New Treatment Plan'}
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      {isDoctor && showCreate && (
        <form className={styles.formCard} onSubmit={handleCreatePlan}>
          <div className={styles.fieldGrid}>
            <div className={styles.field}>
              <label htmlFor="plan-title">Plan Title *</label>
              <input
                id="plan-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Root Canal Therapy #36"
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="plan-diagnosis">Diagnosis</label>
              <input
                id="plan-diagnosis"
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="plan-estimate">Estimate (₹) *</label>
              <input
                id="plan-estimate"
                value={estimateRupees}
                onChange={(e) => setEstimateRupees(e.target.value)}
                placeholder="e.g. 5000.00"
              />
            </div>
            <div className={styles.field}>
              <label>Sitting Steps *</label>
              {stepTitles.map((st, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 'var(--space-2)' }}>
                  <input
                    style={{ flex: 1 }}
                    value={st}
                    onChange={(e) => {
                      const next = [...stepTitles];
                      next[idx] = e.target.value;
                      setStepTitles(next);
                    }}
                    placeholder={`Sitting ${idx + 1} title`}
                  />
                  {stepTitles.length > 1 && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => setStepTitles(stepTitles.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              <div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setStepTitles([...stepTitles, ''])}
                >
                  + Add Step Row
                </button>
              </div>
            </div>
            <div>
              <button type="submit" className={styles.primaryBtn} disabled={busy}>
                {busy ? 'Creating…' : 'Create Plan'}
              </button>
            </div>
          </div>
        </form>
      )}

      {plans.length === 0 ? (
        <div className={styles.card}>No treatment plans recorded yet.</div>
      ) : (
        plans.map((plan) => (
          <article key={plan.id} className={styles.card}>
            <div className={styles.planHeader}>
              <div>
                <h3 className={styles.planTitle}>{plan.title}</h3>
                {plan.diagnosis && (
                  <p style={{ color: 'var(--text-secondary)', margin: 0 }}>{plan.diagnosis}</p>
                )}
              </div>
              <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                <span className={styles.statusBadge}>{plan.status}</span>
                {isDoctor && (
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => {
                      setEditingPlanId(plan.id);
                      setEditPlanForm({
                        title: plan.title,
                        diagnosis: plan.diagnosis || '',
                        estimateRupees: (plan.estimatePaise / 100).toFixed(2),
                        status: plan.status,
                      });
                    }}
                  >
                    Edit Plan
                  </button>
                )}
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() =>
                    setOpenLedgerPlanId(openLedgerPlanId === plan.id ? null : plan.id)
                  }
                >
                  {openLedgerPlanId === plan.id ? 'Hide Ledger' : 'Payments & Ledger'}
                </button>
              </div>
            </div>

            {isDoctor && editingPlanId === plan.id && (
              <form className={styles.inlineForm} onSubmit={handleSavePlanEdit}>
                <div className={styles.field}>
                  <label>Title</label>
                  <input
                    value={editPlanForm.title}
                    onChange={(e) => setEditPlanForm({ ...editPlanForm, title: e.target.value })}
                  />
                </div>
                <div className={styles.field}>
                  <label>Diagnosis</label>
                  <input
                    value={editPlanForm.diagnosis}
                    onChange={(e) =>
                      setEditPlanForm({ ...editPlanForm, diagnosis: e.target.value })
                    }
                  />
                </div>
                <div className={styles.field}>
                  <label>Estimate (₹)</label>
                  <input
                    value={editPlanForm.estimateRupees}
                    onChange={(e) =>
                      setEditPlanForm({ ...editPlanForm, estimateRupees: e.target.value })
                    }
                  />
                </div>
                <div className={styles.field}>
                  <label>Status</label>
                  <select
                    value={editPlanForm.status}
                    onChange={(e) => setEditPlanForm({ ...editPlanForm, status: e.target.value })}
                  >
                    {PLAN_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit" className={styles.primaryBtn} disabled={busy}>
                  Save
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setEditingPlanId(null)}
                >
                  Cancel
                </button>
              </form>
            )}

            <div className={styles.feeBar}>
              <div>
                <div className={styles.feeLabel}>Estimate</div>
                <div className={`${styles.feeValue} tabular`}>
                  {formatPaise(plan.estimatePaise)}
                </div>
              </div>
              <div>
                <div className={styles.feeLabel}>Paid</div>
                <div className={`${styles.feeValue} tabular`}>{formatPaise(plan.paidPaise)}</div>
              </div>
              <div>
                <div className={styles.feeLabel}>Pending Balance</div>
                <div className={`${styles.feeValue} tabular`}>
                  {formatPaise(plan.balancePaise)}
                </div>
              </div>
            </div>

            <ul className={styles.stepsList}>
              {plan.steps.map((step) => (
                <li key={step.id} className={styles.stepRow}>
                  <span>
                    <strong className="tabular">#{step.seq}</strong> {step.title}
                  </span>
                  {isDoctor ? (
                    <select
                      aria-label={`Status for step ${step.seq}`}
                      value={step.status}
                      onChange={(e) => handleStepStatus(step.id, e.target.value)}
                      disabled={busy}
                    >
                      {STEP_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className={styles.statusBadge}>{step.status}</span>
                  )}
                </li>
              ))}
            </ul>

            {isDoctor &&
              (addingStepPlanId === plan.id ? (
                <div className={styles.inlineForm}>
                  <input
                    value={newStepTitle}
                    onChange={(e) => setNewStepTitle(e.target.value)}
                    placeholder="New sitting title"
                  />
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => handleAddStep(plan.id)}
                    disabled={busy}
                  >
                    Save Sitting
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setAddingStepPlanId(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => {
                    setAddingStepPlanId(plan.id);
                    setNewStepTitle('');
                  }}
                >
                  + Add Sitting
                </button>
              ))}

            {openLedgerPlanId === plan.id && (
              <PaymentLedgerPanel
                plan={plan}
                isDoctor={isDoctor}
                onBalanceChanged={onPlansChanged}
              />
            )}
          </article>
        ))
      )}
    </div>
  );
}
