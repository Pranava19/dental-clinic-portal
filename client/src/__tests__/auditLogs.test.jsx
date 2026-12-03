import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('../auth/AuthProvider.jsx', () => ({
  useAuth: () => ({
    user: { id: 'doc-1', role: 'DOCTOR', fullName: 'Dr. Demo' },
    clinic: { id: 'clinic-1', name: 'Demo Dental Clinic' },
  }),
}));

import { AuditLogsPage } from '../features/audit/AuditLogsPage.jsx';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('AuditLogsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('loads audit logs, filters by action, and paginates via beforeId', async () => {
    const fetchedUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        fetchedUrls.push(url);
        if (url === '/api/v1/audit-logs') {
          return jsonResponse(200, {
            logs: [
              {
                id: '100',
                actorName: 'Dr. Demo',
                actorRole: 'DOCTOR',
                patientId: 'pat-1',
                patientRegNo: 'DN-2026-0001',
                action: 'PATIENT_VIEW',
                metadata: { source: 'profile' },
                ip: '127.0.0.1',
                createdAt: '2026-02-01T10:00:00Z',
              },
            ],
            nextBeforeId: '100',
          });
        }
        if (url === '/api/v1/audit-logs?beforeId=100') {
          return jsonResponse(200, {
            logs: [
              {
                id: '99',
                actorName: 'Asst Demo',
                actorRole: 'ASSISTANT',
                patientId: null,
                patientRegNo: null,
                action: 'AUTH_LOGIN',
                metadata: {},
                ip: '127.0.0.2',
                createdAt: '2026-02-01T09:00:00Z',
              },
            ],
            nextBeforeId: null,
          });
        }
        if (url === '/api/v1/audit-logs?action=AUTH_LOGIN') {
          return jsonResponse(200, {
            logs: [
              {
                id: '99',
                actorName: 'Asst Demo',
                actorRole: 'ASSISTANT',
                patientId: null,
                patientRegNo: null,
                action: 'AUTH_LOGIN',
                metadata: {},
                ip: '127.0.0.2',
                createdAt: '2026-02-01T09:00:00Z',
              },
            ],
            nextBeforeId: null,
          });
        }
        return jsonResponse(404, {});
      })
    );

    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AuditLogsPage />
      </MemoryRouter>
    );

    await screen.findByText('Dr. Demo');
    expect(screen.getByRole('link', { name: 'DN-2026-0001' })).toHaveAttribute(
      'href',
      '/patients/pat-1'
    );

    // Load older logs via nextBeforeId
    await user.click(screen.getByRole('button', { name: /load older logs/i }));
    await screen.findByText('Asst Demo');
    expect(fetchedUrls).toContain('/api/v1/audit-logs?beforeId=100');

    // Filter by action
    await user.selectOptions(screen.getByLabelText(/^action$/i), 'AUTH_LOGIN');
    await user.click(screen.getByRole('button', { name: /^apply$/i }));

    await waitFor(() => {
      expect(fetchedUrls).toContain('/api/v1/audit-logs?action=AUTH_LOGIN');
    });
    expect(screen.queryByText('Dr. Demo')).not.toBeInTheDocument();
  });
});
