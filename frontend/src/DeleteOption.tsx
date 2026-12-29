import { TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import './DeleteOption.css';

export default function DeleteOption({ busy, children }: { busy: boolean; children: ReactNode }) {
  const [confirm, setConfirm] = useState(false);
  if (confirm)
    return (
      <div className="delete-confirmation" role="group" aria-label="Confirm account deletion">
        <h3>Are you sure you want to delete your account?</h3>
        <p>You’ll verify your identity on the next page. Account deletion is permanent.</p>
        <div>
          <button type="button" autoFocus onClick={() => setConfirm(false)}>
            Cancel
          </button>
          <a href="/delete-account">Delete</a>
        </div>
      </div>
    );
  return (
    <>
      <button
        type="button"
        className="delete-account-text"
        disabled={busy}
        onClick={() => setConfirm(true)}
      >
        <TriangleAlert size={14} strokeWidth={1.7} aria-hidden="true" />
        Delete account
      </button>
      {children}
    </>
  );
}
