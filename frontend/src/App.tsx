import { announceParty, chime, useAlerts } from './Alerts';
import { forgetResume, readResume, saveResume } from './roomResume';
import { ButtonLoading, Loading, ConnectionScreen } from './Loading';
import { handleRoomBack, useRoomBack } from './useRoomBack';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageCircle, ArrowLeft, ArrowRight, Check, Info, Copy, Link2, Users } from 'lucide-react';
import { Modal } from './components';
import { callState, getIdentity, rememberIdentity, request, socket, switchMembership } from './lib';
import {
  clearLocalFiles,
  isLocalAdditionPending,
  releaseLocal,
} from './localFiles';
import type { Identity, Room } from './types';
import Landing from './Landing';
import { SiteFooter } from './SiteFooter';
import MobileLanding from './MobileLanding';
import MobileHome from './MobileHome';
import AuthScreen from './AuthScreen';
import FeedbackWidget from './FeedbackWidget';

const WorldAlert = lazy(() => import('./world/WorldAlert'));
const WatchRoom = lazy(() => import('./WatchRoom'));
const pathCode = () =>
  /^\/room\/([A-Z2-9]{6})\/?$/i.exec(location.pathname)?.[1].toUpperCase() || '';

type EntryMode = 'create' | 'join';

// Create and Join are pages now, reached through the same hand-rolled History
// API the room deep links use. The URL decides everything outside a room: a
// room code path is an invitation (the join page, code prefilled), /create
// and /join are the entry pages, anything else is the landing.
const pathScreen = (): EntryMode | null => {
  const match = /^\/(create|join)\/?$/i.exec(location.pathname);
  return match ? (match[1].toLowerCase() as EntryMode) : null;
};

const readRoute = (): { screen: EntryMode | null; code: string } => {
  const code = pathCode();
  if (code) return { screen: 'join', code };
  return { screen: pathScreen(), code: '' };
};

// The join field takes a bare code or a pasted invitation link: a room path
// in the value hands over its code, anything else keeps only the characters
// a code can have.
const sanitizeCode = (raw: string) => {
  const linked = /\/room\/([A-Z2-9]{6})/i.exec(raw)?.[1];
  if (linked) return linked.toUpperCase();
  return raw
    .replace(/[^a-z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 6);
};

function EntryScreen({
  mode,
  name,
  roomName,
  code,
  busy,
  error,
  connected,
  onName,
  onRoomName,
  onCode,
  onSubmit,
  onSwitch,
  onBack,
}: {
  mode: EntryMode;
  name: string;
  roomName: string;
  code: string;
  busy: boolean;
  error: string;
  connected: boolean;
  onName: (value: string) => void;
  onRoomName: (value: string) => void;
  onCode: (value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
  onSwitch: () => void;
  onBack: () => void;
}) {
  const nameInput = useRef<HTMLInputElement>(null);

  // A page, not an overlay: Esc walks you back, and the name field greets
  // you focused — on arrival, and again when you flip between the two pages.
  useEffect(() => {
    nameInput.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, mode]);

  // One composition, twice. A narrow column floats on the dark — a quiet
  // mode switch, a single line of type, two pill fields, one action — and
  // Create and Join share every measurement of it. Only the words and the
  // second pill ever change, so flipping modes re-dresses one interface
  // instead of building another. `key={mode}` replays the entrance so the
  // change registers softly.
  const create = mode === 'create';
  return (
    <main className="entry">
      <div className="entry-light" aria-hidden="true" />
      <div className="entry-center">
        <header className="entry-head">
          <div className="entry-mark">INFLIX</div>
          <p className="entry-switch">
            {create ? (
              <>
                <span aria-current="page">Create</span>
                <i aria-hidden="true" />
                <button type="button" onClick={onSwitch}>
                  Join
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={onSwitch}>
                  Create
                </button>
                <i aria-hidden="true" />
                <span aria-current="page">Join</span>
              </>
            )}
          </p>
        </header>
        <div className="entry-stage" key={mode}>
          <h1 className="entry-title">
            {create ? (
              <>
                Good times start here<span className="entry-dot">.</span>
              </>
            ) : (
              <>
                Your people are waiting<span className="entry-dot">.</span>
              </>
            )}
          </h1>
          <p className="entry-sub">
            {create ? 'A private space for your favorite people.' : 'Someone saved you a seat.'}
          </p>
          <form onSubmit={onSubmit}>
            <label className="pill">
              <input
                ref={nameInput}
                value={name}
                onChange={(e) => onName(e.target.value)}
                placeholder="Your name"
                aria-label="Your name"
                maxLength={40}
                required
                autoComplete="given-name"
              />
            </label>
            {create ? (
              <label className="pill">
                <input
                  value={roomName}
                  onChange={(e) => onRoomName(e.target.value)}
                  placeholder=" "
                  aria-label="Room name"
                  maxLength={48}
                />
                <span className="entry-hints" aria-hidden="true">
                  <span>The Afterhours</span>
                  <span>Enter your own room name</span>
                </span>
              </label>
            ) : (
              <label className="pill">
                <input
                  className="code-input"
                  value={code}
                  onChange={(e) => onCode(sanitizeCode(e.target.value))}
                  placeholder=" "
                  aria-label="Room code"
                  minLength={6}
                  maxLength={200}
                  required
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                />
                <span className="entry-hints" aria-hidden="true">
                  <span>Room code</span>
                  <span>Enter room code</span>
                </span>
              </label>
            )}
            <p className="entry-hint">
              {create
                ? 'Only people you invite will find it.'
                : 'Paste a room code or an invitation link.'}
            </p>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="button primary entry-cta"
              type="submit"
              disabled={busy || !connected}
            >
              {!connected ? (
                <ButtonLoading message="Connecting…" />
              ) : (
                <>
                  {create ? 'Create my room' : 'Let me in'}
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          </form>
          <button className="entry-home-link" type="button" onClick={onBack}>
            <ArrowLeft size={13} />
            Back to INFLIX
          </button>
        </div>
      </div>
      <footer className="entry-foot"></footer>
    </main>
  );
}

type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
};

function joinedLabel(room: Room) {
  const host = room.participants.find(p => p.id === room.hostId);
  return host ? 'You joined ' + host.name + '’s room' : 'You joined the room';
}

export default function App() {
  const [identity, setIdentity] = useState<Identity>(getIdentity);
  const [room, setRoom] = useState<Room | null>(null);

  const [entryNotice, setEntryNotice] = useState('');
  const hosting = useRef(false);
  useLayoutEffect(() => {
    hosting.current = room?.hostId === identity.id;
    if (!room) setEntryNotice('');
  }, [room?.code, room?.hostId, identity.id]);

  const previousRoomCode = useRef<string | null>(null);
  const previousLocalUrls = useRef<Set<string>>(new Set());

  // Reconcile local resources after committed room and playlist changes.
  // Temporary socket disconnections preserve the room state.
  useEffect(() => {
    const currentCode = room?.code ?? null;
    const previousCode = previousRoomCode.current;

    const currentUrls = new Set(
      (room?.playlist ?? [])
        .map((media) => media.url)
        .filter((url) => url.startsWith('local:')),
    );

    if (previousCode && !currentCode) {
      clearLocalFiles();
    } else if (currentCode && previousCode === currentCode) {
      for (const url of previousLocalUrls.current) {
        if (!currentUrls.has(url) && !isLocalAdditionPending(url)) {
          releaseLocal(url);
        }
      }
    }

    previousRoomCode.current = currentCode;
    previousLocalUrls.current = currentUrls;
  }, [room?.code, room?.playlist]);

  const [offline, setOffline] = useState(!navigator.onLine);
  const [reconnecting, setReconnecting] = useState(false);
  const [verifyingRoom, setVerifyingRoom] = useState(false);
  const [sessionCheck, setSessionCheck] = useState<'pending' | 'compact' | 'done'>('pending');
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    update();
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const [connected, setConnected] = useState(socket.connected);
  const [authMode, setAuthMode] = useState<'login' | 'signup' | null>(
    () => location.hash === '#signup' ? 'signup' : null,
  );
  useEffect(() => {
    if (location.hash === '#signup') history.replaceState(history.state, '', location.pathname + location.search);
  }, []);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  const openAuth = useCallback(() => setAuthMode('login'), []);
  const closeAuth = useCallback(() => setAuthMode(null), []);

  useEffect(() => {
    let cancelled = false;

    async function restoreSession() {
      try {
        const response = await fetch('/api/auth/me', {
          credentials: 'include',
        });

        if (!response.ok) return;

        const result = await response.json();

        if (!cancelled && result.user) {
          setAuthUser({
            id: result.user.id,
            email: result.user.email,
            displayName: result.user.displayName ?? result.user.display_name ?? '',
            avatarUrl: result.user.avatarUrl ?? result.user.profile_picture ?? null,
          });
        }
      } catch {
        // Keep guest mode available if session restoration fails.
      }
    }

    // A stalled session check must leave the guest flow accessible.
    const release = window.setTimeout(() => setSessionCheck('compact'), 15000);
    void restoreSession().finally(() => {
      clearTimeout(release);
      if (!cancelled) setSessionCheck('done');
    });

    return () => {
      clearTimeout(release);
      cancelled = true;
    };
  }, []);

  // Detect whether to show the separate mobile landing page.
  const [isMobileLanding, setIsMobileLanding] = useState(
    () => window.matchMedia('(max-width: 767px)').matches,
  );

  const isStandaloneApp = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

  const [isInstalledPWA, setIsInstalledPWA] = useState(isStandaloneApp);

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)');

    const update = () => {
      setIsInstalledPWA(isStandaloneApp());
    };

    media.addEventListener('change', update);
    window.addEventListener('pageshow', update);

    return () => {
      media.removeEventListener('change', update);
      window.removeEventListener('pageshow', update);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');

    const update = () => {
      setIsMobileLanding(media.matches);
    };

    update();
    media.addEventListener('change', update);

    return () => {
      media.removeEventListener('change', update);
    };
  }, []);

  // screen owns the pre-room pages (null is the landing);
  // dialog is only the share overlay now.
  const [screen, setScreen] = useState<EntryMode | null>(() => readRoute().screen);
  const [dialog, setDialog] = useState<'share' | null>(null);
  const [code, setCode] = useState(() => readRoute().code);
  const [entryName, setName] = useState<string | null>(null);
  const name = entryName ?? (authUser?.displayName || identity.name);
  useEffect(() => {
    if (!screen) setName(null);
  }, [screen]);
  const [roomName, setRoomName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toastExiting, setToastExiting] = useState(false);
  const [toast, setToast] = useState<{ message: string; success: boolean; direct?: boolean } | null>(null);
  useRoomBack('app', !!authMode || !!dialog, () => {
    if (authMode) closeAuth();
    else setDialog(null);
  });
  const myPhoto = room?.participants.find((person) => person.id === identity.id)?.avatarUrl ?? null;
  useEffect(() => {
    if (import.meta.env.VITE_ADMIN_METRICS !== 'true' || !authUser?.id) return;
    let receipt: {visit:string; proof:string} | undefined;
    const ping = () => {
      if (!document.hidden) void fetch('/api/auth/presence', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(receipt ?? {}),
      }).catch(() => {});
    };
    let pending: number | undefined;
    const note = (value: {visit:string; proof:string}) => {
      receipt = value;
      window.clearTimeout(pending);
      pending = window.setTimeout(ping, 1200);
    };
    socket.on('activity:receipt', note);
    ping();
    const timer = window.setInterval(ping, 120000);
    document.addEventListener('visibilitychange', ping);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
      window.clearTimeout(pending);
      socket.off('activity:receipt', note);
    };
  }, [authUser?.id]);

  const accountPhoto = authUser?.avatarUrl || null;
  useEffect(() => {
    if (!room?.code || !connected || myPhoto === accountPhoto) return;
    // Re-publish after a reconnect and clear the shared photo on logout.
    void request('room:avatar', { avatarUrl: accountPhoto }).catch(() => {
      // People can still show initials when a photo is unavailable.
    });
  }, [room?.code, connected, myPhoto, accountPhoto]);
  const activeCode = useRef('');
  const identityRef = useRef(identity);
  const [lastRoom, setLastRoom] = useState<{name:string; code:string; identity:Identity; until:number}>();
  useEffect(() => {
    setLastRoom(undefined);
    if (room || screen || !connected || location.pathname !== '/') return;
    let saved;
    try { saved = readResume(); } catch { return; }
    if (!saved || (identity.name && identity.id !== saved.identity.id)) return;
    let cancelled = false;
    const check = async () => {
      const result = await request<{available:boolean; name:string}>('room:resume-check', saved).catch(() => null);
      if (!cancelled) setLastRoom(result?.available && saved.until > Date.now() ? {...saved, name:result.name} : undefined);
    };
    void check();
    const timer = window.setTimeout(() => { cancelled = true; setLastRoom(undefined); }, saved.until - Date.now());
    window.addEventListener('focus', check);
    return () => { cancelled = true; clearTimeout(timer); window.removeEventListener('focus', check); };
  }, [room?.code, screen, connected, identity]);

  async function returnToRoom() {
    if (!lastRoom || busy) return;
    setBusy(true);
    try {
      const result = await request<{available:boolean}>('room:resume-check', lastRoom);
      if (!result.available || Date.now() >= lastRoom.until) throw new Error('That room is no longer available.');
      rememberIdentity(lastRoom.identity);
      location.assign('/room/' + lastRoom.code);
    } catch (error) {
      setLastRoom(undefined);
      notify((error as Error).message);
      setBusy(false);
    }
  }
  // An installed app can be killed before the browser delivers pagehide.
  useEffect(() => {
    if (!isInstalledPWA || !room?.code || !connected) return;
    const checkpoint = () => {
      if (document.visibilityState === 'visible' && activeCode.current === room.code)
        saveResume(room.code, identity);
    };
    checkpoint();
    const timer = window.setInterval(checkpoint, 15_000);
    return () => window.clearInterval(timer);
  }, [isInstalledPWA, room?.code, connected, identity]);
  // Where the landing was scrolled when an entry page opened, so Back can
  // hand it back untouched.
  const scrollMemo = useRef(0);
  const previousScreen = useRef(screen);
  const notify = useCallback((message: string, kind?: 'success' | 'direct') => {
    setToastExiting(false);
    setToast({ message, success: kind === 'success', direct: kind === 'direct' });
  }, []);
  const [worldTarget, setWorldTarget] = useState<{section: string}>();
  useEffect(() => {
    if (room || pathCode()) return;
    const open = (kind: string) => {
      if (kind === 'requests') setWorldTarget({ section: 'Requests' });
      if (kind === 'direct' || kind === 'post')
        setWorldTarget({ section: kind === 'direct' ? 'Connections' : 'Discovery' });
    };
    const receive = ({data}: MessageEvent) => {
      if (data?.type === 'inflix-open') open(data.kind);
    };
    if (location.hash.startsWith('#alert-')) {
      open(location.hash.slice(7));
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    navigator.serviceWorker?.addEventListener('message', receive);
    return () => navigator.serviceWorker?.removeEventListener('message', receive);
  }, [room]);
  const worldUnread = useAlerts(authUser?.id ?? '', room?.code, identity.token, notify);
  const closeDialog = useCallback(() => {
    setDialog(null);
    setError('');
  }, []);
  const openEntry = useCallback((next: EntryMode) => {
    scrollMemo.current = window.scrollY;
    history.pushState({}, '', `/${next}`);
    setScreen(next);
    setError('');
    window.scrollTo(0, 0);
  }, []);
  const closeEntry = useCallback(() => {
    history.pushState({}, '', '/');
    setScreen(null);
    setError('');
  }, []);
  useEffect(() => {
    identityRef.current = identity;
  }, [identity]);
  // Returning to the landing from an entry page picks the scroll back up.
  // Fresh loads and anything involving a room keep their own behavior.
  useLayoutEffect(() => {
    const was = previousScreen.current;
    previousScreen.current = screen;
    if (was !== null && screen === null && !room) {
      window.scrollTo(0, scrollMemo.current);
    }
  }, [screen, room]);
  useEffect(() => {
    let generation = 0;
    let disposed = false;
    let restoring = false;

    const connect = async () => {
      if (disposed || restoring || !socket.connected) return;

      setReconnecting(false);
      const restore =
        activeCode.current || (pathCode() && identityRef.current.name ? pathCode() : '');

      if (!restore) {
        setConnected(true);
        return;
      }

      restoring = true;
      setConnected(false);
      setVerifyingRoom(false);

      const attemptGeneration = ++generation;
      const connectionId = socket.id;

      const valid = () =>
        !disposed &&
        generation === attemptGeneration &&
        socket.connected &&
        socket.id === connectionId &&
        (activeCode.current || pathCode()) === restore;

      try {
        for (let attempt = 0; valid(); attempt++) {
          try {
            const data = await request<{ room: Room; fresh?: boolean }>('room:join', {
              code: restore,
              identity: identityRef.current,
              call: callState,
            });

            if (!valid()) return;

            if (!activeCode.current && data.fresh && data.room.hostId !== identityRef.current.id) {
              setEntryNotice(joinedLabel(data.room));
              chime('join');
            }
            activeCode.current = restore;
            if (isStandaloneApp() || document.visibilityState !== 'visible')
              saveResume(restore, identityRef.current);
            else forgetResume(identityRef.current.id);
            setRoom(data.room);
            setScreen(null);
            setDialog(null);
            setConnected(true);
            return;
          } catch (e) {
            if (!valid()) return;

            const message = (e as Error).message;
            const temporary =
              /busy|took too long|too fast|temporarily unavailable|connecting to your room/i.test(message);

            if (temporary) {
              await new Promise(resolve =>
                setTimeout(resolve, Math.min(500 * 2 ** Math.min(attempt, 3), 4000))
              );
              continue;
            }

            forgetResume(identityRef.current.id);
            activeCode.current = '';
            setRoom(null);
            setScreen('join');
            setError(message);
            setConnected(true);
            return;
          }
        }
      } finally {
        if (generation === attemptGeneration) restoring = false;
      }
    };

    const disconnect = () => {
      generation++;
      restoring = false;
      setConnected(false);
      setVerifyingRoom(false);
    };

    const background = (event?: Event) => {
      if (event?.type !== 'pagehide' && !isStandaloneApp() && !matchMedia('(pointer: coarse)').matches) return;
      if (activeCode.current) saveResume(activeCode.current, identityRef.current);
    };
    let probe = 0;
    const recover = (event: Event) => {
      const ticket = ++probe;
      if (disposed) return;
      if (event.type === 'visibilitychange' && activeCode.current && socket.connected &&
          (navigator.maxTouchPoints > 0 || isStandaloneApp())) {
        socket.emit('room:background', document.hidden);
      }
      if (document.visibilityState !== 'visible') {
        if (event.type === 'visibilitychange') background();
        return;
      }
      if (activeCode.current && isStandaloneApp()) background();
      if (!navigator.onLine) return;
      // A scheduled reconnect may still be backing off after the phone wakes.
      if (!socket.connected) {
        socket.connect();
        return;
      }
      const roomCode = activeCode.current;
      if (!roomCode) return;
      if (event.type === 'online') setVerifyingRoom(true);
      const id = socket.id;
      // A suspended transport can appear connected until the next heartbeat.
      // Never reset a newer connection or one that received traffic in the meantime.
      const transport = socket.io.engine;
      let responsive = false;
      const received = () => { responsive = true; };
      transport.once('packet', received);
      socket.timeout(1800).emit('clock:ping', {}, (error: Error | null) => {
        transport.off('packet', received);
        if (!disposed && ticket === probe) setVerifyingRoom(false);
        if (!error && !disposed && ticket === probe && activeCode.current === roomCode &&
            document.visibilityState === 'visible' && !isStandaloneApp()) forgetResume(identityRef.current.id);
        if (!error || responsive || disposed || ticket !== probe || socket.id !== id ||
            !socket.connected || activeCode.current !== roomCode ||
            document.visibilityState !== 'visible' || !navigator.onLine) return;
        socket.disconnect().connect();
      });
    };

    // Live updates carry only the latest messages; keep the history received when joining.
    const state = (value: Room) => {
      if (activeCode.current !== value.code) return;

      setRoom((previous) => {
        if (
          activeCode.current !== value.code ||
          !previous ||
          previous.code !== value.code
        ) return previous;
        const known = new Set(value.messages.map((m) => m.id)),
          from = value.messages[0]?.at ?? Infinity;
        const earlier = previous.messages.filter((m) => !known.has(m.id) && m.at <= from);
        return { ...value, messages: [...earlier, ...value.messages] };
      });
    };
    // Play, pause, and seek arrive on their own, without the rest of the room.
    const reactions = ({code, id, reactions}: {code:string; id:string; reactions:Record<string,string>}) => {
      setRoom(previous => previous?.code === code ? {
        ...previous, messages: previous.messages.map(m => m.id === id ? {...m, reactions} : m),
      } : previous);
    };
    const played = ({ playback, currentId }: Pick<Room, 'playback' | 'currentId'>) =>
      setRoom((previous) =>
        previous &&
        activeCode.current === previous.code &&
        previous.currentId === currentId &&
        playback.updatedAt >= previous.playback.updatedAt
          ? { ...previous, playback }
          : previous,
      );
    const ended = ({ message }: { message: string }) => {
      generation++;
      restoring = false;
      // A replacement tab owns the shared recovery record now.
      if (message !== 'Your session was opened in another tab.') forgetResume(identityRef.current.id);
      activeCode.current = '';
      setRoom(null);
      setScreen(null);
      setDialog(null);
      history.pushState({}, '', '/');
      if (message === 'The host ended this watch party. See you next time!') {
        if (!hosting.current) notify(message);
        chime('ended');
      } else notify(message);
    };
    const retrying = () => setReconnecting(true);
    const stopRetry = () => setReconnecting(false);
    socket.io.on('reconnect_attempt', retrying);
    socket.io.on('reconnect_failed', stopRetry);
    socket.on('connect', connect);
    socket.on('disconnect', disconnect);
    socket.on('room:state', state);
    socket.on('chat:reactions', reactions);
    socket.on('playback:state', played);
    socket.on('room:ended', ended);
    document.addEventListener('visibilitychange', recover);
    document.addEventListener('freeze', background);
    window.addEventListener('pagehide', background);
    window.addEventListener('pageshow', recover);
    window.addEventListener('online', recover);
    socket.connect();
    return () => {
      disposed = true;
      generation++;
      document.removeEventListener('visibilitychange', recover);
      document.removeEventListener('freeze', background);
      window.removeEventListener('pagehide', background);
      window.removeEventListener('pageshow', recover);
      window.removeEventListener('online', recover);
      socket.io.off('reconnect_attempt', retrying);
      socket.io.off('reconnect_failed', stopRetry);
      socket.off('connect', connect);
      socket.off('disconnect', disconnect);
      socket.off('room:state', state);
    socket.off('chat:reactions', reactions);
      socket.off('playback:state', played);
      socket.off('room:ended', ended);
      socket.disconnect();
    };
  }, [notify]);
  useEffect(() => {
    if (!toast) return;
    const duration = toast.direct ? 3600 : 4500;
    const exit = setTimeout(() => setToastExiting(true), duration - 320);
    const timer = setTimeout(() => setToast(null), duration);
    return () => { clearTimeout(exit); clearTimeout(timer); };
  }, [toast]);
  useEffect(() => {
    document.documentElement.dataset.theme = room ? 'dark' : 'light';
    document.title = room
      ? `${room.name} · INFLIX`
      : screen === 'create'
        ? 'Create a room · INFLIX'
        : screen === 'join'
          ? 'Join a room · INFLIX'
          : 'INFLIX | Find People to Watch Movies With & Make Friends';
  }, [room?.name, !!room, screen]);
  useEffect(() => {
    const pop = () => {
      // Back never drops anyone out of a room (stopping the movie and the call): dismiss the top layer first.
      if (activeCode.current) {
        history.pushState({ guard: true }, '', `/room/${activeCode.current}`);
        handleRoomBack();
        return;
      }
      const next = readRoute();
      if (next.code) setCode(next.code);
      setScreen(next.screen);
      setDialog(null);
      setError('');
      if (next.screen) window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);
  // A spare history entry in the room, so Back lands on it (and asks) instead of leaving the site.
  useEffect(() => {
    if (room?.code && !history.state?.guard) history.pushState({ guard: true }, '', location.href);
  }, [room?.code]);
  async function enter(mode: EntryMode, event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const user = { ...identity, name: name.trim() };
      const result = await request<{ room: Room; receipt?: unknown; fresh?: boolean }>(
        mode === 'create' ? 'room:create' : 'room:join',
        {
          identity: user,
          account: mode === 'create' ? authUser?.id : undefined,
          name: roomName.trim() || 'The Afterhours',
          code: code.toUpperCase().trim(),
        },
      );
      rememberIdentity(user);
      identityRef.current = user;
      setIdentity(user);
      activeCode.current = result.room.code;
      setRoom(result.room);
      if (mode === 'create') {
        setEntryNotice('Your room is ready');
        chime('created');
        if (authUser && result.receipt) void announceParty(authUser.id, result.receipt);
      } else if (result.fresh !== false && result.room.hostId !== user.id) {
        setEntryNotice(joinedLabel(result.room));
        chime('join');
      }
      setScreen(null);
      history.pushState({}, '', `/room/${result.room.code}`);
      closeDialog();
      window.scrollTo(0, 0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function switchRoom(raw: string) {
    const destination = raw.match(/^https?:\/\/[^/]+\/room\/([A-Z2-9]{6})(?:[/?#].*)?$/i)?.[1]?.toUpperCase() || raw.toUpperCase();
    if (!/^[A-Z2-9]{6}$/.test(destination)) throw new Error('Enter a six-character room code or invite link.');
    const source = activeCode.current;
    if (destination === source) throw new Error('You’re already in this room.');
    rememberIdentity(identityRef.current);
    await switchMembership(destination, identityRef.current, () => activeCode.current === source);
    activeCode.current = '';
    forgetResume(identityRef.current.id);
    location.replace('/room/' + destination);
  }

  async function leave() {
    forgetResume(identityRef.current.id);
    activeCode.current = '';
    setRoom(null);
    setScreen(null);
    history.pushState({}, '', '/');

    try {
      await request('room:leave');
    } catch {
      socket.disconnect();
      socket.connect();
    }
  }

  async function logoutAccount() {
    const response = await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    });

    if (!response.ok) {
      throw new Error('Could not log out. Please try again.');
    }

    forgetResume(identityRef.current.id);
    setAuthUser(null);
    notify('You have been logged out.', 'success');
  }

  async function syncRoomName(name: string) {
    if (!activeCode.current) return;
    const user = { ...identityRef.current, name };
    identityRef.current = user;
    setIdentity(user);
    rememberIdentity(user);
    await request('room:rename', { name });
  }
  async function updateAccountName(name: string) {
    const codeAtSave = activeCode.current;
    const cleanName = name.trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!cleanName) {
      throw new Error("Name can't be empty.");
    }
    const response = await fetch('/api/auth/display-name', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: cleanName }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message =
        (typeof result.error === 'string' && result.error) ||
        (typeof result.error?.message === 'string' && result.error.message) ||
        (typeof result.message === 'string' && result.message) ||
        'Could not update your name.';
      throw new Error(message);
    }
    if (!result.user) {
      throw new Error('The server did not return the updated account.');
    }
    setAuthUser((current) =>
      current
        ? {
            ...current,
            displayName: result.user.displayName ?? result.user.display_name ?? cleanName,
            avatarUrl:
              result.user.avatarUrl ?? result.user.profile_picture ?? current.avatarUrl ?? null,
          }
        : current,
    );
    if (codeAtSave === activeCode.current) {
      try {
        await syncRoomName(result.user.displayName ?? cleanName);
      } catch {
        throw new Error('Account name saved. Reconnect to update your name in People.');
      }
    }
    notify('Your account name has been updated.', 'success');
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify(`${label} copied. Send it to your favorite people!`, 'success');
    } catch {
      notify('Copy is unavailable. Select the link or code to copy it.');
    }
  }
  return (
    <>
      {offline || reconnecting || (room && verifyingRoom) || (!connected && room) ? (
        <ConnectionScreen message={offline ? 'Connection lost. Reconnecting…' : 'Getting you back in…'} />
      ) : busy || (!connected && pathCode() && identityRef.current.name) ? (
        <Loading mode="screen" network message={screen === 'create' ? 'Creating your room…' : 'Joining the room…'} />
      ) : sessionCheck !== 'done' ? (
        <Loading mode={sessionCheck === 'pending' ? 'screen' : 'compact'} network message="Getting things ready…" />
      ) : null}
      {room ? (
        <Suspense
          fallback={<Loading mode="screen" network message="Setting the scene…" />}
        >
          <WatchRoom
            entryNotice={entryNotice}
            worldUnread={worldUnread}
            onAuth={setAuthMode}
            authOpen={!!authMode}
            room={room}
            identity={identity}
            connected={connected}
            onShare={() => setDialog('share')}
            onLeave={leave}
            onSwitch={switchRoom}
            notify={notify}
            authUser={authUser}
            onAccountLogout={logoutAccount}
            onAccountNameChange={updateAccountName}
          />
        </Suspense>
      ) : (
        <>
          {/* The landing stays mounted underneath an entry page, so its scroll
              and state survive the round trip; it is only hidden, never gone. */}
          <div hidden={screen !== null}>
            {lastRoom && !authMode && !worldTarget && <button type="button" className="return-room" disabled={busy} onClick={returnToRoom}>
              ↩ Return to {lastRoom.name}
            </button>}
            {isMobileLanding ? (
              isInstalledPWA ? (
                <MobileHome
                  onCreate={() => openEntry('create')}
                  onJoin={() => openEntry('join')}
                  onSignIn={openAuth}
                  authUser={authUser}
                  onAccountLogout={logoutAccount}
                />
              ) : (
                <MobileLanding
                  onCreate={() => openEntry('create')}
                  onJoin={() => openEntry('join')}
                  onLogin={openAuth}
                  onSignUp={openAuth}
                  authUser={authUser}
                  onAccountLogout={logoutAccount}
                />
              )
            ) : (
              <Landing
                onCreate={() => openEntry('create')}
                onJoin={() => openEntry('join')}
                onSignIn={openAuth}
                user={authUser}
              />
            )}
          </div>
          {worldTarget && sessionCheck === 'done' && (
            <Suspense fallback={<Loading mode="screen" message="Opening INFLIX World" />}>
              <WorldAlert key={authUser?.id} accountId={authUser?.id} unread={worldUnread}
                alertTarget={worldTarget} authOpen={!!authMode} signIn={openAuth}
                close={() => setWorldTarget(undefined)} />
            </Suspense>
          )}
          {screen === null && !worldTarget && <FeedbackWidget />}
          {screen && (
            <EntryScreen
              mode={screen}
              name={name}
              roomName={roomName}
              code={code}
              busy={busy}
              error={error}
              connected={connected}
              onName={setName}
              onRoomName={setRoomName}
              onCode={setCode}
              onSubmit={(event) => enter(screen, event)}
              onSwitch={() => openEntry(screen === 'create' ? 'join' : 'create')}
              onBack={closeEntry}
            />
          )}
          {screen && <SiteFooter mobile={isMobileLanding} />}
        </>
      )}
      {dialog === 'share' && room && (
        <Modal
          title={room.locked ? 'Room locked' : 'Better with your people.'}
          subtitle={
            room.locked
              ? room.hostId === identity.id
                ? 'Unlock the room in Settings to invite new guests. Returning guests can still join.'
                : 'Only returning guests can join. Ask the host to unlock the room to invite someone new.'
              : 'Send an invite. Save them a seat.'
          }
          onClose={closeDialog}
          className="share-modal"
          showSymbol={false}
        >
          {!room.locked && (
            <>
              <div className="share-code">
                <span>YOUR ROOM CODE</span>
                <strong>{room.code}</strong>
                <button className="button secondary" onClick={() => copy(room.code, 'Room code')}>
                  <Copy size={16} />
                  Copy code
                </button>
              </div>
              <label>
                Or share the link
                <div className="input-action">
                  <input readOnly value={`${location.origin}/room/${room.code}`} />
                  <button
                    className="icon-button"
                    aria-label="Copy invitation link"
                    onClick={() => copy(`${location.origin}/room/${room.code}`, 'Invite link')}
                  >
                    <Link2 size={19} />
                  </button>
                </div>
              </label>
              {typeof navigator.share === 'function' && (
                <button
                  className="button primary wide"
                  onClick={() =>
                    navigator
                      .share({
                        title: `Join ${room.name} on inflix`,
                        url: `${location.origin}/room/${room.code}`,
                      })
                      .catch(() => {})
                  }
                >
                  <Users size={17} />
                  Share invitation
                </button>
              )}
              <div className="modal-footnote">
                <Check size={14} />
                Your friends won’t need an account either.
              </div>
            </>
          )}
        </Modal>
      )}
      {toast && (
        <div data-exiting={toastExiting || undefined} className={toast.direct ? 'toast direct-notice' : 'toast'} role="status">
          {toast.direct ? <MessageCircle size={15} /> : toast.success ? (
            <svg className="toast-confirm" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="1" y="1" width="22" height="22" rx="8" fill="#ed233f" />
              <path d="M6.4 12.5 10 16.1Q10.4 16.5 10.8 16L17.9 7.8"
                pathLength="1" fill="none" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
          ) : <Info className="toast-info" size={18} />}
          <span>{toast.message}</span>
        </div>
      )}

      {authMode && (
        <AuthScreen
          initialMode={authMode}
          onClose={closeAuth}
          onAuthenticated={(user) => {
            setAuthUser(user);
            if (user.displayName) {
              void syncRoomName(user.displayName).catch(() =>
                notify('Reconnect to update your name in People.'),
              );
            }
            setAuthMode(null);
            notify(`Welcome, ${user.displayName || user.email}`, 'success');
          }}
        />
      )}
    </>
  );
}
