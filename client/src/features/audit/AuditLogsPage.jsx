import { useAuth } from '../../auth/AuthProvider.jsx';

export function AuditLogsPage() {
  const { user, clinic } = useAuth();
  return (
    <section
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-md)',
        padding: 'var(--space-6)',
        boxShadow: 'var(--shadow-sm)',
      }}
    >
      <h1>Audit Logs</h1>
      <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>
        Doctor-only audit trail for <strong>{clinic?.name}</strong> ({user?.role}). Audit viewer
        arrives in Phase 3.
      </p>
    </section>
  );
}
