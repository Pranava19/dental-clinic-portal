import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ALL_FDI_ORDERED } from '../features/odontogram/fdiConstants.js';
import { OdontogramTab } from '../features/odontogram/OdontogramTab.jsx';

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeTeethPayload(overrides = {}) {
  return ALL_FDI_ORDERED.map((tooth) => ({
    tooth,
    status: overrides[tooth] || 'HEALTHY',
    visitId: null,
    note: null,
    recordedBy: null,
    recordedAt: null,
  }));
}

describe('OdontogramTab', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  test('renders 32 FDI teeth in upper/lower arch layout, loads tooth 36 history, and enforces DOCTOR vs ASSISTANT RBAC', async () => {
    let tooth36Status = 'CARIES';
    const events = [
      {
        id: 1,
        patientId: 'pat-1',
        tooth: 36,
        status: 'CARIES',
        visitId: null,
        note: 'Occlusal decay',
        recordedBy: 'doc-1',
        recordedAt: '2026-02-01T10:00:00Z',
      },
    ];
    const postedEvents = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url, opts) => {
        if (url === '/api/v1/patients/pat-1/teeth' && (!opts?.method || opts.method === 'GET')) {
          return jsonResponse(200, { teeth: makeTeethPayload({ 36: tooth36Status }) });
        }
        if (url === '/api/v1/patients/pat-1/visits') {
          return jsonResponse(200, { visits: [] });
        }
        if (url === '/api/v1/patients/pat-1/teeth/36' && (!opts?.method || opts.method === 'GET')) {
          return jsonResponse(200, {
            tooth: 36,
            currentStatus: tooth36Status,
            events: [...events],
            visits: [],
            media: [],
          });
        }
        if (url === '/api/v1/patients/pat-1/teeth/36/events' && opts?.method === 'POST') {
          const body = JSON.parse(opts.body);
          postedEvents.push(body);
          tooth36Status = body.status;
          events.unshift({
            id: 2,
            patientId: 'pat-1',
            tooth: 36,
            status: body.status,
            visitId: body.visitId ?? null,
            note: body.note ?? null,
            recordedBy: 'doc-1',
            recordedAt: '2026-02-02T11:00:00Z',
          });
          return jsonResponse(201, { event: events[0] });
        }
        return jsonResponse(404, {});
      })
    );

    const { rerender } = render(<OdontogramTab patientId="pat-1" isDoctor={false} />);

    await screen.findByText('32-Tooth FDI Odontogram');

    // Verify all 32 FDI teeth are rendered in upper and lower arches
    const upperArch = screen.getByLabelText('Upper arch');
    const lowerArch = screen.getByLabelText('Lower arch');
    const upperButtons = within(upperArch).getAllByRole('button');
    const lowerButtons = within(lowerArch).getAllByRole('button');
    expect(upperButtons).toHaveLength(16);
    expect(lowerButtons).toHaveLength(16);
    expect(upperButtons.map((b) => Number(b.dataset.fdi))).toEqual([
      18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28,
    ]);
    expect(lowerButtons.map((b) => Number(b.dataset.fdi))).toEqual([
      48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38,
    ]);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Tooth 36: Caries/i }));

    await screen.findByText('Occlusal decay');
    expect(screen.getByRole('heading', { name: 'Tooth 36' })).toBeInTheDocument();

    // ASSISTANT must NOT see the status update form
    expect(screen.queryByLabelText(/update tooth status/i)).not.toBeInTheDocument();

    // Rerender as DOCTOR -> status update form is visible and submits RCT_ONGOING
    rerender(<OdontogramTab patientId="pat-1" isDoctor={true} />);
    const statusSelect = await screen.findByLabelText(/update tooth status/i);
    await user.selectOptions(statusSelect, 'RCT_ONGOING');
    await user.type(screen.getByLabelText(/clinical note/i), 'Access opening done');
    await user.click(screen.getByRole('button', { name: /save tooth status/i }));

    await waitFor(() => {
      expect(postedEvents).toHaveLength(1);
    });
    expect(postedEvents[0]).toEqual({
      status: 'RCT_ONGOING',
      note: 'Access opening done',
    });

    await screen.findByText('Access opening done');
    expect(screen.getByRole('button', { name: /Tooth 36: RCT Ongoing/i })).toBeInTheDocument();
  });
});
