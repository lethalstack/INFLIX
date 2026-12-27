export type WorldCounts = { count: number; incoming: number; outgoing: number };

export default function UnreadBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <small className="world-unread" key={count} aria-hidden="true">
      {count > 99 ? '99+' : count}
    </small>
  );
}
