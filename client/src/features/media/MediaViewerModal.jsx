import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatDateTime } from '../../utils/format.js';
import { PHASE_LABELS } from './mediaConstants.js';
import styles from './MediaVault.module.css';

export function MediaViewerModal({ media, onClose }) {
  const [accessUrl, setAccessUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const videoRef = useRef(null);
  const lastTimeRef = useRef(0);
  const pendingRestoreTimeRef = useRef(null);
  const retriedRef = useRef(false);

  const fetchAccessUrl = useCallback(async () => {
    const res = await apiFetch(`/media/${media.id}/access-url`, { method: 'POST' });
    setAccessUrl(res.url);
    return res.url;
  }, [media.id]);

  useEffect(() => {
    let active = true;
    retriedRef.current = false;
    lastTimeRef.current = 0;
    pendingRestoreTimeRef.current = null;
    setLoading(true);
    setError('');

    fetchAccessUrl()
      .catch((err) => {
        if (active) setError(err?.message || 'Failed to load media URL.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fetchAccessUrl]);

  const handleVideoError = async () => {
    if (retriedRef.current) {
      setError('Video playback failed. Please close and try again.');
      return;
    }
    retriedRef.current = true;
    pendingRestoreTimeRef.current = lastTimeRef.current;
    try {
      await fetchAccessUrl();
    } catch (err) {
      setError(err?.message || 'Failed to refresh expired media URL.');
    }
  };

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;
    if (pendingRestoreTimeRef.current !== null && pendingRestoreTimeRef.current > 0) {
      video.currentTime = pendingRestoreTimeRef.current;
      pendingRestoreTimeRef.current = null;
      video.play?.().catch(() => {});
    }
  };

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Media Viewer">
      <div className={`${styles.modal} ${styles.modalWide}`}>
        <div className={styles.modalHeader}>
          <div>
            <h3 className={styles.modalTitle}>
              {media.kind} · {PHASE_LABELS[media.phase] || media.phase}
            </h3>
            <span className={styles.label}>{formatDateTime(media.createdAt)}</span>
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Close
          </button>
        </div>

        {loading && <div role="status">Loading signed media…</div>}
        {error && (
          <div role="alert" className={styles.errorBox}>
            {error}
          </div>
        )}

        {!loading && !error && accessUrl && (
          <div className={styles.mediaStage}>
            {media.kind === 'VIDEO' ? (
              <video
                ref={videoRef}
                className={styles.mediaElement}
                controls
                preload="metadata"
                src={accessUrl}
                onTimeUpdate={(e) => {
                  lastTimeRef.current = e.currentTarget.currentTime || 0;
                }}
                onLoadedMetadata={handleLoadedMetadata}
                onError={handleVideoError}
              />
            ) : (
              <img
                className={styles.mediaElement}
                src={accessUrl}
                alt={`${media.kind} (${PHASE_LABELS[media.phase] || media.phase})`}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}
