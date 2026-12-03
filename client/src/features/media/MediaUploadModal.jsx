import { useRef, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { uploadFileToPresignedUrl } from '../../api/upload.js';
import { formatDateTime } from '../../utils/format.js';
import { ALL_FDI_ORDERED } from '../odontogram/fdiConstants.js';
import {
  formatBytes,
  IMAGE_MIMES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  VIDEO_MIMES,
} from './mediaConstants.js';
import styles from './MediaVault.module.css';

const VALID_FDI_SET = new Set(ALL_FDI_ORDERED);

export function parseTeethInput(raw) {
  if (!raw.trim()) return [];
  const parts = raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const parsed = [];
  for (const p of parts) {
    const num = Number(p);
    if (!Number.isInteger(num) || !VALID_FDI_SET.has(num)) {
      throw new Error(`Invalid FDI tooth number: "${p}"`);
    }
    if (!parsed.includes(num)) parsed.push(num);
  }
  return parsed;
}

export function MediaUploadModal({ patientId, visits, onClose, onUploaded }) {
  const [file, setFile] = useState(null);
  const [kind, setKind] = useState('PHOTO');
  const [phase, setPhase] = useState('OTHER');
  const [visitId, setVisitId] = useState('');
  const [teethInput, setTeethInput] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const abortRef = useRef(null);

  const isVideoFile = file && VIDEO_MIMES.has(file.type);

  const handleFileChange = (e) => {
    setError('');
    const chosen = e.target.files?.[0] || null;
    setFile(chosen);
    if (!chosen) return;

    if (VIDEO_MIMES.has(chosen.type)) {
      setKind('VIDEO');
      if (chosen.size > MAX_VIDEO_BYTES) {
        setError('Video exceeds maximum allowed size of 200 MB.');
      }
    } else if (IMAGE_MIMES.has(chosen.type)) {
      setKind((prev) => (prev === 'XRAY' ? 'XRAY' : 'PHOTO'));
      if (chosen.size > MAX_IMAGE_BYTES) {
        setError('Image exceeds maximum allowed size of 15 MB.');
      }
    } else {
      setError('Unsupported file type. Allowed: MP4, WebM, JPEG, PNG, WebP.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!file) {
      setError('Please select a file to upload.');
      return;
    }
    if (!VIDEO_MIMES.has(file.type) && !IMAGE_MIMES.has(file.type)) {
      setError('Unsupported file type. Allowed: MP4, WebM, JPEG, PNG, WebP.');
      return;
    }
    if (VIDEO_MIMES.has(file.type) && file.size > MAX_VIDEO_BYTES) {
      setError('Video exceeds maximum allowed size of 200 MB.');
      return;
    }
    if (IMAGE_MIMES.has(file.type) && file.size > MAX_IMAGE_BYTES) {
      setError('Image exceeds maximum allowed size of 15 MB.');
      return;
    }

    let teeth = [];
    try {
      teeth = parseTeethInput(teethInput);
    } catch (parseErr) {
      setError(parseErr.message);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setUploading(true);
    setProgress(0);

    try {
      const slot = await apiFetch(`/patients/${patientId}/media/uploads`, {
        method: 'POST',
        body: {
          kind,
          mimeType: file.type,
          sizeBytes: file.size,
          phase,
          ...(visitId ? { visitId } : {}),
          teeth,
        },
        signal: controller.signal,
      });

      await uploadFileToPresignedUrl({
        uploadUrl: slot.uploadUrl,
        file,
        contentType: file.type,
        onProgress: setProgress,
        signal: controller.signal,
      });

      await apiFetch(`/media/${slot.mediaId}/confirm`, {
        method: 'POST',
        signal: controller.signal,
      });

      await onUploaded();
      onClose();
    } catch (err) {
      if (err?.name === 'AbortError') {
        setError('Upload cancelled.');
      } else {
        setError(err?.message || 'Upload failed.');
      }
    } finally {
      setUploading(false);
      abortRef.current = null;
    }
  };

  const handleCancel = () => {
    if (uploading && abortRef.current) {
      abortRef.current.abort();
    } else {
      onClose();
    }
  };

  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Upload Media">
      <div className={styles.modal}>
        <div className={styles.modalHeader}>
          <h3 className={styles.modalTitle}>Upload Clinical Media</h3>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={handleCancel}
            disabled={uploading}
          >
            Close
          </button>
        </div>

        <form className={styles.form} onSubmit={handleSubmit}>
          <div className={styles.filterField}>
            <label htmlFor="media-file-input" className={styles.label}>
              Media File (MP4, WebM up to 200 MB · JPEG, PNG, WebP up to 15 MB)
            </label>
            <input
              id="media-file-input"
              type="file"
              accept="video/mp4,video/webm,image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              disabled={uploading}
            />
            {file && (
              <span className={styles.label}>
                Selected: {file.name} ({formatBytes(file.size)})
              </span>
            )}
          </div>

          <div className={styles.filterField}>
            <label htmlFor="media-kind-select" className={styles.label}>
              Kind
            </label>
            <select
              id="media-kind-select"
              className={styles.select}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              disabled={uploading || isVideoFile}
            >
              {isVideoFile ? (
                <option value="VIDEO">Video</option>
              ) : (
                <>
                  <option value="PHOTO">Photo</option>
                  <option value="XRAY">X-Ray</option>
                </>
              )}
            </select>
          </div>

          <div className={styles.filterField}>
            <label htmlFor="media-phase-select" className={styles.label}>
              Clinical Phase
            </label>
            <select
              id="media-phase-select"
              className={styles.select}
              value={phase}
              onChange={(e) => setPhase(e.target.value)}
              disabled={uploading}
            >
              <option value="PRE_OP">Pre-Op</option>
              <option value="POST_OP">Post-Op</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

          <div className={styles.filterField}>
            <label htmlFor="media-visit-select" className={styles.label}>
              Linked Visit (optional)
            </label>
            <select
              id="media-visit-select"
              className={styles.select}
              value={visitId}
              onChange={(e) => setVisitId(e.target.value)}
              disabled={uploading}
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

          <div className={styles.filterField}>
            <label htmlFor="media-teeth-input" className={styles.label}>
              Linked FDI Teeth (optional, comma-separated, e.g. 11, 36)
            </label>
            <input
              id="media-teeth-input"
              type="text"
              className={styles.input}
              value={teethInput}
              onChange={(e) => setTeethInput(e.target.value)}
              placeholder="e.g. 11, 21"
              disabled={uploading}
            />
          </div>

          {uploading && (
            <div className={styles.progressWrap}>
              <label htmlFor="upload-progress" className={styles.label}>
                Uploading to cloud storage… {progress}%
              </label>
              <progress id="upload-progress" value={progress} max={100} className={styles.progressBar} />
            </div>
          )}

          {error && (
            <div role="alert" className={styles.errorBox}>
              {error}
            </div>
          )}

          <div className={styles.actions}>
            <button type="submit" className={styles.primaryBtn} disabled={uploading}>
              {uploading ? `Uploading (${progress}%)…` : 'Upload Media'}
            </button>
            {uploading && (
              <button type="button" className={styles.secondaryBtn} onClick={handleCancel}>
                Cancel Upload
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
