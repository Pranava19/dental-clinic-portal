const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function verifyMagicBytes(input, expectedMimeType) {
  if (!input) return false;
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);

  switch (expectedMimeType) {
    case 'image/jpeg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

    case 'image/png':
      return buf.length >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC);

    case 'image/webp':
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP'
      );

    case 'video/mp4': {
      if (buf.length < 12) return false;
      if (buf.subarray(4, 8).toString('ascii') !== 'ftyp') return false;
      const majorBrand = buf.subarray(8, 12).toString('ascii');
      if (majorBrand === 'qt  ') return false;
      return /^[a-zA-Z0-9 ]{4}$/.test(majorBrand);
    }

    case 'video/webm':
      return (
        buf.length >= 4 &&
        buf[0] === 0x1a &&
        buf[1] === 0x45 &&
        buf[2] === 0xdf &&
        buf[3] === 0xa3
      );

    default:
      return false;
  }
}
