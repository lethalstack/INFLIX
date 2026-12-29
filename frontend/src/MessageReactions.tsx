import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import emojis from '../../shared/messageReactions.json';
import './MessageReactions.css';

type Props = {
  children: ReactNode;
  reactions?: Record<string, string> | string;
  viewer: string;
  onSelect: (emoji: string | null) => void;
};

export default function MessageReactions({
  children,
  reactions = {},
  viewer,
  onSelect,
}: Props) {
  const anchor = useRef<HTMLSpanElement>(null);
  const last = useRef(0);
  const [position, place] = useState<{ left: number; top: number }>();
  const open = () => {
    const rect = anchor.current!.getBoundingClientRect();
    const half = Math.min(144, innerWidth / 2 - 8);
    place({
      left: Math.max(half + 8, Math.min(innerWidth - half - 8, rect.left + rect.width / 2)),
      top: rect.top > 70 ? rect.top - 62 : Math.min(innerHeight - 60, rect.bottom + 6),
    });
  };
  // Older World responses can include the raw JSON column.
  let map = reactions;
  if (typeof map === 'string') {
    try { map = JSON.parse(map); } catch { map = {}; }
  }
  const entries = map && typeof map === 'object' && !Array.isArray(map) ? map : {};
  const values = Object.values(entries).filter(value => emojis.includes(value));
  const mine = entries[viewer];
  return (
    <>
      <span
        className="reactable-message"
        ref={anchor}
        tabIndex={0}
        aria-label="Message. Double tap or press Enter to react"
        onKeyDown={(e) => {
          if (e.target === e.currentTarget && e.key === 'Enter') {
            e.stopPropagation();
            open();
          }
        }}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest('a')) return;
          window.getSelection()?.removeAllRanges();
          open();
        }}
        onPointerCancel={() => { last.current = 0; }}
        onPointerUp={(e) => {
          if (!e.isPrimary || e.pointerType === 'mouse' || (e.target as HTMLElement).closest('a')) return;
          const now = Date.now();
          if (now - last.current < 450) {
            last.current = 0;
            window.getSelection()?.removeAllRanges();
            open();
          } else last.current = now;
        }}
      >
        {children}
      </span>
      {values.length > 0 && (
        <button
          type="button"
          className="message-reaction-count"
          onClick={open}
          aria-label={'Reactions: ' + values.join(' ')}
        >
          {[...new Set(values)].map((emoji) => {
            const count = values.filter((v) => v === emoji).length;
            return (
              <span key={emoji}>
                {emoji}
                {count > 1 && count}
              </span>
            );
          })}
        </button>
      )}
      {position &&
        createPortal(
          <dialog
            className="message-reaction-picker"
            style={position}
            aria-label="React to message"
            ref={(el) => {
              if (el && !el.open) el.showModal();
            }}
            onCancel={() => place(undefined)}
            onKeyDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) place(undefined);
            }}
          >
            {emojis.map((emoji) => (
              <button
                type="button"
                key={emoji}
                aria-pressed={mine === emoji}
                onClick={() => {
                  place(undefined);
                  onSelect(mine === emoji ? null : emoji);
                }}
              >
                {emoji}
              </button>
            ))}
          </dialog>,
          document.body,
        )}
    </>
  );
}
