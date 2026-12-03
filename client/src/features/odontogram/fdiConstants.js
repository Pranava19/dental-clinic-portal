export const UPPER_RIGHT = [18, 17, 16, 15, 14, 13, 12, 11];
export const UPPER_LEFT = [21, 22, 23, 24, 25, 26, 27, 28];
export const LOWER_RIGHT = [48, 47, 46, 45, 44, 43, 42, 41];
export const LOWER_LEFT = [31, 32, 33, 34, 35, 36, 37, 38];

export const ALL_FDI_ORDERED = [
  ...UPPER_RIGHT,
  ...UPPER_LEFT,
  ...LOWER_RIGHT,
  ...LOWER_LEFT,
];

export const TOOTH_STATUS_ORDER = [
  'HEALTHY',
  'CARIES',
  'FILLED',
  'RCT_ONGOING',
  'CROWN_BRIDGE',
  'EXTRACTED',
  'IMPLANT',
];

export const TOOTH_STATUS_META = {
  HEALTHY: {
    label: 'Healthy',
    fill: '#f8fafc',
    stroke: '#64748b',
    badgeBg: '#f1f5f9',
    badgeText: '#334155',
  },
  CARIES: {
    label: 'Caries',
    fill: '#fee2e2',
    stroke: '#dc2626',
    badgeBg: '#fef2f2',
    badgeText: '#991b1b',
  },
  FILLED: {
    label: 'Filled',
    fill: '#dbeafe',
    stroke: '#2563eb',
    badgeBg: '#eff6ff',
    badgeText: '#1e40af',
  },
  RCT_ONGOING: {
    label: 'RCT Ongoing',
    fill: '#fef3c7',
    stroke: '#d97706',
    badgeBg: '#fffbeb',
    badgeText: '#92400e',
  },
  CROWN_BRIDGE: {
    label: 'Crown / Bridge',
    fill: '#ede9fe',
    stroke: '#7c3aed',
    badgeBg: '#f5f3ff',
    badgeText: '#5b21b6',
  },
  EXTRACTED: {
    label: 'Extracted',
    fill: '#e2e8f0',
    stroke: '#475569',
    badgeBg: '#e2e8f0',
    badgeText: '#334155',
  },
  IMPLANT: {
    label: 'Implant',
    fill: '#ccfbf1',
    stroke: '#0f766e',
    badgeBg: '#e6f4f1',
    badgeText: '#0f766e',
  },
};

export function getToothStatusMeta(status) {
  return TOOTH_STATUS_META[status] || TOOTH_STATUS_META.HEALTHY;
}

export function getToothMorphology(fdi) {
  const unit = fdi % 10;
  if (unit >= 6) return 'molar';
  if (unit >= 4) return 'premolar';
  if (unit === 3) return 'canine';
  return 'incisor';
}

export function isUpperTooth(fdi) {
  const quad = Math.floor(fdi / 10);
  return quad === 1 || quad === 2;
}
