const E164_RE = /^\+[1-9][0-9]{6,14}$/;
const CC_RE = /^[1-9][0-9]{0,3}$/;

export function normalizePhone(input, defaultCc = '91') {
  if (typeof input !== 'string' || typeof defaultCc !== 'string' || !CC_RE.test(defaultCc)) {
    return null;
  }

  let s = input.trim().replace(/[\s\-().]/g, '');
  if (!s || !/^\+?[0-9]+$/.test(s)) {
    return null;
  }

  if (s.startsWith('00')) {
    s = `+${s.slice(2)}`;
  }

  if (s.startsWith('+')) {
    return E164_RE.test(s) ? s : null;
  }

  if (defaultCc === '91') {
    if (s.length === 10) {
      return /^[6-9][0-9]{9}$/.test(s) ? `+91${s}` : null;
    }
    if (s.length === 11 && s.startsWith('0')) {
      const national = s.slice(1);
      return /^[6-9][0-9]{9}$/.test(national) ? `+91${national}` : null;
    }
    if (s.length === 12 && s.startsWith('91')) {
      const out = `+${s}`;
      return E164_RE.test(out) ? out : null;
    }
    return null;
  }

  if (s.length >= 6 && s.length <= 12) {
    const out = `+${defaultCc}${s}`;
    return E164_RE.test(out) ? out : null;
  }

  return null;
}
