import { AlertButton } from './Alerts';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Modal } from './components';
import { ArrowRight, Sofa, LogOut } from 'lucide-react';
import { useLockScroll } from './useLockScroll';
import './MobileHome.css';

type MobileHomeUser = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
};

type MobileHomeProps = {
  onCreate: () => void;
  onJoin: () => void;
  onSignIn?: () => void;
  authUser?: MobileHomeUser | null;
  onAccountLogout?: () => Promise<void> | void;
};

const highlights = [
  {
    title: 'Everything you love.',
    detail: 'Movies, videos, anime, live streams and more.',
  },
  {
    title: 'Together, in every moment.',
    detail: 'Watch, chat, talk together in perfect sync.',
  },
  {
    title: 'Beyond the screen with IZO.',
    detail: 'Discover, explore and ask AI. Solo or together.',  },
  {
    title: 'INFLIX World.',
    detail: 'Find and connect over shared interests and watch together.',
  },
];

const HERO_HEADLINES = [
  ['Watch together.', 'Anything. Anywhere.'],
  ['Your World.', 'Your Entertainment.'],
  ['Different Places.', 'Same Moment.'],
  ['Watch More.', 'Together, Anywhere.'],
  ['One Room.', 'Endless Moments.'],
  ['Miles Apart.', 'Play Together.'],
  ['Your People.', 'Your Moments.'],
  ['One Place.', 'All Together.'],
];

/**
 * Rotating headline. Each pair flips in letter by letter, holds, then flips out the same
 * way in reverse. The next pair starts the moment the last letter has gone.
 */
const LETTER_STEP = 28; // ms between neighbouring letters
const FLIP_MS = 800; // length of one letter's flip
const lastDelay = (pair: string[]) =>
  Math.max(...pair.map((text, line) => (Array.from(text).length - 1 + line * 4) * LETTER_STEP));

function RotatingHeadline() {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<'enter' | 'exit'>('enter');

  useEffect(() => {
    // The exit takes exactly as long as the entrance; the next pair starts the instant it ends.
    const exitMs = lastDelay(HERO_HEADLINES[index]) + FLIP_MS;
    const exit = window.setTimeout(() => setPhase('exit'), 3900);
    const next = window.setTimeout(() => {
      setIndex((current) => (current + 1) % HERO_HEADLINES.length);
      setPhase('enter');
    }, 3900 + exitMs);
    return () => {
      window.clearTimeout(exit);
      window.clearTimeout(next);
    };
  }, [index]);

  const [first, second] = HERO_HEADLINES[index];

  const letters = (text: string, line: number) =>
    Array.from(text).map((char, i) => (
      <span
        key={`${index}-${line}-${i}`}
        className="inflix-home__letter"
        style={{ '--d': `${(i + line * 4) * LETTER_STEP}ms` } as CSSProperties}
      >
        {char === ' ' ? '\u00A0' : char}
      </span>
    ));

  return (
    <div className="inflix-home__headlines">
      <h1
        id="inflix-home-title"
        className={`inflix-home__headline is-${phase}`}
        aria-label={`${first} ${second}`}
        style={{ '--dmax': `${lastDelay(HERO_HEADLINES[index])}ms` } as CSSProperties}
      >
        <span className="inflix-home__line" aria-hidden="true">{letters(first, 0)}</span>
        <span className="inflix-home__line" aria-hidden="true">{letters(second, 1)}</span>
      </h1>
    </div>
  );
}

export default function MobileHome({
  onCreate,
  onJoin,
  onSignIn,
  authUser = null,
  onAccountLogout,
}: MobileHomeProps) {
  useLockScroll();
  const [accountOpen, setAccountOpen] = useState(false);
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [accountError, setAccountError] = useState('');

  const account = useRef<HTMLDivElement>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  useEffect(() => {
    if (!accountOpen) return;
    const dismiss = (event: Event) => {
      if (!account.current?.contains(event.target as Node)) setAccountOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('keydown', escape);
    };
  }, [accountOpen]);
  const cancelLogout = () => {
    if (!logoutBusy) setConfirmLogout(false);
  };
  const handleLogout = async () => {
    if (!onAccountLogout || logoutBusy) return;
    setLogoutBusy(true);
    setAccountError('');
    try {
      await onAccountLogout();
      setConfirmLogout(false);
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : 'Could not log out. Please try again.');
    } finally {
      setLogoutBusy(false);
    }
  };

  return (
    <main className="inflix-home">
      <div className="inflix-home__ambient" aria-hidden="true" />
      <div className="inflix-home__inner">
        <header className="inflix-home__header">
          <a className="inflix-home__brand" href="/" aria-label="INFLIX home">INFLIX</a>
          <div className="inflix-home__account" ref={account}>
            {authUser ? (
              <>
                <button
                  className="inflix-home__avatar"
                  type="button"
                  onClick={() => { setAccountOpen((open) => !open); setAccountError(''); }}
                  aria-label="Open account menu"
                  aria-expanded={accountOpen}
                >
                  {authUser.avatarUrl ? (
                    <img src={authUser.avatarUrl} alt="" referrerPolicy="no-referrer" />
                  ) : (
                    <span>{(authUser.displayName || authUser.email || 'U').trim().charAt(0).toUpperCase()}</span>
                  )}
                </button>
                {accountOpen && (
                  <div className="inflix-home__account-menu">
                    <div className="inflix-home__account-greeting">
                      <strong>Hi, {(authUser.displayName || '').trim().split(/\s+/)[0] || 'there'}</strong>
                      <span>Good to see you again.</span>
                    </div>
                    <AlertButton />
                    <button type="button" onClick={() => {
                      setAccountOpen(false);
                      setConfirmLogout(true);
                    }}>
                      <LogOut size={16} />
                      <span>Log out</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <>
                <AlertButton compact />
                <button className="inflix-home__signin" type="button" onClick={onSignIn}>Sign in</button>
              </>
            )}
          </div>
        </header>

        {/* ---- Middle: hero visual, headline, highlights ---- */}
        <section className="inflix-home__hero" aria-labelledby="inflix-home-title">
          <div className="inflix-home__visual" aria-label="A preview of watching together">
            <div className="inflix-home__screen inflix-home__screen--main">
              <img src="/images/cinema-mobile.webp" alt="" />
              <span className="inflix-home__screen-shade" />
              <span className="inflix-home__screen-caption">One room. Everyone.</span>
            </div>
            <div className="inflix-home__screen inflix-home__screen--top">
              <img src="/images/music-mobile.webp" alt="" />
              <span className="inflix-home__screen-shade" />
              <span className="inflix-home__screen-caption">Live Streams.</span>
            </div>
            <div className="inflix-home__screen inflix-home__screen--low">
              <img src="/images/anime-mobile.webp" alt="" />
              <span className="inflix-home__screen-shade" />
              <span className="inflix-home__screen-caption">Anime night.</span>
            </div>
            <div className="inflix-home__screen inflix-home__screen--fourth">
              {/* Swap this image for your own: /images/your-photo.jpg */}
              <img src="/images/adventure-mobile.webp" alt="" />
              <span className="inflix-home__screen-shade" />
              <span className="inflix-home__screen-caption">Hangouts.</span>
            </div>
          </div>
          <div className="inflix-home__welcome">
            <RotatingHeadline />
            <p className="inflix-home__description">
              <span>Create a room, share the code, paste a link</span>
              <span>and enjoy every moment together.</span>
            </p>
          </div>
        </section>

        <section className="inflix-home__highlights" aria-label="Why INFLIX">
          {highlights.map(({ title, detail }) => (
            <article className="inflix-home__highlight" key={title}>
              <h2>{title}</h2>
              <p>{detail}</p>
            </article>
          ))}
        </section>

<section className="inflix-home__actions" aria-label="Get started">
  <button
    className="inflix-home__primary"
    type="button"
    onClick={onCreate}
  >
    <span>Let's hang out</span>
  <Sofa size={22} strokeWidth={1.7} />
  </button>

  <button
    className="inflix-home__secondary"
    type="button"
    onClick={onJoin}
  >
    I'm in, let's go
  </button>
</section>
        <footer className="inflix-home__footer">Made for Absolute Entertainment.</footer>
      </div>
      {confirmLogout && authUser && (
        <Modal title="Heading out?" subtitle="Log out of INFLIX on this device?"
          className="leave-room-modal" showSymbol={false} onClose={cancelLogout}>
          {accountError && <p role="alert">{accountError}</p>}
          <div className="confirm-actions">
            <button className="button secondary" disabled={logoutBusy} onClick={cancelLogout}>
              Stay a little longer
            </button>
            <button className="button primary" disabled={logoutBusy} onClick={handleLogout}>
              {logoutBusy ? 'Logging out…' : 'Log out'} <ArrowRight size={16} />
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}