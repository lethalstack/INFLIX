import { useEffect, useState } from 'react';
import './EmailSettings.css';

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
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<'loading' | 'saving' | 'ready' | 'error'>('loading');
  const [reload, retry] = useState(0);
  useEffect(() => {
    let current = true;
    setStatus('loading');
    request(account)
      .then((list) => {
        if (current) {
          setEnabled(list.length > 0);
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
  async function toggle(checked: boolean) {
    setEnabled(checked);
    setStatus('saving');
    try {
      const list = await request(account, { category: 'all', enabled: checked });
      setEnabled(list.length > 0);
      setStatus('ready');
    } catch {
      setEnabled(!checked);
      setStatus('error');
    }
  }
  return (
    <div className="email-options">
      <label className="notification-row" aria-busy={status === 'loading'}>
        Email notifications
        <input
          type="checkbox"
          role="switch"
          className="preference-switch"
          checked={enabled}
          disabled={status !== 'ready'}
          onChange={(e) => void toggle(e.target.checked)}
        />
      </label>
      <p>
        Posts, invitations, friends coming online and weekly highlights or hangout reminders. At
        most one update every 24 hours.
      </p>
      {status === 'error' && (
        <p role="alert">
          Couldn’t confirm email settings.{' '}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
    </div>
  );
}
