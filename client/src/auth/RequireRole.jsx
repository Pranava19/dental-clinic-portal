import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider.jsx';

export function RequireRole({ allowed, children }) {
  const { user, status } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div role="status" style={{ padding: '2rem', color: 'var(--text-secondary)' }}>
        Loading session…
      </div>
    );
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (allowed && !allowed.includes(user.role)) {
    return (
      <section
        role="alert"
        style={{
          maxWidth: '32rem',
          margin: '2rem auto',
          padding: '1.5rem',
          background: 'var(--bg-surface)',
          border: '1px solid var(--severity-high-border)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <h1 style={{ fontSize: '1.25rem', color: 'var(--severity-high-text)', marginBottom: '0.5rem' }}>
          Access Denied (403)
        </h1>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>
          Your role ({user.role}) does not have permission to view this page.
        </p>
      </section>
    );
  }

  return children;
}
