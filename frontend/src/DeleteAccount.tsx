import { useEffect, useState } from 'react';
import AuthScreen from './AuthScreen';

type Account = { id: string; email: string };

export default function DeleteAccount() {
  const [user, setUser] = useState<Account | null>(null);
  const [login, setLogin] = useState(false);
  const [busy, setBusy] = useState(true);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/auth/me', { cache: 'no-store', signal: controller.signal })
      .then((r) => r.json())
      .then((data) => setUser(data.user))
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, []);
  if (login)
    return (
      <AuthScreen
        initialMode="login"
        onClose={() => setLogin(false)}
        onAuthenticated={(account) => {
          setUser(account);
          window.dispatchEvent(new Event('inflix-session'));
          setLogin(false);
          setError('');
        }}
      />
    );
  if (done)
    return (
      <p role="status">
        Your INFLIX account has been deleted. <a href="/">Return home</a>
      </p>
    );
  return (
    <form
      className="copyright-report"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!user || busy) return;
        if (
          !window.confirm(
            'Are you sure you want to permanently delete ' +
              user.email +
              '? This cannot be undone.',
          )
        )
          return;
        const confirm = new FormData(e.currentTarget).get('confirmation');
        setBusy(true);
        try {
          const response = await fetch('/api/auth/delete-account', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ account: user.id, confirm }),
          });
          if (response.status === 403) {
            setError('Sign in again, then confirm deletion.');
            setLogin(true);
            return;
          }
          if (!response.ok || !(await response.json()).ok) throw Error();
          setDone(true);
          window.dispatchEvent(new Event('inflix-session'));
          localStorage.removeItem('inflix:background:' + user.id);
        } catch {
          setError('Could not confirm deletion. Refresh to check your account.');
        } finally {
          setBusy(false);
        }
      }}
    >
      {user ? (
        <>
          <label>
            Type DELETE to permanently delete {user.email}
            <input required name="confirmation" pattern="DELETE" autoComplete="off" key={user.id} />
          </label>
          <button type="submit" disabled={busy}>
            Permanently delete account
          </button>
        </>
      ) : (
        <button type="button" disabled={busy} onClick={() => setLogin(true)}>
          Sign in to delete account
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
