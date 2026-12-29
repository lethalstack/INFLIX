import MessageReactions from './MessageReactions';
import { useLayoutEffect, useRef, useState } from 'react';
import { ChevronUp, MessageCircle, MessageCircleOff, Send } from 'lucide-react';
import type { Message } from './types';
import NoticeStack, { type Notice } from './Notices';

import { extraReactions, quickReactions } from './ReactionBurst';
const load = () => {
  try {
    return localStorage.getItem('inflix-fullscreen-chat') !== 'hidden';
  } catch {
    return true;
  }
};

/** See-through chat and reactions over the fullscreen player, which can be tucked away. */
export default function FullscreenChat({
  messages,
  meId,
  connected,
  onSend,
  failedIds,
  onRetry,
  onReact,
  onMessageReaction,
  notices,
  dismiss,
}: {
  messages: Message[];
  meId: string;
  connected: boolean;
  onSend: (text: string) => boolean;
  failedIds: ReadonlySet<string>;
  onRetry: (id: string) => void;
  onMessageReaction: (id:string, emoji:string|null) => void;
  onReact: (emoji: string) => void;
  notices: Notice[];
  dismiss: (id: string) => void;
}) {
  const [open, setOpen] = useState(load);
  const [draft, setDraft] = useState('');
  const overlay = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = overlay.current!;
    const shell = node.parentElement!;
    const viewport = window.visualViewport;
    let frame = 0;
    // Intersect the player with the visible screen. Some phones resize the
    // player, others pan the page or only shrink the visual viewport.
    function measure() {
      const bounds = shell.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const inset = Math.max(0, bounds.bottom - bottom);
      // A clockwise turn maps the physical keyboard edge to the frame's right.
      const turned = shell.classList.contains('video-turned');
      const above = Math.max(0, top - bounds.top);
      node.style.inset = turned ? `0 ${inset}px 0 ${above}px` : `${above}px 0 ${inset}px`;
      node.classList.toggle('fs-typing', bounds.height - (viewport?.height ?? innerHeight) > 80);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }
    measure();
    const resize = new ResizeObserver(schedule);
    resize.observe(shell);
    const rotation = new MutationObserver(schedule);
    rotation.observe(shell, { attributes: true, attributeFilter: ['class'] });
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      rotation.disconnect();
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);
  const [expanded, setExpanded] = useState(false);
  const reactionButton = (emoji: string) => (
    <button key={emoji} type="button" disabled={!connected} aria-label={`React ${emoji}`}
      onClick={() => { onReact(emoji); setExpanded(false); }}>
      {emoji}
    </button>
  );
  const toggle = () => {
    setExpanded(false);
    setOpen(!open);
    try {
      localStorage.setItem('inflix-fullscreen-chat', open ? 'hidden' : 'shown');
    } catch {
      /* remembered for this visit only */
    }
  };
  return (
    <div className="fs-overlay" ref={overlay}>
      {/* New messages already show in the chat here, while it's open. */}
      <NoticeStack
        notices={open ? notices.filter((n) => n.kind !== 'chat') : notices}
        dismiss={dismiss}
      />
      <button
        className="fs-toggle"
        onClick={toggle}
        aria-label={open ? 'Hide chat' : 'Show chat'}
        aria-pressed={open}
      >
        {open ? <MessageCircleOff size={18} /> : <MessageCircle size={18} />}
      </button>
      {open && (
        <div className="fs-chat">
          {/* Newest at the bottom, and the list stays scrolled there. */}
          <div className="fs-messages" aria-live="polite">
            {messages
              .slice(-40)
              .reverse()
              .map((message) =>
                message.system ? (
                  <p className="fs-system" key={message.id}>
                    {message.text}
                  </p>
                ) : (
                  <p key={message.id} className={message.personId === meId ? 'own' : ''}>
                    {message.personId !== meId && <strong>{message.name}</strong>}
                    <MessageReactions viewer={meId} reactions={message.reactions}
                      onSelect={emoji => onMessageReaction(message.id, emoji)}>{message.text}</MessageReactions>
                    {failedIds.has(message.id) && (
                      <button
                        type="button"
                        disabled={!connected}
                        aria-label={`Retry message: ${message.text}`}
                        onClick={() => onRetry(message.id)}
                        style={{
                          background: 'none',
                          border: 0,
                          color: 'inherit',
                          fontSize: 11,
                          textDecoration: 'underline',
                          marginLeft: 6,
                          cursor: connected ? 'pointer' : 'default',
                        }}
                      >
                        Retry
                      </button>
                    )}
                  </p>
                ),
              )}
          </div>
          <div className="fs-emoji emoji-picker" data-expanded={expanded} onMouseDown={(e) => e.preventDefault()}>
            <div className="extra-reactions" inert={!expanded}>
              {extraReactions.map(reactionButton)}
            </div>
            <div className="quick-reactions">
              {quickReactions.map(reactionButton)}
              <button type="button" aria-label={expanded ? 'Fewer emojis' : 'More emojis'}
                aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                <ChevronUp size={18} />
              </button>
            </div>
          </div>
          <form
            className="fs-composer"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.trim() && onSend(draft.trim())) setDraft('');
            }}
          >
            <input
              aria-label="Chat while watching"
              placeholder="Say something…"
              onFocus={() => setExpanded(false)}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={1500}
              disabled={!connected}
            />
            <button type="submit" onMouseDown={(e) => e.preventDefault()} aria-label="Send" disabled={!draft.trim() || !connected}>
              <Send size={15} />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
