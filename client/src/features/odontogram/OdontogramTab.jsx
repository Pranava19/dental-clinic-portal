import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../api/client.js';
import { MediaViewerModal } from '../media/MediaViewerModal.jsx';
import { OdontogramChart } from './OdontogramChart.jsx';
import styles from './OdontogramChart.module.css';
import { ToothDetailPanel } from './ToothDetailPanel.jsx';

export function OdontogramTab({ patientId, isDoctor }) {
  const [teeth, setTeeth] = useState([]);
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedTooth, setSelectedTooth] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [viewerMedia, setViewerMedia] = useState(null);

  const loadTeeth = useCallback(async () => {
    const [teethRes, visitsRes] = await Promise.all([
      apiFetch(`/patients/${patientId}/teeth`),
      apiFetch(`/patients/${patientId}/visits`).catch(() => ({ visits: [] })),
    ]);
    setTeeth(teethRes.teeth || []);
    setVisits(visitsRes.visits || []);
  }, [patientId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loadTeeth()
      .catch((err) => {
        if (active) setError(err?.message || 'Failed to load odontogram.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadTeeth]);

  const loadToothDetail = useCallback(
    async (fdi) => {
      setSelectedTooth(fdi);
      setDetailLoading(true);
      setDetailError('');
      try {
        const data = await apiFetch(`/patients/${patientId}/teeth/${fdi}`);
        setDetail(data);
      } catch (err) {
        setDetailError(err?.message || 'Failed to load tooth details.');
      } finally {
        setDetailLoading(false);
      }
    },
    [patientId]
  );

  const handleEventCreated = useCallback(
    async (fdi) => {
      await Promise.all([loadTeeth(), loadToothDetail(fdi)]);
    },
    [loadTeeth, loadToothDetail]
  );

  const teethByFdi = useMemo(() => new Map(teeth.map((t) => [t.tooth, t])), [teeth]);

  if (loading) {
    return <div role="status">Loading odontogram…</div>;
  }

  if (error) {
    return (
      <div role="alert" className={styles.errorBox}>
        {error}
      </div>
    );
  }

  return (
    <div className={styles.layout}>
      <OdontogramChart
        teethByFdi={teethByFdi}
        selectedTooth={selectedTooth}
        onSelectTooth={loadToothDetail}
      />
      <ToothDetailPanel
        patientId={patientId}
        fdi={selectedTooth}
        detail={detail}
        loading={detailLoading}
        error={detailError}
        visits={visits}
        isDoctor={isDoctor}
        onEventCreated={handleEventCreated}
        onOpenMedia={setViewerMedia}
      />
      {viewerMedia && (
        <MediaViewerModal media={viewerMedia} onClose={() => setViewerMedia(null)} />
      )}
    </div>
  );
}
