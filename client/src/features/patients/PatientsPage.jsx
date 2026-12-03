import { useAuth } from '../../auth/AuthProvider.jsx';

export function PatientsPage() {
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
      <h1>Patients</h1>
      <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>
        Signed in to <strong>{clinic?.name}</strong> as <strong>{user?.fullName}</strong> (
        {user?.role}). Patient directory and registration arrive in Step 9.
      </p>
    </section>
  );
}
