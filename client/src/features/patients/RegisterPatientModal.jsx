import { useState } from 'react';
import { apiFetch } from '../../api/client.js';
import styles from './PatientsPage.module.css';

export function RegisterPatientModal({ onClose, onCreated }) {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState('');
  const [address, setAddress] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (fullName.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!phone.trim()) {
      setError('Phone number is required.');
      return;
    }

    const payload = {
      fullName: fullName.trim(),
      phone: phone.trim(),
    };
    if (dob) payload.dob = dob;
    if (sex) payload.sex = sex;
    if (address.trim()) payload.address = address.trim();

    setSubmitting(true);
    try {
      const data = await apiFetch('/patients', {
        method: 'POST',
        body: payload,
      });
      onCreated(data.patient);
    } catch (err) {
      setError(err?.message || 'Failed to register patient.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.modalBackdrop} role="dialog" aria-modal="true" aria-labelledby="reg-title">
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h2 id="reg-title" style={{ margin: 0, fontSize: '1.25rem' }}>
            Register New Patient
          </h2>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Close
          </button>
        </div>

        {error && (
          <div role="alert" className={styles.errorBox}>
            {error}
          </div>
        )}

        <form className={styles.formGrid} onSubmit={handleSubmit}>
          <div className={styles.field}>
            <label htmlFor="reg-fullname">Full Name *</label>
            <input
              id="reg-fullname"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              disabled={submitting}
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-phone">Phone *</label>
            <input
              id="reg-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9876543210 or +91 98765 43210"
              disabled={submitting}
              required
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-dob">Date of Birth</label>
            <input
              id="reg-dob"
              type="date"
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-sex">Sex</label>
            <select
              id="reg-sex"
              value={sex}
              onChange={(e) => setSex(e.target.value)}
              disabled={submitting}
            >
              <option value="">Not specified</option>
              <option value="F">Female (F)</option>
              <option value="M">Male (M)</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-address">Address</label>
            <textarea
              id="reg-address"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              disabled={submitting}
            />
          </div>

          <div className={styles.modalActions}>
            <button type="button" className={styles.secondaryBtn} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={styles.primaryBtn} disabled={submitting}>
              {submitting ? 'Registering…' : 'Register Patient'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
