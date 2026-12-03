import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { formatDateTime } from '../../utils/format.js';
import { ALL_FDI_ORDERED } from '../odontogram/fdiConstants.js';
import { MediaCompareModal } from './MediaCompareModal.jsx';
import { formatBytes, PHASE_LABELS } from './mediaConstants.js';
import { MediaUploadModal, parseTeethInput } from './MediaUploadModal.jsx';
import styles from './MediaVault.module.css';
import { MediaViewerModal } from './MediaViewerModal.jsx';

export function MediaVaultTab({ patientId, isDoctor }) {
  const [items, setItems] = useState([]);
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [kindFilter, setKindFilter] = useState('');
  const [phaseFilter, setPhaseFilter] = useState('');
  const [toothFilter, setToothFilter] = useState('');

  const [showUpload, setShowUpload] = useState(false);
  const [viewerItem, setViewerItem] = useState(null);
  const [selectedIds, setSelectedIds] = useState([]);
  const [showCompare, setShowCompare] = useState(false);

  const [editingItem, setEditingItem] = useState(null);
  const [editPhase, setEditPhase] = useState('OTHER');
  const [editTeeth, setEditTeeth] = useState('');
  const [editShared, setEditShared] = useState(false);
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const loadMedia = useCallback(async () => {
    const params = new URLSearchParams();
    if (kindFilter) params.set('kind', kindFilter);
    if (phaseFilter) params.set('phase', phaseFilter);
    if (toothFilter) params.set('tooth', toothFilter);
    const qs = params.toString();
    const data = await apiFetch(`/patients/${patientId}/media${qs ? `?${qs}` : ''}`);
    setItems(data.media || []);
  }, [kindFilter, patientId, phaseFilter, toothFilter]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    Promise.all([
      loadMedia(),
      apiFetch(`/patients/${patientId}/visits`).catch(() => ({ visits: [] })),
    ])
      .then(([, visitsRes]) => {
        if (active && visitsRes?.visits) {
          setVisits(visitsRes.visits);
        }
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Failed to load media vault.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadMedia, patientId]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return prev;
      return [...prev, id];
    });
  };

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.includes(item.id)),
    [items, selectedIds]
  );

  const startEdit = (item) => {
    setEditingItem(item);
    setEditPhase(item.phase || 'OTHER');
    setEditTeeth((item.teeth || []).join(', '));
    setEditShared(Boolean(item.sharedWithPatient));
    setEditError('');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setEditError('');
    let teeth = [];
    try {
      teeth = parseTeethInput(editTeeth);
    } catch (err) {
      setEditError(err.message);
      return;
    }

    setSavingEdit(true);
    try {
      await apiFetch(`/media/${editingItem.id}`, {
        method: 'PATCH',
        body: {
          phase: editPhase,
          teeth,
          sharedWithPatient: editShared,
        },
      });
      setEditingItem(null);
      await loadMedia();
    } catch (err) {
      setEditError(err?.message || 'Failed to update media.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id) => {
    setDeletingId(id);
    setError('');
    try {
      await apiFetch(`/media/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      await loadMedia();
    } catch (err) {
      setError(err?.message || 'Failed to delete media.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <div className={styles.filterField}>
            <label htmlFor="filter-kind" className={styles.label}>
              Kind
            </label>
            <select
              id="filter-kind"
              className={styles.select}
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
            >
              <option value="">All</option>
              <option value="VIDEO">Video</option>
              <option value="PHOTO">Photo</option>
              <option value="XRAY">X-Ray</option>
            </select>
          </div>

          <div className={styles.filterField}>
            <label htmlFor="filter-phase" className={styles.label}>
              Phase
            </label>
            <select
              id="filter-phase"
              className={styles.select}
              value={phaseFilter}
              onChange={(e) => setPhaseFilter(e.target.value)}
            >
              <option value="">All</option>
              <option value="PRE_OP">Pre-Op</option>
              <option value="POST_OP">Post-Op</option>
              <option value="OTHER">Other</option>
            </select>
          </div>

          <div className={styles.filterField}>
            <label htmlFor="filter-tooth" className={styles.label}>
              Tooth (FDI)
            </label>
            <select
              id="filter-tooth"
              className={styles.select}
              value={toothFilter}
              onChange={(e) => setToothFilter(e.target.value)}
            >
              <option value="">All</option>
              {ALL_FDI_ORDERED.map((fdi) => (
                <option key={fdi} value={String(fdi)}>
                  {fdi}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={selectedItems.length !== 2}
            onClick={() => setShowCompare(true)}
          >
            Compare Side-by-Side ({selectedItems.length}/2)
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => setShowUpload(true)}
          >
            Upload Media
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className={styles.errorBox}>
          {error}
        </div>
      )}

      {loading ? (
        <div role="status">Loading media vault…</div>
      ) : items.length === 0 ? (
        <div className={styles.emptyBox}>
          No clinical media matches the current filters.
        </div>
      ) : (
        <div className={styles.grid}>
          {items.map((item) => {
            const isImage = item.kind === 'PHOTO' || item.kind === 'XRAY';
            const isSelected = selectedIds.includes(item.id);
            const checkboxDisabled = !isImage || (!isSelected && selectedIds.length >= 2);

            return (
              <article
                key={item.id}
                className={isSelected ? `${styles.card} ${styles.cardSelected}` : styles.card}
              >
                <div className={styles.cardTop}>
                  <div className={styles.badgeGroup}>
                    <span className={`${styles.badge} ${styles.badgeTeal}`}>{item.kind}</span>
                    <span className={styles.badge}>
                      {PHASE_LABELS[item.phase] || item.phase}
                    </span>
                    {item.sharedWithPatient && (
                      <span className={styles.badge}>Shared</span>
                    )}
                  </div>
                  {isImage && (
                    <label className={styles.checkboxRow}>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        disabled={checkboxDisabled}
                        onChange={() => toggleSelect(item.id)}
                        aria-label={`Select ${item.kind} ${item.id} for comparison`}
                      />
                      Compare
                    </label>
                  )}
                </div>

                <div className={styles.meta}>
                  <span>Uploaded: {formatDateTime(item.createdAt)}</span>
                  <span>
                    Size: {formatBytes(item.sizeBytes)} · {item.mimeType}
                  </span>
                  <span>
                    Teeth: {item.teeth?.length ? item.teeth.join(', ') : 'None'}
                  </span>
                </div>

                <div className={styles.cardActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => setViewerItem(item)}
                  >
                    View / Play
                  </button>
                  {isDoctor && (
                    <>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => startEdit(item)}
                      >
                        Edit
                      </button>
                      {confirmDeleteId === item.id ? (
                        <>
                          <button
                            type="button"
                            className={styles.dangerBtn}
                            disabled={deletingId === item.id}
                            onClick={() => handleDelete(item.id)}
                          >
                            {deletingId === item.id ? 'Deleting…' : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          onClick={() => setConfirmDeleteId(item.id)}
                        >
                          Delete
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {showUpload && (
        <MediaUploadModal
          patientId={patientId}
          visits={visits}
          onClose={() => setShowUpload(false)}
          onUploaded={loadMedia}
        />
      )}

      {viewerItem && (
        <MediaViewerModal media={viewerItem} onClose={() => setViewerItem(null)} />
      )}

      {showCompare && selectedItems.length === 2 && (
        <MediaCompareModal items={selectedItems} onClose={() => setShowCompare(false)} />
      )}

      {editingItem && (
        <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="Edit Media">
          <div className={styles.modal}>
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle}>Edit Media Metadata</h3>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setEditingItem(null)}
              >
                Close
              </button>
            </div>
            <form className={styles.form} onSubmit={handleSaveEdit}>
              <div className={styles.filterField}>
                <label htmlFor="edit-phase-select" className={styles.label}>
                  Clinical Phase
                </label>
                <select
                  id="edit-phase-select"
                  className={styles.select}
                  value={editPhase}
                  onChange={(e) => setEditPhase(e.target.value)}
                >
                  <option value="PRE_OP">Pre-Op</option>
                  <option value="POST_OP">Post-Op</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className={styles.filterField}>
                <label htmlFor="edit-teeth-input" className={styles.label}>
                  Linked FDI Teeth (comma-separated)
                </label>
                <input
                  id="edit-teeth-input"
                  type="text"
                  className={styles.input}
                  value={editTeeth}
                  onChange={(e) => setEditTeeth(e.target.value)}
                />
              </div>
              <label className={styles.checkboxRow}>
                <input
                  type="checkbox"
                  checked={editShared}
                  onChange={(e) => setEditShared(e.target.checked)}
                />
                Shared with patient
              </label>
              {editError && (
                <div role="alert" className={styles.errorBox}>
                  {editError}
                </div>
              )}
              <button type="submit" className={styles.primaryBtn} disabled={savingEdit}>
                {savingEdit ? 'Saving…' : 'Save Changes'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
