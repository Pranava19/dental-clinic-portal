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
          <div className={styles.brandMark}>
            <span className={styles.toothIcon} aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M7 3C4.8 3 3.5 4.8 3.5 7.2c0 2.5 1 4.2 1.8 6.4.7 2 1.1 5.4 2.3 7.1.5.7 1.5.6 1.9-.2l1.6-3.7c.4-.9 1.4-.9 1.8 0l1.6 3.7c.4.8 1.4.9 1.9.2 1.2-1.7 1.6-5.1 2.3-7.1.8-2.2 1.8-3.9 1.8-6.4C20.5 4.8 19.2 3 17 3c-1.8 0-3 .8-4.2 1.2-.5.2-1.1.2-1.6 0C10 3.8 8.8 3 7 3z" />
              </svg>
            </span>
            <span className={styles.clinicName}>{clinic?.name || 'Dental Clinic Portal'}</span>
          </div>

          <nav aria-label="Primary navigation" className={styles.nav}>
            <NavLink to="/patients" className={navClass}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              Patients
            </NavLink>
            <NavLink to="/follow-ups" className={navClass}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect width="18" height="18" x="3" y="4" rx="2" />
                <line x1="16" x2="16" y1="2" y2="6" />
                <line x1="8" x2="8" y1="2" y2="6" />
                <line x1="3" x2="21" y1="10" y2="10" />
              </svg>
              Follow-Ups
            </NavLink>
            {user?.role === 'DOCTOR' && (
              <NavLink to="/audit-logs" className={navClass}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
                Audit Logs
              </NavLink>
            )}
          </nav>
        </div>

        <div className={styles.userGroup}>
          <div className={styles.userPill}>
            <span className={styles.userName}>{user?.fullName}</span>
            <span className={styles.roleBadge}>{user?.role}</span>
          </div>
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
