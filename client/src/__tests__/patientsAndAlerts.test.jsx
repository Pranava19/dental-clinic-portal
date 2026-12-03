import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider.jsx';
import { AppRoutes } from '../routes.jsx';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Patients & Medical Alerts UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('search mode switching sends correct query param and registering patient posts to /patients', async () => {
    const fetchCalls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, opts) => {
        fetchCalls.push({ url, method: opts?.method || 'GET', body: opts?.body });
        if (url === '/api/v1/auth/me') {
          return jsonResponse(200, {
            user: { id: 'u1', email: 'asst@demo.test', fullName: 'Asst', role: 'ASSISTANT' },
            clinic: { id: 'c1', name: 'Demo Clinic' },
          });
        }
        if (url.startsWith('/api/v1/patients?')) {
          return jsonResponse(200, {
            results: [
              {
                id: 'p1',
                regNo: 'DN-2026-0001',
                fullName: 'Aarav Sharma',
                phone: '+919876543210',
                dob: '1992-05-14',
                sex: 'M',
              },
            ],
          });
        }
        if (url === '/api/v1/patients' && opts?.method === 'POST') {
          return jsonResponse(201, {
            patient: {
              id: 'p2',
              regNo: 'DN-2026-0002',
              fullName: 'Meera Iyer',
              phone: '+919876543211',
              dob: null,
              sex: null,
              address: null,
            },
          });
        }
        if (url === '/api/v1/patients/p2') {
          return jsonResponse(200, {
            patient: {
              id: 'p2',
              regNo: 'DN-2026-0002',
              fullName: 'Meera Iyer',
              phone: '+919876543211',
              dob: null,
              sex: null,
              address: null,
            },
            alerts: [],
          });
        }
        if (url === '/api/v1/patients/p2/plans') {
          return jsonResponse(200, { plans: [] });
        }
        return jsonResponse(404, {});
      })
    );

    render(
      <MemoryRouter initialEntries={['/patients']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    );

    const user = userEvent.setup();
    await screen.findByRole('heading', { name: /patients/i });

    await user.click(screen.getByRole('tab', { name: /reg no/i }));
    await user.type(screen.getByPlaceholderText(/dn-2026-0001/i), 'DN-2026-0001');
    await user.click(screen.getByRole('button', { name: /^search$/i }));

    await waitFor(() => {
      expect(screen.getByText('Aarav Sharma')).toBeInTheDocument();
    });
    expect(fetchCalls.some((c) => c.url === '/api/v1/patients?regNo=DN-2026-0001')).toBe(true);

    // Register patient
    await user.click(screen.getByRole('button', { name: /\+ new patient/i }));
    await user.type(screen.getByLabelText(/full name/i), 'Meera Iyer');
    await user.type(screen.getByLabelText(/^phone/i), '9876543211');
    await user.click(screen.getByRole('button', { name: /register patient/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/DN-2026-0002/).length).toBeGreaterThanOrEqual(1);
    });
  });

  test('DOCTOR sees + Add Alert and can submit; ASSISTANT does not see + Add Alert or Resolve', async () => {
    const profilePayload = {
      patient: {
        id: 'p1',
        regNo: 'DN-2026-0001',
        fullName: 'Aarav Sharma',
        phone: '+919876543210',
        dob: '1992-05-14',
        sex: 'M',
        address: 'Pune',
      },
      alerts: [
        { id: 'a1', type: 'DRUG_ALLERGY', detail: 'Penicillin', severity: 'HIGH', createdAt: '2026-01-01T00:00:00Z' },
      ],
    };

    // Assistant view
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/v1/auth/me') {
          return jsonResponse(200, {
            user: { id: 'u2', email: 'asst@demo.test', fullName: 'Asst', role: 'ASSISTANT' },
            clinic: { id: 'c1', name: 'Demo Clinic' },
          });
        }
        if (url === '/api/v1/patients/p1') return jsonResponse(200, profilePayload);
        if (url === '/api/v1/patients/p1/plans') return jsonResponse(200, { plans: [] });
        return jsonResponse(404, {});
      })
    );

    const { unmount } = render(
      <MemoryRouter initialEntries={['/patients/p1']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText(/Penicillin/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+ add alert/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /resolve/i })).not.toBeInTheDocument();
    unmount();

    // Doctor view
    let alertAdded = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, opts) => {
        if (url === '/api/v1/auth/me') {
          return jsonResponse(200, {
            user: { id: 'u1', email: 'doc@demo.test', fullName: 'Dr. Demo', role: 'DOCTOR' },
            clinic: { id: 'c1', name: 'Demo Clinic' },
          });
        }
        if (url === '/api/v1/patients/p1') return jsonResponse(200, profilePayload);
        if (url === '/api/v1/patients/p1/plans') return jsonResponse(200, { plans: [] });
        if (url === '/api/v1/patients/p1/alerts' && opts?.method === 'POST') {
          alertAdded = true;
          return jsonResponse(201, {
            alert: { id: 'a2', patientId: 'p1', type: 'DIABETES', detail: null, severity: 'MEDIUM', isActive: true },
          });
        }
        return jsonResponse(404, {});
      })
    );

    render(
      <MemoryRouter initialEntries={['/patients/p1']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    );

    const user = userEvent.setup();
    const addBtn = await screen.findByRole('button', { name: /\+ add alert/i });
    await user.click(addBtn);
    await user.type(screen.getByLabelText(/detail/i), 'Sulfa');
    await user.click(screen.getByRole('button', { name: /save alert/i }));

    await waitFor(() => {
      expect(alertAdded).toBe(true);
    });
  });
});
