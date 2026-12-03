import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireRole } from './auth/RequireRole.jsx';
import { AppShell } from './components/AppShell.jsx';
import { AuditLogsPage } from './features/audit/AuditLogsPage.jsx';
import { LoginPage } from './features/auth/LoginPage.jsx';
import { FollowUpsPage } from './features/followups/FollowUpsPage.jsx';
import { PatientDetailPage } from './features/patients/PatientDetailPage.jsx';
import { PatientsPage } from './features/patients/PatientsPage.jsx';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireRole allowed={['DOCTOR', 'ASSISTANT']}>
            <AppShell />
          </RequireRole>
        }
      >
        <Route path="/" element={<Navigate to="/patients" replace />} />
        <Route path="/patients" element={<PatientsPage />} />
        <Route path="/patients/:id" element={<PatientDetailPage />} />
        <Route path="/follow-ups" element={<FollowUpsPage />} />
        <Route
          path="/audit-logs"
          element={
            <RequireRole allowed={['DOCTOR']}>
              <AuditLogsPage />
            </RequireRole>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/patients" replace />} />
    </Routes>
  );
}
