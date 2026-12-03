const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatPaise(paise) {
  if (typeof paise !== 'number' || !Number.isFinite(paise)) return '—';
  return inrFormatter.format(paise / 100);
}

export function rupeesToPaise(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    input = String(input);
  }
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return null;
  }
  const [wholePart, fracPart = ''] = trimmed.split('.');
  const paise = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise < 0 || paise > 1_000_000_000) {
    return null;
  }
  return paise;
}

export function formatDateOnly(yyyyMmDd) {
  if (!yyyyMmDd || typeof yyyyMmDd !== 'string') return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd.trim());
  if (!match) return yyyyMmDd;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = MONTH_NAMES[monthIdx];
  if (!monthName || day < 1 || day > 31) return yyyyMmDd;
  return `${day} ${monthName} ${year}`;
}

export function formatDateTime(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

export function getClinicToday(tz = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function isValidFdi(n) {
  if (!Number.isInteger(n)) return false;
  const q = Math.trunc(n / 10);
  const t = n % 10;
  return q >= 1 && q <= 4 && t >= 1 && t <= 8;
}

export function parseFdiList(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { teeth: [], error: null };
  const parts = trimmed.split(/[,\s]+/).filter(Boolean);
  const teeth = [];
  const seen = new Set();
  for (const part of parts) {
    if (!/^\d{2}$/.test(part)) {
      return { teeth: null, error: `Invalid tooth "${part}". Use FDI numbers (11-18, 21-28, 31-38, 41-48).` };
    }
    const num = Number(part);
    if (!isValidFdi(num)) {
      return { teeth: null, error: `Invalid FDI tooth ${num}. Valid quadrants: 11-18, 21-28, 31-38, 41-48.` };
    }
    if (seen.has(num)) {
      return { teeth: null, error: `Duplicate tooth ${num}.` };
    }
    seen.add(num);
    teeth.push(num);
  }
  return { teeth, error: null };
}
