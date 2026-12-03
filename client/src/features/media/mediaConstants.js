export const MAX_VIDEO_BYTES = 209_715_200; // 200 MB
export const MAX_IMAGE_BYTES = 15_728_640; // 15 MB

export const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
export const VIDEO_MIMES = new Set(['video/mp4', 'video/webm']);

export const PHASE_LABELS = {
  PRE_OP: 'Pre-Op',
  POST_OP: 'Post-Op',
  OTHER: 'Other',
};

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
