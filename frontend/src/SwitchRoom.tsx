import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';

export default function SwitchRoom({ join }: { join: (code: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!open)
    return (
      <button className="button wide switch-room" onClick={() => setOpen(true)}>
        <ArrowLeftRight size={16} /> Switch room
      </button>
    );
  return (
    <form
      className="switch-room"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          await join(code.trim());
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
    >
      <label htmlFor="switch-room-code">Switch room</label>
      <div>
        <input
          id="switch-room-code"
          autoFocus
          autoComplete="off"
          placeholder="Room code or invite link"
          required
          disabled={busy}
          value={code}
          onChange={(e) => {
            setCode(e.target.value);
            setError('');
          }}
        />
        <button className="button primary" disabled={busy || !code.trim()}>
          {busy ? 'Joining…' : 'Join'}
        </button>
      </div>
      <small role="status">{error || 'Joining leaves this room and ends your current call.'}</small>
    </form>
  );
}
