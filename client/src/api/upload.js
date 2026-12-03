/**
 * Direct-to-cloud S3/R2/MinIO presigned PUT upload via XMLHttpRequest.
 * Never sets withCredentials=true (presigned URLs reject cookies) and never
 * sets Content-Length manually (forbidden header in browser XHR).
 */
export function uploadFileToPresignedUrl({
  uploadUrl,
  file,
  contentType,
  onProgress,
  signal,
}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload aborted', 'AbortError'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.withCredentials = false;
    xhr.open('PUT', uploadUrl);

    if (contentType) {
      xhr.setRequestHeader('Content-Type', contentType);
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
    };

    const onAbort = () => {
      xhr.abort();
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    xhr.upload.onprogress = (event) => {
      if (!onProgress) return;
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        if (onProgress) onProgress(100);
        resolve();
      } else {
        reject(new Error(`Cloud upload failed with status ${xhr.status}`));
      }
    };

    xhr.onerror = () => {
      cleanup();
      reject(new Error('Network error during cloud upload'));
    };

    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload aborted', 'AbortError'));
    };

    xhr.send(file);
  });
}
