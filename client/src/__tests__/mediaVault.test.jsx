import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MAX_IMAGE_BYTES } from '../features/media/mediaConstants.js';
import { MediaVaultTab } from '../features/media/MediaVaultTab.jsx';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function installMockXhr() {
  const sent = [];
  class MockXMLHttpRequest {
    constructor() {
      this.upload = {};
      this.headers = {};
      this.status = 200;
      this.withCredentials = false;
    }
    open(method, url) {
      this.method = method;
      this.url = url;
    }
    setRequestHeader(k, v) {
      this.headers[k] = v;
    }
    send(body) {
      sent.push({ url: this.url, method: this.method, headers: this.headers, body });
      if (this.upload.onprogress) {
        this.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 });
        this.upload.onprogress({ lengthComputable: true, loaded: 100, total: 100 });
      }
      if (this.onload) {
        this.onload();
      }
    }
    abort() {
      if (this.onabort) this.onabort();
    }
  }
  vi.stubGlobal('XMLHttpRequest', MockXMLHttpRequest);
  return sent;
}

describe('MediaVaultTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('uploads PNG via 3-step presigned XHR handshake and refreshes list', async () => {
    const mediaItems = [];
    const xhrSent = installMockXhr();

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, opts) => {
        if (url === '/api/v1/patients/pat-1/media' && (!opts?.method || opts.method === 'GET')) {
          return jsonResponse(200, { media: [...mediaItems] });
        }
        if (url === '/api/v1/patients/pat-1/visits') {
          return jsonResponse(200, { visits: [] });
        }
        if (url === '/api/v1/patients/pat-1/media/uploads' && opts?.method === 'POST') {
          return jsonResponse(201, {
            mediaId: 'med-new',
            uploadUrl: 'https://minio.local/presigned-put',
            method: 'PUT',
            expiresIn: 600,
          });
        }
        if (url === '/api/v1/media/med-new/confirm' && opts?.method === 'POST') {
          const item = {
            id: 'med-new',
            patientId: 'pat-1',
            visitId: null,
            kind: 'PHOTO',
            phase: 'PRE_OP',
            mimeType: 'image/png',
            sizeBytes: 128,
            sharedWithPatient: false,
            teeth: [11],
            createdAt: '2026-02-01T10:00:00Z',
          };
          mediaItems.push(item);
          return jsonResponse(200, { media: item });
        }
        return jsonResponse(404, {});
      })
    );

    const user = userEvent.setup();
    render(<MediaVaultTab patientId="pat-1" isDoctor={true} />);
    await screen.findByText(/no clinical media/i);

    await user.click(screen.getByRole('button', { name: /upload media/i }));
    const file = new File([new Uint8Array(128)], 'tooth.png', { type: 'image/png' });
    await user.upload(screen.getByLabelText(/media file/i), file);
    await user.selectOptions(screen.getByLabelText(/clinical phase/i), 'PRE_OP');
    await user.type(screen.getByLabelText(/linked fdi teeth/i), '11');
    await user.click(screen.getByRole('dialog').querySelector('button[type="submit"]'));

    await waitFor(() => {
      expect(xhrSent).toHaveLength(1);
    });
    expect(xhrSent[0].url).toBe('https://minio.local/presigned-put');
    expect(xhrSent[0].headers['Content-Type']).toBe('image/png');

    await screen.findByText('Teeth: 11');
  });

  test('rejects oversized image (> 15 MB) client-side before any network request', async () => {
    const fetchSpy = vi.fn(async (url) => {
      if (url === '/api/v1/patients/pat-1/media') return jsonResponse(200, { media: [] });
      if (url === '/api/v1/patients/pat-1/visits') return jsonResponse(200, { visits: [] });
      return jsonResponse(404, {});
    });
    vi.stubGlobal('fetch', fetchSpy);

    const user = userEvent.setup();
    render(<MediaVaultTab patientId="pat-1" isDoctor={false} />);
    await screen.findByText(/no clinical media/i);

    await user.click(screen.getByRole('button', { name: /upload media/i }));
    const callsBefore = fetchSpy.mock.calls.length;

    const hugeFile = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(hugeFile, 'size', { value: MAX_IMAGE_BYTES + 1 });

    await user.upload(screen.getByLabelText(/media file/i), hugeFile);
    await screen.findByText(/exceeds maximum allowed size of 15 MB/i);
    await user.click(screen.getByRole('dialog').querySelector('button[type="submit"]'));

    expect(fetchSpy.mock.calls.length).toBe(callsBefore);
  });

  test('supports signed playback, side-by-side comparison, and DOCTOR vs ASSISTANT RBAC', async () => {
    const items = [
      {
        id: 'img-1',
        kind: 'PHOTO',
        phase: 'PRE_OP',
        mimeType: 'image/png',
        sizeBytes: 2048,
        sharedWithPatient: false,
        teeth: [11],
        createdAt: '2026-02-01T10:00:00Z',
      },
      {
        id: 'img-2',
        kind: 'XRAY',
        phase: 'POST_OP',
        mimeType: 'image/jpeg',
        sizeBytes: 4096,
        sharedWithPatient: true,
        teeth: [11],
        createdAt: '2026-02-02T10:00:00Z',
      },
      {
        id: 'vid-1',
        kind: 'VIDEO',
        phase: 'OTHER',
        mimeType: 'video/mp4',
        sizeBytes: 102400,
        sharedWithPatient: false,
        teeth: [36],
        createdAt: '2026-02-03T10:00:00Z',
      },
    ];

    const accessUrlCalls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, opts) => {
        if (url === '/api/v1/patients/pat-1/media') return jsonResponse(200, { media: items });
        if (url === '/api/v1/patients/pat-1/visits') return jsonResponse(200, { visits: [] });
        const m = url.match(/^\/api\/v1\/media\/([^/]+)\/access-url$/);
        if (m && opts?.method === 'POST') {
          accessUrlCalls.push(m[1]);
          return jsonResponse(200, { url: `https://minio.local/signed/${m[1]}` });
        }
        return jsonResponse(404, {});
      })
    );

    const user = userEvent.setup();
    const { rerender } = render(<MediaVaultTab patientId="pat-1" isDoctor={false} />);
    await screen.findByText('VIDEO');

    // ASSISTANT does not see Edit or Delete buttons
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^delete$/i })).not.toBeInTheDocument();

    // View video -> calls access-url and renders <video>
    const viewButtons = screen.getAllByRole('button', { name: /view \/ play/i });
    await user.click(viewButtons[2]);
    await waitFor(() => {
      expect(accessUrlCalls).toContain('vid-1');
    });
    const videoEl = document.querySelector('video');
    expect(videoEl).toBeInTheDocument();
    expect(videoEl).toHaveAttribute('src', 'https://minio.local/signed/vid-1');
    await user.click(screen.getByRole('button', { name: /^close$/i }));

    // Select 2 images -> Compare Side-by-Side fetches 2 access URLs
    const compareBtn = screen.getByRole('button', { name: /compare side-by-side/i });
    expect(compareBtn).toBeDisabled();
    await user.click(screen.getByLabelText(/Select PHOTO img-1/i));
    await user.click(screen.getByLabelText(/Select XRAY img-2/i));
    expect(compareBtn).toBeEnabled();
    await user.click(compareBtn);

    await screen.findByRole('dialog', { name: /side-by-side comparison/i });
    await waitFor(() => {
      expect(accessUrlCalls).toContain('img-1');
      expect(accessUrlCalls).toContain('img-2');
    });
    expect(screen.getAllByRole('img')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: /^close$/i }));

    // Rerender as DOCTOR -> Edit and Delete controls appear
    rerender(<MediaVaultTab patientId="pat-1" isDoctor={true} />);
    expect(screen.getAllByRole('button', { name: /^edit$/i })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /^delete$/i })).toHaveLength(3);
  });
});
