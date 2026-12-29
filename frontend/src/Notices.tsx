import { ProfilePhoto } from './PersonTile';
import { alertsMuted } from './Alerts';
import { DoorClosed, DoorOpen, MonitorUp, Phone, X } from 'lucide-react';

export type Notice = {
  exiting?: boolean;
  memberId?: string;
  avatarUrl?: string | null;
  id: string;
  title: string;
  text: string;
} & (
  | {
      kind: 'screen';
      decide: (allow: boolean) => void;
    }
  | {
      kind: 'chat' | 'call' | 'join' | 'leave' | 'created';
      // Tapping the card: opens the chat, say.
      open?: () => void;
      action?: { label: string; run: () => void };
    }
);

// The device's own notifications, for while the room is in the background. They need the
// person's permission, which is asked for when they first chat or join the call. iPhones only
// offer them to sites added to the home screen.
const supported = () => typeof window !== 'undefined' && 'Notification' in window;
export function systemNotify(title: string, body: string, tag: string) {
  if (alertsMuted() || document.visibilityState === 'visible' || !supported()) return;
  if (Notification.permission !== 'granted') return;
  const options = { body, tag, icon: '/icon-192.png' };
  // Android only shows them through a service worker; elsewhere the page can show them itself.
  const page = () => {
    try {
      const shown = new Notification(title, options);
      shown.onclick = () => {
        window.focus();
        shown.close();
      };
    } catch {
      /* not allowed here */
    }
  };
  if (!('serviceWorker' in navigator)) return page();
  navigator.serviceWorker
    .register('/stream-sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then((worker) => worker.showNotification(title, options))
    .catch(page);
}

export default function NoticeStack({
  notices,
  dismiss,
}: {
  notices: Notice[];
  dismiss: (id: string, swiped?: boolean) => void;
}) {
  if (!notices.length) return null;
  return (
    <div className="notice-stack" aria-live="polite">
      {notices.map((notice) =>
        notice.kind === 'join' || notice.kind === 'leave' || notice.kind === 'created' ? (
          <div key={notice.id} data-arrival={notice.kind === 'join'} className={notice.kind === 'created' ? 'notice notice-created' : 'notice notice-join'}>
            {notice.kind === 'join' ? <span className="notice-member" aria-hidden="true"><ProfilePhoto name={notice.title} url={notice.avatarUrl}/></span> : notice.kind === 'leave' ? <DoorClosed size={15} aria-hidden="true" /> : <DoorOpen size={15} aria-hidden="true" />}<strong>{notice.title}</strong> {notice.text}
          </div>
        ) : notice.kind === 'screen' ? (
          <div className="notice notice-screen" key={notice.id}>
            <span className="notice-icon">
              <MonitorUp size={16} />
            </span>
            <span className="notice-text">
              <strong>{notice.title}</strong>
              <span>{notice.text}</span>
            </span>
            <button className="notice-action" onClick={() => notice.decide(false)}>
              Decline
            </button>
            <button
              className="button primary small notice-action"
              onClick={() => notice.decide(true)}
            >
              Allow
            </button>
          </div>
        ) : (
          <div className={`notice notice-${notice.kind}`} data-exiting={notice.exiting} key={notice.id}
            onPointerDown={e => {
              if (notice.kind !== 'chat' || !e.isPrimary || e.button !== 0) return;
              const target = e.currentTarget;
              const x = e.clientX;
              const move = (event: PointerEvent) => {
                if (event.pointerId !== e.pointerId) return;
                target.style.translate = (event.clientX - x) + 'px';
              };
              const finish = (event: PointerEvent) => {
                if (event.pointerId !== e.pointerId) return;
                target.style.translate = '';
                target.removeEventListener('pointermove', move);
                target.removeEventListener('pointerup', finish);
                target.removeEventListener('lostpointercapture', finish);
                if (event.type === 'pointerup' && Math.abs(event.clientX - x) >= 48) dismiss(notice.id, true);
              };
              (e.target as Element).setPointerCapture(e.pointerId);
              target.addEventListener('pointermove', move);
              target.addEventListener('pointerup', finish, { once: true });
              target.addEventListener('lostpointercapture', finish);
            }}>
            <button
              className="notice-body"
              onClick={() => {
                notice.open?.();
                dismiss(notice.id);
              }}
            >
              <span className="notice-icon">
                {notice.kind === 'chat' ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M13 4H9a5 5 0 0 0-5 4l-1.3 6.1a3.7 3.7 0 0 0 3.1 4.4L5.3 22l5.3-3.4H15a5 5 0 0 0 4.9-4l.8-4" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round"/>
                    <path d="M18.5 0l1.4 3.7L24 5.2l-4.1 1.5-1.4 3.8-1.4-3.8L13 5.2l4.1-1.5z" fill="currentColor"/>
                    <path d="M8 11h6m-7 3h4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
                  </svg>
                ) : <Phone size={16} />}
              </span>
              <span className="notice-text">
                <strong>{notice.title}</strong>
                <span>{notice.text}</span>
              </span>
            </button>
            {notice.action && (
              <button
                className="button primary small notice-action"
                onClick={() => {
                  notice.action!.run();
                  dismiss(notice.id);
                }}
              >
                {notice.action.label}
              </button>
            )}
            <button
              className="notice-close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(notice.id)}
            >
              <X size={14} />
            </button>
          </div>
        ),
      )}
    </div>
  );
}
