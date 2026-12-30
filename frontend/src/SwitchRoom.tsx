import { roomError } from './roomCode';
import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';

export default function SwitchRoom({ join }: { join: (code: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = useRef<HTMLFormElement>(null);
  const initialHeight = useRef(0);
  useLayoutEffect(() => {
    const panel = form.current;
    if (!panel || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const motion = panel.animate(
      [
        { height: initialHeight.current + 'px', opacity: 0.4, overflow: 'hidden' },
        { height: panel.offsetHeight + 'px', opacity: 1, overflow: 'hidden' },
      ],
      { duration: 280, easing: 'cubic-bezier(0.2, 0.75, 0.25, 1)' },
    );
    return () => motion.cancel();
  }, [open]);
  if (!open)
    return (
      <button type="button" className="button wide switch-room" onClick={(event) => {
        initialHeight.current = event.currentTarget.offsetHeight;
        setOpen(true);
      }}>
        <ArrowLeftRight size={16} /> Switch room
      </button>
    );
  return (
    <form
      ref={form}
      noValidate
      className="switch-room"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !code.trim()) return;
        setBusy(true);
        try {
          await join(code.trim());
        } catch (err) {
          setError(roomError((err as Error).message));
          setBusy(false);
        }
      }}
    >
      <label htmlFor="switch-room-code">Switch room</label>
      <div>
        <input
          id="switch-room-code"
          aria-invalid={!!error}
          aria-describedby="switch-room-hint"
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
      <small id="switch-room-hint" role="status" className={error ? 'switch-error' : undefined}>{error || 'Joining leaves this room and ends your current call.'}</small>
    </form>
  );
}
