import { render, screen, waitFor, within } from '@testing-library/react';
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

function renderApp(initialPath = '/patients') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </MemoryRouter>
  );
}

describe('Auth & RBAC flow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('unauthenticated visit to /patients redirects to /login; successful login shows AppShell', async () => {
    let loggedIn = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/v1/auth/me') {
          if (!loggedIn) {
            return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
          }
          return jsonResponse(200, {
            user: { id: 'u1', email: 'doc@demo.test', fullName: 'Dr. Demo', role: 'DOCTOR' },
            clinic: { id: 'c1', name: 'Demo Dental Clinic' },
          });
        }
        if (url === '/api/v1/auth/refresh') {
          return jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        }
        if (url === '/api/v1/auth/login') {
          loggedIn = true;
          return jsonResponse(200, {
            user: { id: 'u1', email: 'doc@demo.test', fullName: 'Dr. Demo', role: 'DOCTOR' },
          });
        }
        return jsonResponse(404, {});
      })
    );

    renderApp('/patients');

    expect(await screen.findByRole('heading', { name: /dental clinic portal/i })).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/email/i), 'doc@demo.test');
    await user.type(screen.getByLabelText(/password/i), 'secret123');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(within(screen.getByRole('banner')).getByText('Demo Dental Clinic')).toBeInTheDocument();
    });
    expect(screen.getByText('DOCTOR')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /audit logs/i })).toBeInTheDocument();
  });

  test('ASSISTANT does not see Audit Logs nav link and /audit-logs renders 403', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/v1/auth/me') {
          return jsonResponse(200, {
            user: { id: 'u2', email: 'asst@demo.test', fullName: 'Asst Demo', role: 'ASSISTANT' },
            clinic: { id: 'c1', name: 'Demo Dental Clinic' },
          });
        }
        return jsonResponse(404, {});
      })
    );

    renderApp('/audit-logs');

    expect(await screen.findByRole('heading', { name: /access denied \(403\)/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /audit logs/i })).not.toBeInTheDocument();
  });

  test('DOCTOR can access /audit-logs', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url === '/api/v1/auth/me') {
          return jsonResponse(200, {
            user: { id: 'u1', email: 'doc@demo.test', fullName: 'Dr. Demo', role: 'DOCTOR' },
            clinic: { id: 'c1', name: 'Demo Dental Clinic' },
          });
        }
        return jsonResponse(404, {});
      })
    );

    renderApp('/audit-logs');

    expect(await screen.findByRole('heading', { name: /audit logs/i })).toBeInTheDocument();
  });
});
