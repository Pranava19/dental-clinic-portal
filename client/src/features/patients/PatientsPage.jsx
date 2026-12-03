import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../api/client.js';
import { formatDateOnly } from '../../utils/format.js';
import styles from './PatientsPage.module.css';
import { RegisterPatientModal } from './RegisterPatientModal.jsx';

const MODES = [
  { key: 'name', label: 'Name', placeholder: 'Search by patient name (min 3 chars)…', hint: 'Typo-tolerant search (minimum 3 characters).' },
  { key: 'regNo', label: 'Reg No', placeholder: 'e.g. DN-2026-0001', hint: 'Exact registration number (format DN-YYYY-NNNN).' },
  { key: 'phone', label: 'Phone', placeholder: 'e.g. 9876543210 or +91 98765 43210', hint: 'Normalized phone lookup (returns all matching family members).' },
];

export function PatientsPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('name');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showRegister, setShowRegister] = useState(false);

  const activeMode = MODES.find((m) => m.key === mode);

  const handleSearch = async (e) => {
    e.preventDefault();
    setError('');

    const trimmed = query.trim();
    if (mode === 'name' && trimmed.length < 3) {
      setError('Enter at least 3 characters to search by name.');
      return;
    }
    if (mode === 'regNo' && !/^DN-\d{4}-\d{4,}$/i.test(trimmed)) {
      setError('Registration number must match DN-YYYY-NNNN.');
      return;
    }
    if (mode === 'phone' && !trimmed) {
      setError('Enter a phone number to search.');
      return;
    }

    setLoading(true);
    try {
      const params = new URLSearchParams({ [mode]: trimmed });
      const data = await apiFetch(`/patients?${params.toString()}`);
      setResults(data.results || []);
    } catch (err) {
      setError(err?.message || 'Search failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div>
      <div className={styles.headerRow}>
        <h1 className={styles.title}>Patients</h1>
        <button type="button" className={styles.primaryBtn} onClick={() => setShowRegister(true)}>
          + New Patient
        </button>
      </div>

      <section className={styles.searchCard} aria-label="Patient lookup">
        <div className={styles.modeTabs} role="tablist" aria-label="Search mode">
          {MODES.map((m) => (
            <button
              key={m.key}
              type="button"
              role="tab"
              aria-selected={mode === m.key}
              className={
                mode === m.key ? `${styles.modeTab} ${styles.modeTabActive}` : styles.modeTab
              }
              onClick={() => {
                setMode(m.key);
                setError('');
              }}
            >
              {m.label}
            </button>
          ))}
        </div>

        <form className={styles.searchForm} onSubmit={handleSearch}>
          <label htmlFor="patient-search-input" className="sr-only">
            {activeMode.label}
          </label>
          <input
            id="patient-search-input"
            className={styles.searchInput}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={activeMode.placeholder}
            disabled={loading}
          />
          <button type="submit" className={styles.primaryBtn} disabled={loading}>
            {loading ? 'Searching…' : 'Search'}
          </button>
        </form>
        <p className={styles.hint}>{activeMode.hint}</p>
      </section>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      {results !== null && results.length === 0 && (
        <div className={styles.emptyState}>No matching patients found.</div>
      )}

      {results !== null && results.length > 0 && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Reg No</th>
                <th>Full Name</th>
                <th>Phone</th>
                <th>DOB</th>
                <th>Sex</th>
              </tr>
            </thead>
            <tbody>
              {results.map((p) => (
                <tr key={p.id}>
                  <td className="tabular">
                    <Link to={`/patients/${p.id}`}>{p.regNo}</Link>
                  </td>
                  <td>
                    <Link to={`/patients/${p.id}`}>{p.fullName}</Link>
                  </td>
                  <td className="tabular">{p.phone}</td>
                  <td className="tabular">{formatDateOnly(p.dob)}</td>
                  <td>{p.sex || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showRegister && (
        <RegisterPatientModal
          onClose={() => setShowRegister(false)}
          onCreated={(patient) => {
            setShowRegister(false);
            navigate(`/patients/${patient.id}`, {
              state: { justRegisteredRegNo: patient.regNo },
            });
          }}
        />
      )}
    </div>
  );
}
