import { useEffect, useState } from 'react';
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

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function PatientsPage() {
  const navigate = useNavigate();
  const [mode, setMode] = useState('name');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showRegister, setShowRegister] = useState(false);
  const [snapshot, setSnapshot] = useState({ today: 0, overdue: 0, upcoming: 0 });

  const activeMode = MODES.find((m) => m.key === mode);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch('/follow-ups?bucket=today').catch(() => null),
      apiFetch('/follow-ups?bucket=overdue').catch(() => null),
      apiFetch('/follow-ups?bucket=upcoming&days=7').catch(() => null),
    ]).then(([t, o, u]) => {
      if (!active) return;
      setSnapshot({
        today: t?.items?.length ?? 0,
        overdue: o?.items?.length ?? 0,
        upcoming: u?.items?.length ?? 0,
      });
    });
    return () => {
      active = false;
    };
  }, []);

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
        <div>
          <h1 className={styles.title}>Patients</h1>
          <p className={styles.subtitle}>
            Search clinical records, view follow-ups, or register a new patient.
          </p>
        </div>
        <button type="button" className={styles.primaryBtn} onClick={() => setShowRegister(true)}>
          + New Patient
        </button>
      </div>

      <section className={styles.snapshotGrid} aria-label="Clinic snapshot">
        <Link to="/follow-ups" className={styles.snapshotCard}>
          <span className={styles.snapshotLabel}>Today&apos;s Follow-Ups</span>
          <strong className={`${styles.snapshotValue} tabular`}>{snapshot.today}</strong>
          <span className={styles.snapshotMeta}>View queue →</span>
        </Link>
        <Link
          to="/follow-ups"
          className={
            snapshot.overdue > 0
              ? `${styles.snapshotCard} ${styles.snapshotCardAlert}`
              : styles.snapshotCard
          }
        >
          <span className={styles.snapshotLabel}>Overdue Sittings</span>
          <strong className={`${styles.snapshotValue} tabular`}>{snapshot.overdue}</strong>
          <span className={styles.snapshotMeta}>
            {snapshot.overdue > 0 ? 'Needs attention →' : 'All caught up →'}
          </span>
        </Link>
        <Link to="/follow-ups" className={styles.snapshotCard}>
          <span className={styles.snapshotLabel}>Upcoming (7 Days)</span>
          <strong className={`${styles.snapshotValue} tabular`}>{snapshot.upcoming}</strong>
          <span className={styles.snapshotMeta}>View schedule →</span>
        </Link>
      </section>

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
          <div className={styles.searchInputWrap}>
            <svg
              className={styles.searchIcon}
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" x2="16.65" y1="21" y2="16.65" />
            </svg>
            <input
              id="patient-search-input"
              className={styles.searchInput}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={activeMode.placeholder}
              disabled={loading}
            />
          </div>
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
        <div className={styles.resultsGrid}>
          {results.map((p) => (
            <div key={p.id} className={styles.resultCard}>
              <div className={styles.resultMain}>
                <div className={styles.avatar} aria-hidden="true">
                  {getInitials(p.fullName)}
                </div>
                <div className={styles.resultInfo}>
                  <div className={styles.resultTop}>
                    <Link to={`/patients/${p.id}`} className={styles.resultName}>
                      {p.fullName}
                    </Link>
                    <Link to={`/patients/${p.id}`} className={`${styles.regPill} tabular`}>
                      {p.regNo}
                    </Link>
                  </div>
                  <div className={styles.resultMeta}>
                    <span className="tabular">{p.phone}</span>
                    <span>·</span>
                    <span className="tabular">DOB: {formatDateOnly(p.dob)}</span>
                    <span>·</span>
                    <span>{p.sex || '—'}</span>
                  </div>
                </div>
              </div>
              <Link to={`/patients/${p.id}`} className={styles.openBtn}>
                Open Chart →
              </Link>
            </div>
          ))}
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
