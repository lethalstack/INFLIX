import UnreadBadge from './UnreadBadge';
import { UserRoundSearch } from 'lucide-react';
import type { Ref } from 'react';
import './WorldButton.css';

export default function WorldButton({
  unread,
  open,
  onClick,
  ref,
}: {
  unread: import('./UnreadBadge').WorldCounts;
  open: boolean;
  onClick: () => void;
  ref: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      className="world-button"
      ref={ref}
      type="button"
      aria-label="INFLIX World"
      aria-description={unread.count || unread.incoming ? `${unread.count} unread messages, ${unread.incoming} incoming requests` : undefined}
      title={open ? 'Close World' : 'INFLIX World'}
      aria-pressed={open}
      onClick={onClick}
    >
      <UserRoundSearch aria-hidden="true" strokeWidth={1.9} />
      <UnreadBadge count={unread.count + unread.incoming} />
    </button>
  );
}
