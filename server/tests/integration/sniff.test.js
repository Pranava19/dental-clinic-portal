import { verifyMagicBytes } from '../../src/storage/sniff.js';

describe('verifyMagicBytes', () => {
  test('accepts valid JPEG, PNG, WebP, MP4 (isom/mp42), WebM', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')]);
    const mp4Isom = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom')]);
    const mp42 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42')]);
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42]);

    expect(verifyMagicBytes(jpeg, 'image/jpeg')).toBe(true);
    expect(verifyMagicBytes(png, 'image/png')).toBe(true);
    expect(verifyMagicBytes(webp, 'image/webp')).toBe(true);
    expect(verifyMagicBytes(mp4Isom, 'video/mp4')).toBe(true);
    expect(verifyMagicBytes(mp42, 'video/mp4')).toBe(true);
    expect(verifyMagicBytes(webm, 'video/webm')).toBe(true);
  });

  test('rejects spoofed MIME, QuickTime qt brand, truncated buffers, and random bytes', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
    const mov = Buffer.concat([Buffer.from([0, 0, 0, 20]), Buffer.from('ftypqt  ')]);
    const random = Buffer.from('not a media file at all');

    expect(verifyMagicBytes(jpeg, 'video/mp4')).toBe(false);
    expect(verifyMagicBytes(jpeg, 'image/png')).toBe(false);
    expect(verifyMagicBytes(mov, 'video/mp4')).toBe(false);
    expect(verifyMagicBytes(Buffer.from([0x89, 0x50]), 'image/png')).toBe(false);
    expect(verifyMagicBytes(random, 'image/jpeg')).toBe(false);
    expect(verifyMagicBytes(Buffer.alloc(0), 'video/webm')).toBe(false);
  });
});
