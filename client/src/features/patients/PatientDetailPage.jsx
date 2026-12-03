import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { apiFetch } from '../../api/client.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { formatDateOnly } from '../../utils/format.js';
import { PatientFollowUpsTab } from '../followups/PatientFollowUpsTab.jsx';
import { MediaVaultTab } from '../media/MediaVaultTab.jsx';
import { OdontogramTab } from '../odontogram/OdontogramTab.jsx';
import { PlansTab } from '../plans/PlansTab.jsx';
import { VisitsTab } from '../visits/VisitsTab.jsx';
import { MedicalAlertBar } from './MedicalAlertBar.jsx';
import styles from './PatientDetailPage.module.css';

export function PatientDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const isDoctor = user?.role === 'DOCTOR';

  const [patient, setPatient] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('plans');

  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadProfile = useCallback(async () => {
    const data = await apiFetch(`/patients/${id}`);
    setPatient(data.patient);
    setAlerts(data.alerts || []);
  }, [id]);

  const loadPlans = useCallback(async () => {
    const data = await apiFetch(`/patients/${id}/plans`);
    setPlans(data.plans || []);
  }, [id]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      await Promise.all([loadProfile(), loadPlans()]);
    } catch (err) {
      setError(err?.message || 'Failed to load patient record.');
    } finally {
      setLoading(false);
    }
  }, [loadPlans, loadProfile]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const startEdit = () => {
    setEditForm({
      fullName: patient.fullName || '',
      phone: patient.phone || '',
      dob: patient.dob || '',
      sex: patient.sex || '',
      address: patient.address || '',
    });
    setEditError('');
    setEditing(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setEditError('');
    if (editForm.fullName.trim().length < 2) {
      setEditError('Full name must be at least 2 characters.');
      return;
    }
    setSavingEdit(true);
    try {
      const data = await apiFetch(`/patients/${id}`, {
        method: 'PATCH',
        body: {
          fullName: editForm.fullName.trim(),
          phone: editForm.phone.trim(),
          dob: editForm.dob || null,
          sex: editForm.sex || null,
          address: editForm.address.trim() ? editForm.address.trim() : null,
        },
      });
      setPatient(data.patient);
      setEditing(false);
    } catch (err) {
      setEditError(err?.message || 'Failed to update demographics.');
    } finally {
      setSavingEdit(false);
    }
  };

  if (loading) {
    return <div role="status">Loading patient record…</div>;
  }

  if (error || !patient) {
    return (
      <div>
        <Link to="/patients" className={styles.backLink}>
          ← Back to Patients
        </Link>
        <div role="alert" className={styles.errorBox}>
          {error || 'Patient not found.'}
        </div>
      </div>
    );
  }

  return (
    <div>
      <Link to="/patients" className={styles.backLink}>
        ← Back to Patients
      </Link>

      {location.state?.justRegisteredRegNo && (
        <div role="status" className={styles.successBanner}>
          Patient registered successfully. Registration number:{' '}
          <strong className="tabular">{location.state.justRegisteredRegNo}</strong>
        </div>
      )}

      <MedicalAlertBar
        patientId={patient.id}
        alerts={alerts}
        isDoctor={isDoctor}
        onChanged={loadProfile}
      />

      <section className={styles.profileCard}>
        <div className={styles.profileTop}>
          <div className={styles.profileIdentity}>
            <div className={styles.avatar} aria-hidden="true">
              {patient.fullName
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((s) => s[0]?.toUpperCase() || '')
                .join('')}
            </div>
            <div>
              <h1 className={styles.patientName}>{patient.fullName}</h1>
              <span className={`${styles.regBadge} tabular`}>{patient.regNo}</span>
            </div>
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={startEdit}>
            Edit Demographics
          </button>
        </div>

        <div className={styles.metaGrid}>
          <div>
            <div className={styles.metaLabel}>Phone</div>
            <div className="tabular">{patient.phone}</div>
          </div>
          <div>
            <div className={styles.metaLabel}>Date of Birth</div>
            <div className="tabular">{formatDateOnly(patient.dob)}</div>
          </div>
          <div>
            <div className={styles.metaLabel}>Sex</div>
            <div>{patient.sex || '—'}</div>
          </div>
          <div>
            <div className={styles.metaLabel}>Address</div>
            <div>{patient.address || '—'}</div>
          </div>
        </div>

        {editing && (
          <form className={styles.editForm} onSubmit={handleSaveEdit}>
            {editError && (
              <div role="alert" className={styles.errorBox} style={{ gridColumn: '1 / -1' }}>
                {editError}
              </div>
            )}
            <div className={styles.field}>
              <label htmlFor="edit-fullname">Full Name</label>
              <input
                id="edit-fullname"
                value={editForm.fullName}
                onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="edit-phone">Phone</label>
              <input
                id="edit-phone"
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="edit-dob">DOB</label>
              <input
                id="edit-dob"
                type="date"
                value={editForm.dob}
                onChange={(e) => setEditForm({ ...editForm, dob: e.target.value })}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="edit-sex">Sex</label>
              <select
                id="edit-sex"
                value={editForm.sex}
                onChange={(e) => setEditForm({ ...editForm, sex: e.target.value })}
              >
                <option value="">Not specified</option>
                <option value="F">F</option>
                <option value="M">M</option>
                <option value="OTHER">OTHER</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="edit-address">Address</label>
              <input
                id="edit-address"
                value={editForm.address}
                onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
              />
            </div>
            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 'var(--space-2)' }}>
              <button type="submit" className={styles.primaryBtn} disabled={savingEdit}>
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      <div className={styles.tabs} role="tablist" aria-label="Patient sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'plans'}
          className={
            activeTab === 'plans' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn
          }
          onClick={() => setActiveTab('plans')}
        >
          Treatment Plans &amp; Fees
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'visits'}
          className={
            activeTab === 'visits' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn
          }
          onClick={() => setActiveTab('visits')}
        >
          Visits &amp; Notes
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'followups'}
          className={
            activeTab === 'followups' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn
          }
          onClick={() => setActiveTab('followups')}
        >
          Follow-Ups
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'odontogram'}
          className={
            activeTab === 'odontogram' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn
          }
          onClick={() => setActiveTab('odontogram')}
        >
          Odontogram
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'media'}
          className={
            activeTab === 'media' ? `${styles.tabBtn} ${styles.tabBtnActive}` : styles.tabBtn
          }
          onClick={() => setActiveTab('media')}
        >
          Media Vault
        </button>
      </div>

      {activeTab === 'plans' && (
        <PlansTab
          patientId={patient.id}
          plans={plans}
          isDoctor={isDoctor}
          onPlansChanged={loadPlans}
        />
      )}
      {activeTab === 'visits' && (
        <VisitsTab patientId={patient.id} plans={plans} isDoctor={isDoctor} />
      )}
      {activeTab === 'followups' && (
        <PatientFollowUpsTab patientId={patient.id} plans={plans} />
      )}
      {activeTab === 'odontogram' && (
        <OdontogramTab patientId={patient.id} isDoctor={isDoctor} />
      )}
      {activeTab === 'media' && (
        <MediaVaultTab patientId={patient.id} isDoctor={isDoctor} />
      )}
    </div>
  );
}
