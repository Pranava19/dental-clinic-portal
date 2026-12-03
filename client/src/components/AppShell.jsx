import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { useIdleTimeout } from '../auth/useIdleTimeout.js';
import styles from './AppShell.module.css';

export function AppShell() {
  const { user, clinic, status, logout, refreshMe } = useAuth();
  const navigate = useNavigate();

  const handleTimeout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const { showWarning, secondsRemaining, staySignedIn } = useIdleTimeout({
    enabled: status === 'authenticated',
    onTimeout: handleTimeout,
    onStaySignedIn: refreshMe,
  });

  const handleSignOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const navClass = ({ isActive }) =>
    isActive ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink;

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.brandGroup}>
          <span className={styles.clinicName}>{clinic?.name || 'Dental Clinic Portal'}</span>
          <nav aria-label="Primary navigation" className={styles.nav}>
            <NavLink to="/patients" className={navClass}>
              Patients
            </NavLink>
            <NavLink to="/follow-ups" className={navClass}>
              Follow-Ups
            </NavLink>
            {user?.role === 'DOCTOR' && (
              <NavLink to="/audit-logs" className={navClass}>
                Audit Logs
              </NavLink>
            )}
          </nav>
        </div>

        <div className={styles.userGroup}>
          <span className={styles.userName}>{user?.fullName}</span>
          <span className={styles.roleBadge}>{user?.role}</span>
          <button type="button" className={styles.signOutBtn} onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </header>

      {showWarning && (
        <div role="status" className={styles.idleBar}>
          <span>
            Session expiring due to inactivity in{' '}
            <strong className="tabular">{secondsRemaining}s</strong>.
          </span>
          <button type="button" className={styles.stayBtn} onClick={staySignedIn}>
            Stay signed in
          </button>
        </div>
      )}

      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
