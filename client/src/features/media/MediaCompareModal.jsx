import { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatDateTime } from '../../utils/format.js';
import { PHASE_LABELS } from './mediaConstants.js';
import styles from './MediaVault.module.css';

export function MediaCompareModal({ items, onClose }) {
  const [urls, setUrls] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const left = items[0];
  const right = items[1];

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      apiFetch(`/media/${left.id}/access-url`, { method: 'POST' }),
      apiFetch(`/media/${right.id}/access-url`, { method: 'POST' }),
    ])
      .then(([resA, resB]) => {
        if (active) setUrls([resA.url, resB.url]);
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Failed to load comparison images.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [left.id, right.id]);

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-label="Side-by-Side Comparison"
    >
      <div className={`${styles.modal} ${styles.modalWide}`}>
        <div className={styles.modalHeader}>
          <h3 className={styles.modalTitle}>Side-by-Side Clinical Comparison</h3>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Close
          </button>
        </div>

        {loading && <div role="status">Loading signed images…</div>}
        {error && (
          <div role="alert" className={styles.errorBox}>
            {error}
          </div>
        )}

        {!loading && !error && urls.length === 2 && (
          <div className={styles.compareGrid}>
            {[left, right].map((item, idx) => (
              <div key={item.id} className={styles.comparePane}>
                <div className={styles.compareHeader}>
                  <strong>
                    {PHASE_LABELS[item.phase] || item.phase} ({item.kind})
                  </strong>
                  <span className={styles.label}>{formatDateTime(item.createdAt)}</span>
                </div>
                <div className={styles.label}>
                  Teeth: {item.teeth?.length ? item.teeth.join(', ') : 'None'}
                </div>
                <div className={styles.mediaStage}>
                  <img
                    className={styles.mediaElement}
                    src={urls[idx]}
                    alt={`${item.kind} ${PHASE_LABELS[item.phase] || item.phase}`}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
