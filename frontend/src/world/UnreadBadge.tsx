export default function UnreadBadge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <small className="world-unread" key={count} aria-hidden="true">
      {count > 9 ? '9+' : count}
    </small>
  );
}
