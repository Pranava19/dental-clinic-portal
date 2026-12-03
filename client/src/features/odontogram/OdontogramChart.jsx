import {
  getToothMorphology,
  getToothStatusMeta,
  isUpperTooth,
  LOWER_LEFT,
  LOWER_RIGHT,
  TOOTH_STATUS_META,
  TOOTH_STATUS_ORDER,
  UPPER_LEFT,
  UPPER_RIGHT,
} from './fdiConstants.js';
import styles from './OdontogramChart.module.css';

function ToothSvg({ fdi, status }) {
  const meta = getToothStatusMeta(status);
  const morph = getToothMorphology(fdi);
  const upper = isUpperTooth(fdi);

  // Flip vertically for lower arch so roots point down
  const transform = upper ? undefined : 'translate(0, 44) scale(1, -1)';

  let crownPath = 'M7,20 C7,15 21,15 21,20 L20,35 C18,38 10,38 8,35 Z';
  let rootPath = 'M10,18 L12,4 C13,2 15,2 16,4 L18,18 Z';

  if (morph === 'molar') {
    crownPath = 'M4,20 C4,15 24,15 24,20 L23,35 C20,38 8,38 5,35 Z';
    rootPath = 'M7,19 L8,4 C9,2 11,3 11,5 L14,16 L17,5 C17,3 19,2 20,4 L21,19 Z';
  } else if (morph === 'premolar') {
    crownPath = 'M6,20 C6,15 22,15 22,20 L21,35 C18,38 10,38 7,35 Z';
    rootPath = 'M9,19 L10,5 C11,3 13,4 14,13 C15,4 17,3 18,5 L19,19 Z';
  } else if (morph === 'canine') {
    crownPath = 'M7,20 C7,15 21,15 21,20 L19,35 C16,39 12,39 9,35 Z';
    rootPath = 'M10,19 L13,2 C14,1 14,1 15,2 L18,19 Z';
  }

  return (
    <svg viewBox="0 0 28 44" className={styles.toothSvg} aria-hidden="true">
      <g transform={transform}>
        {status === 'IMPLANT' ? (
          <>
            <path d="M11,5 L17,5 L16,19 L12,19 Z" fill={meta.fill} stroke={meta.stroke} strokeWidth="1.5" />
            <line x1="11" y1="8" x2="17" y2="8" stroke={meta.stroke} strokeWidth="1.2" />
            <line x1="11" y1="12" x2="17" y2="12" stroke={meta.stroke} strokeWidth="1.2" />
            <line x1="11.5" y1="16" x2="16.5" y2="16" stroke={meta.stroke} strokeWidth="1.2" />
          </>
        ) : (
          <path d={rootPath} fill={meta.fill} stroke={meta.stroke} strokeWidth="1.5" />
        )}
        <path d={crownPath} fill={meta.fill} stroke={meta.stroke} strokeWidth="1.6" />
        {status === 'RCT_ONGOING' && (
          <line x1="14" y1="7" x2="14" y2="28" stroke={meta.stroke} strokeWidth="1.8" strokeDasharray="2 2" />
        )}
      </g>
      {status === 'EXTRACTED' && (
        <g stroke="#475569" strokeWidth="2.2" strokeLinecap="round">
          <line x1="5" y1="8" x2="23" y2="36" />
          <line x1="23" y1="8" x2="5" y2="36" />
        </g>
      )}
    </svg>
  );
}

function ToothButton({ fdi, status, selected, onSelect, upper }) {
  const meta = getToothStatusMeta(status);
  return (
    <button
      type="button"
      className={selected ? `${styles.toothBtn} ${styles.toothBtnSelected}` : styles.toothBtn}
      aria-label={`Tooth ${fdi}: ${meta.label}`}
      aria-pressed={selected}
      data-fdi={fdi}
      onClick={() => onSelect(fdi)}
    >
      {upper && <span className={styles.toothCode}>{fdi}</span>}
      <ToothSvg fdi={fdi} status={status} />
      {!upper && <span className={styles.toothCode}>{fdi}</span>}
    </button>
  );
}

export function OdontogramChart({ teethByFdi, selectedTooth, onSelectTooth }) {
  return (
    <div className={styles.chartCard}>
      <div className={styles.chartHeader}>
        <h3 className={styles.chartTitle}>32-Tooth FDI Odontogram</h3>
        <span className={styles.orientationHint}>
          Chairside view (Patient&apos;s Right on Left)
        </span>
      </div>

      <div className={styles.legend} aria-label="Tooth status legend">
        {TOOTH_STATUS_ORDER.map((statusKey) => {
          const meta = TOOTH_STATUS_META[statusKey];
          return (
            <span key={statusKey} className={styles.legendItem}>
              <span
                className={styles.legendSwatch}
                style={{ backgroundColor: meta.fill, borderColor: meta.stroke }}
              />
              {meta.label}
            </span>
          );
        })}
      </div>

      <div className={styles.archSection} aria-label="Upper arch">
        <div className={styles.quadrantLabels}>
          <span>Upper Right (Q1: 18–11)</span>
          <span>Upper Left (Q2: 21–28)</span>
        </div>
        <div className={styles.archRow}>
          <div className={styles.quadrantGroup}>
            {UPPER_RIGHT.map((fdi) => (
              <ToothButton
                key={fdi}
                fdi={fdi}
                status={teethByFdi.get(fdi)?.status || 'HEALTHY'}
                selected={selectedTooth === fdi}
                onSelect={onSelectTooth}
                upper
              />
            ))}
          </div>
          <div className={styles.midline} aria-hidden="true" />
          <div className={styles.quadrantGroup}>
            {UPPER_LEFT.map((fdi) => (
              <ToothButton
                key={fdi}
                fdi={fdi}
                status={teethByFdi.get(fdi)?.status || 'HEALTHY'}
                selected={selectedTooth === fdi}
                onSelect={onSelectTooth}
                upper
              />
            ))}
          </div>
        </div>
      </div>

      <div className={styles.archDivider} />

      <div className={styles.archSection} aria-label="Lower arch">
        <div className={styles.archRow}>
          <div className={styles.quadrantGroup}>
            {LOWER_RIGHT.map((fdi) => (
              <ToothButton
                key={fdi}
                fdi={fdi}
                status={teethByFdi.get(fdi)?.status || 'HEALTHY'}
                selected={selectedTooth === fdi}
                onSelect={onSelectTooth}
                upper={false}
              />
            ))}
          </div>
          <div className={styles.midline} aria-hidden="true" />
          <div className={styles.quadrantGroup}>
            {LOWER_LEFT.map((fdi) => (
              <ToothButton
                key={fdi}
                fdi={fdi}
                status={teethByFdi.get(fdi)?.status || 'HEALTHY'}
                selected={selectedTooth === fdi}
                onSelect={onSelectTooth}
                upper={false}
              />
            ))}
          </div>
        </div>
        <div className={styles.quadrantLabels} style={{ marginTop: 'var(--space-2)' }}>
          <span>Lower Right (Q4: 48–41)</span>
          <span>Lower Left (Q3: 31–38)</span>
        </div>
      </div>
    </div>
  );
}
