import { useAuth } from '../../auth/AuthProvider.jsx';

export function FollowUpsPage() {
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
      <h1>Follow-Ups</h1>
      <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>
        Follow-up queue for <strong>{clinic?.name}</strong> ({user?.role}). Queue UI arrives in
        Step 9.
      </p>
    </section>
  );
}
