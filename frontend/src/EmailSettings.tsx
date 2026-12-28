import { useEffect, useState } from 'react';
import './EmailSettings.css';

const categories = [
  ['posts', 'New INFLIX World posts'],
  ['invites', 'Room invites and connection requests'],
  ['friends', 'Watch posts from friends'],
  ['digest', 'Weekly World roundup'],
  ['promotions', 'Occasional offers and promotions'],
];

async function request(account: string, change?: { category: string; enabled: boolean }) {
  const response = await fetch('/api/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ account, change }),
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error();
  return (await response.json()).enabled as string[];
}

export default function EmailSettings({ account }: { account: string }) {
  const [enabled, setEnabled] = useState<string[]>([]);
  const [status, setStatus] = useState<'loading' | 'saving' | 'ready' | 'error'>('loading');
  const [reload, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setStatus('loading');
    request(account)
      .then((list) => {
        if (current) {
          setEnabled(list);
          setStatus('ready');
        }
      })
      .catch(() => {
        if (current) setStatus('error');
      });
    return () => {
      current = false;
    };
  }, [account, reload]);
  async function toggle(category: string, checked: boolean) {
    setEnabled((old) => checked ? [...old, category] : old.filter((id) => id !== category));
    setStatus('saving');
    try {
      setEnabled(await request(account, { category, enabled: checked }));
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  }
  return (
    <div className="email-options">
      <h3>Email notifications</h3>
      <p>Choose what reaches your inbox. Account and security emails stay on.</p>
      {status === 'loading' ? (
        <p role="status">Loading preferences…</p>
      ) : status === 'error' ? (
        <p role="alert">
          Couldn’t confirm your settings.{' '}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Reload
          </button>
        </p>
      ) : (
        categories.map(([id, label]) => (
          <label key={id}>
            {label}
            <input
              type="checkbox"
              checked={enabled.includes(id)}
              disabled={status === 'saving'}
              onChange={(e) => void toggle(id, e.target.checked)}
            />
          </label>
        ))
      )}
      <p aria-live="polite">
        {status === 'saving' ? 'Saving…' : 'At most one optional email a day.'}
      </p>
    </div>
  );
}
