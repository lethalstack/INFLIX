import FeedbackWidget from './FeedbackWidget';
import { useTabSwipe } from './useTabSwipe';
import { ConnectIcons } from './ConnectIcons';

import { ProviderMark, YouTubePanel, YouTubeTabs, type DiscoveryTab, providers, type ProviderSession } from './YouTubePanel';
import MessageReactions from './MessageReactions';
import SwitchRoom from './SwitchRoom';
import { QueueThumbnail, useQueueThumbnails } from './QueueThumbnail';
import { ButtonLoading } from './Loading';
import { Skeleton } from './Skeleton';
import RoomAppearance from './RoomAppearance';
import { useRoomBack } from './useRoomBack';
import "./WatchRoom.css";
import { WorldCache } from './world/WorldCache';
import WorldPanel from './world/WorldEntry';
import WorldButton from './world/WorldButton';
import { useCallback, useMemo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  ChevronRight,
  ChevronUp,
  Copy,
  Crown,
  Film,
  Link2,
  Webhook,
  ListMusic,
  PanelLeft,
  ListPlus,
  LogIn,
  LogOut,
  PhoneOff,
  MessagesSquare,
  Mic,
  MicOff,
  LockKeyhole,
  ChevronDown,
  Orbit,
  Music2,
  Upload,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  Smile,
  User,
  UserPlus,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { Brand, Modal } from './components';
import { colorFor, generateUUID, request } from './lib';
import { deliverChat } from './chatDelivery';
import type { Identity, Message, Room } from './types';
import Player from './Player';
import { ScreenStage, useScreenShare } from './ScreenShare';
import FullscreenChat from './FullscreenChat';
import { AlertButton, askNotifications, chime, roomPushActive } from './Alerts';
import NoticeStack, { systemNotify, type Notice } from './Notices';
import PersonTile, { ProfilePhoto } from './PersonTile';
import { useCall } from './useCall';
import { useWakeLock } from './useWakeLock';
import { youtubeId, youtubeTitle } from './youtube';
import { embedFor, isSyncedEmbed } from './embeds';
import { fileKind, fileTitle } from './uploads';
import { beginLocalAddition, chooseLocal, localUrl } from './localFiles';
import { quickReactions, extraReactions } from './ReactionBurst';
import InstallPill from './InstallPill';

const panels = [
  { id: 'chat', icon: MessagesSquare, label: 'Chat' },
  { id: 'video', icon: Video, label: 'Video' },
  { id: 'people', icon: Users, label: 'People' },
] as const;

const dockPanels = [{ id: 'queue', icon: Webhook, label: 'Watch' }, ...panels] as const;
type PanelId = (typeof dockPanels)[number]['id'];
const PANEL_ORDER = panels.map(p => p.id);

// Longer than the panel's slide (see --rm-dur in styles.css), so its content stays put until
// the panel has finished leaving.
const PANEL_EXIT_MS = 450;

// A direct link to a song gets the music screen; anything else is treated as a video.
function guessKind(link: string): 'video' | 'audio' {
  try {
    return /\.(mp3|m4a|aac|wav|flac|oga|opus)$/i.test(new URL(link).pathname) ? 'audio' : 'video';
  } catch {
    return 'video';
  }
}

function QueueFrame({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const src = /^https?:\/\/[^?#]+\.(mp4|webm|mov|m4v|ogv)(?:[?#]|$)/i.test(url) ? url : null;

  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !src) return;
    // Decode one frame only for visible rows. Never seek the room's player.
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    let timer: number;
    function release() {
      window.clearTimeout(timer);
      video.onloadedmetadata = video.onseeked = video.onerror = null;
      video.removeAttribute('src');
      video.load();
    }
    video.onloadedmetadata = () => {
      if (!video.videoWidth || !Number.isFinite(video.duration)) return release();
      video.currentTime = Math.min(1, video.duration * 0.15);
    };
    video.onseeked = () => {
      const scale = Math.max(surface.width / video.videoWidth, surface.height / video.videoHeight);
      const w = video.videoWidth * scale, h = video.videoHeight * scale;
      surface.getContext('2d')?.drawImage(video, (surface.width - w) / 2, (surface.height - h) / 2, w, h);
      release();
    };
    video.onerror = release;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      timer = window.setTimeout(release, 10000);
      video.src = src;
    });
    observer.observe(surface);
    return () => {
      observer.disconnect();
      release();
    };
  }, [src]);

  return src ? <canvas key={src} ref={canvas} width={168} height={94} aria-hidden="true" /> : null;
}

type AccountUser = {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string | null;
};

const homeUrl = 'https://www.inflix.live/';

function SidebarShare() {
  const preview = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(''), 3000);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function shareHome() {
    const data = { title: 'INFLIX', text: 'Watch together on INFLIX. No sign-up needed.', url: homeUrl };
    if (navigator.share) {
      try {
        await navigator.share(data);
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(homeUrl);
      setStatus('Link copied');
    } catch {
      setStatus('Use the QR code to share.');
    }
  }

  return (
    <footer className="sidebar-share" onClick={event => event.stopPropagation()}>
      <div className="share-invite">
        <strong>Movie night, miles apart.</strong>
        <p>Invite friends and family to watch together<span> and laugh at the same moments</span>.</p>
        <p role="status">{status || 'No sign-up needed.'}</p>
      </div>
      <div className="share-action">
        <button className="share-home" onClick={shareHome}>
          <Share2 aria-hidden="true" /> Share INFLIX
        </button>
        <FeedbackWidget inline sidebar />
      </div>
      <button className="share-code" aria-label="Enlarge INFLIX QR code" aria-haspopup="dialog"
        onClick={() => preview.current?.showModal()}>
        <img src="/inflix-qr.svg" alt="" />
      </button>
      <p className="share-tagline">Made for absolute entertainment.</p>
      <dialog ref={preview} className="share-preview" aria-label="Scan to open INFLIX"
        onClick={e => { if (e.target === e.currentTarget) preview.current?.close(); }}>
        <button type="button" aria-label="Close QR code" onClick={() => preview.current?.close()}>
          <strong>Scan to open INFLIX</strong>
          <img src="/inflix-qr.svg" alt="QR code for the INFLIX homepage" />
        </button>
      </dialog>
    </footer>
  );
}

export default function WatchRoom({
  entryNotice,
  worldUnread,
  room,
  identity,
  connected,
  authUser,
  onAuth,
  authOpen,
  onAccountLogout,
  onAccountNameChange,
  onShare,
  onLeave,
  onSwitch,
  notify,
}: {
  entryNotice: string;
  worldUnread: import('./world/UnreadBadge').WorldCounts;
  room: Room;
  identity: Identity;
  connected: boolean;
  onShare: () => void;
  onLeave: () => Promise<void>;
  onSwitch: (code:string) => Promise<void>;
  notify: (message: string, kind?: 'success') => void;
  authUser: AccountUser | null;
  onAuth: (mode: 'login' | 'signup') => void;
  authOpen: boolean;
  onAccountLogout: () => Promise<void>;
  onAccountNameChange: (name: string) => Promise<void>;
}) {
  const isHost = room.hostId === identity.id;
  const canControl = connected && (isHost || room.everyoneControls);
  const canAdd = canControl || (connected && (room.queueAccess ?? []).includes(identity.id));
  const [panel, setPanel] = useState<PanelId | null>(null);

  const worldCache = useMemo(() => new WorldCache(), [room.code, authUser?.id]);
  const [worldPhase, setWorldPhase] = useState<'closed' | 'open' | 'closing'>('closed');
  const [alertTarget, setAlertTarget] = useState<{ section: string }>();
  useEffect(() => {
    const openAlert = (kind: string) => {
      if (kind === 'room') {
        setWorldPhase('closed');
        setPanel('chat');
      } else if (kind === 'post' || kind === 'direct') {
        setPanel(null);
        setAlertTarget({ section: kind === 'post' ? 'Discovery' : 'Connections' });
        setWorldPhase('open');
      }
    };
    const receive = ({ data }: MessageEvent) => {
      if (data?.type === 'inflix-open') openAlert(data.kind);
    };
    navigator.serviceWorker?.addEventListener('message', receive);
    if (location.hash.startsWith('#alert-')) {
      openAlert(location.hash.slice(7));
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    return () => navigator.serviceWorker?.removeEventListener('message', receive);
  }, []);
  const worldOpen = worldPhase === 'open';
  const worldVisible = worldPhase !== 'closed';
  const finishWorldExit = useCallback(() => {
    setAlertTarget(undefined);
    setWorldPhase(phase => phase === 'closing' ? 'closed' : phase);
  }, []);
  const worldButton = useRef<HTMLButtonElement>(null);

  function toggleWorld() {
    if (!worldOpen && matchMedia('(max-width: 640px)').matches) setPanel(null);
    setWorldPhase(worldOpen ? 'closing' : 'open');
  }

  // The phone drawer and World both need the full space beneath the header.
  useEffect(() => {
    if (!panel || !worldOpen) return;
    const phone = matchMedia('(max-width: 640px)');
    const reconcile = () => { if (phone.matches) setWorldPhase('closing'); };
    reconcile();
    phone.addEventListener('change', reconcile);
    return () => phone.removeEventListener('change', reconcile);
  }, [panel, worldOpen]);

  // Track the mobile keyboard independently from the room grid. The room uses
  // 100svh so the player remains stationary; only the drawer becomes an overlay.
  useEffect(() => {
    const root = document.querySelector<HTMLElement>('.watch-app');
    if (!root) return;

    const updateKeyboardLayout = () => {
      if (!window.matchMedia('(max-width: 640px)').matches) {
        root.classList.remove('keyboard-open');
        root.style.removeProperty('--keyboard-panel-top');
        root.style.removeProperty('--keyboard-inset');
        return;
      }

      const stage = root.querySelector<HTMLElement>('.watch-stage');
      const stageRect = stage?.getBoundingClientRect();
      const viewport = window.visualViewport;
      const visibleBottom = viewport
        ? viewport.offsetTop + viewport.height
        : window.innerHeight;
      const stableBottom = root.getBoundingClientRect().bottom;
      const keyboardInset = Math.max(0, Math.round(stableBottom - visibleBottom));
      const keyboardOpen = keyboardInset > 120;

      root.classList.toggle('keyboard-open', keyboardOpen);
      if (keyboardOpen && stageRect) {
        root.style.setProperty('--keyboard-panel-top', `${Math.round(stageRect.bottom + 12)}px`);
        root.style.setProperty('--keyboard-inset', `${keyboardInset}px`);
      } else {
        root.style.setProperty('--keyboard-inset', '0px');
      }
    };

    let frame = 0;
    const scheduleUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateKeyboardLayout);
    };

    updateKeyboardLayout();
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('focusin', scheduleUpdate);
    window.addEventListener('focusout', scheduleUpdate);
    window.visualViewport?.addEventListener('resize', scheduleUpdate);
    window.visualViewport?.addEventListener('scroll', scheduleUpdate);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('focusin', scheduleUpdate);
      window.removeEventListener('focusout', scheduleUpdate);
      window.visualViewport?.removeEventListener('resize', scheduleUpdate);
      window.visualViewport?.removeEventListener('scroll', scheduleUpdate);
      root.classList.remove('keyboard-open');
      root.style.removeProperty('--keyboard-panel-top');
      root.style.removeProperty('--keyboard-inset');
    };
  }, []);
  // Which panel's content is on screen: the open one or, while the drawer slides away, the one
  // that was just closed. It is released shortly after, so a closed panel costs nothing.
  const [lastPanel, setLastPanel] = useState<PanelId | null>(null);
  const view = panel ?? lastPanel;
  // A closed drawer can't be tabbed into. Set directly, since React 18 ignores an `inert` prop.
  const drawerRef = useRef<HTMLElement>(null);
  // Per viewer only. Never send a poster to the room or load one before consent.
  useQueueThumbnails(room.playlist, identity.id);
  const [bufferLabel, setBufferLabel] = useState('');

  const providerSessions = useMemo(() => new Map(providers.map(name =>
    [name, { term: '', query: '', top: 0 } as ProviderSession])), [room.code, identity.id]);
  const [corner, setCorner] = useState<Exclude<DiscoveryTab, false>>('Twitch');
  const watchTabs = useMemo(() => ['YouTube', 'Dailymotion', corner] as const, [corner]);
  const exploreOrder = useMemo<DiscoveryTab[]>(() => [false, ...watchTabs], [watchTabs]);
  const [discover, setDiscover] = useState<DiscoveryTab>(false);
  const [autoplay, setAutoplay] = useState(false);
  useEffect(() => { setAutoplay(false); }, [room.code, isHost]);
  const queueList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    drawerRef.current?.toggleAttribute('inert', !panel);
  }, [panel]);
  useEffect(() => {
    if (panel) {
      setLastPanel(panel);
      return;
    }
    const timer = setTimeout(() => setLastPanel(null), PANEL_EXIT_MS);
    return () => clearTimeout(timer);
  }, [panel]);
  const [modal, setModal] = useState<'media' | 'settings' | 'leave' | 'close' | null>(null);
  const [mediaTab, setMediaTab] = useState<'link' | 'local'>('local');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaUrl, setMediaUrl] = useState('');
  const [draft, setDraft] = useState('');
  const [outgoing, setOutgoing] = useState<
    {
      roomCode: string;
      message: Message;
      failed?: boolean;
    }[]
  >([]);

  const chatMounted = useRef(false);
  const activeChatDeliveries = useRef(new Set<string>());

  const chatContext = useRef({
    roomCode: room.code,
    personId: identity.id,
    connected,
    messages: room.messages,
    generation: 0,
  });

  useLayoutEffect(() => {
    const previous = chatContext.current;

    const changed =
      previous.roomCode !== room.code ||
      previous.personId !== identity.id;

    chatContext.current = {
      roomCode: room.code,
      personId: identity.id,
      connected,
      messages: room.messages,
      generation: previous.generation + (changed ? 1 : 0),
    };
  }, [room.code, identity.id, connected, room.messages]);

  useLayoutEffect(() => {
    chatMounted.current = true;

    return () => {
      chatMounted.current = false;
      chatContext.current.generation++;
    };
  }, []);

  const confirmedIds = new Set(room.messages.map(message => message.id));

  const failedChatIds = new Set(
    outgoing
      .filter(item =>
        item.failed &&
        item.roomCode === room.code &&
        item.message.personId === identity.id &&
        !confirmedIds.has(item.message.id)
      )
      .map(item => item.message.id)
  );

  const visibleMessages = [
    ...room.messages,
    ...outgoing
      .filter(item =>
        item.roomCode === room.code &&
        item.message.personId === identity.id &&
        !confirmedIds.has(item.message.id)
      )
      .map(item => item.message),
  ];

  useEffect(() => {
    const confirmed = new Set(room.messages.map(message => message.id));

    setOutgoing(previous => {
      const remaining = previous.filter(item =>
        item.roomCode === room.code &&
        item.message.personId === identity.id &&
        !confirmed.has(item.message.id)
      );

      return remaining.length === previous.length
        ? previous
        : remaining;
    });
  }, [room.code, room.messages, identity.id]);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const accountButtonRef = useRef<HTMLButtonElement>(null);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  const [picker, setPicker] = useState<'closed' | 'quick' | 'expanded'>('closed');
  useEffect(() => { setPicker('closed'); }, [panel]);
  const [speakers, setSpeakers] = useState(true);
  const isYouTubeLink = !!youtubeId(mediaUrl.trim());
  // Plays in the site's own embedded player.
  const linkEmbed = embedFor(mediaUrl.trim());
  const isEmbedLink = isYouTubeLink || !!linkEmbed;
  // Shown in the room, but its player can't be controlled from outside, so it isn't synced.
  const unsyncedEmbed = !!linkEmbed && !isSyncedEmbed(linkEmbed);
  const unsupported = /xvideos|sunporno|redtube|pornhub|xnxx|xhamster/i.test(mediaUrl);
  useEffect(() => {
    const url = mediaUrl.trim();
    if (!youtubeId(url)) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      youtubeTitle(url, controller.signal)
        .then((title) => {
          if (title) setMediaTitle((current) => current || title);
        })
        .catch(() => {
          /* the viewer can type a title themselves */
        });
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [mediaUrl]);
  const chatList = useRef<HTMLDivElement>(null);
  const lastAudioHint = useRef(-Infinity);
  const onAudioBlocked = useCallback(() => {
    if (performance.now() - lastAudioHint.current < 15000) return;
    lastAudioHint.current = performance.now();
    notify('Tap anywhere to hear the call.');
  }, [notify]);
  const call = useCall(identity.id, room.participants, notify, connected);
  const screen = useScreenShare(room, identity.id, notify);
  const allowRequests = room.screenRequests === true;
  const applicant = isHost && allowRequests && room.participants.find(p =>
    p.online && p.id !== identity.id && p.screenPermission === 'pending');

  const decide = (choice: string, id?: string) =>
    action('screen:permission', { action: choice, id });
  const joinCall = () => {
    askNotifications();
    void call.toggleMic();
  };
  const joinCallRef = useRef(joinCall);
  joinCallRef.current = joinCall;
  // Pop-ups for a new message while the chat is out of sight, and for friends on the call.
  const [notices, setNotices] = useState<Notice[]>([]);
  const requestId = applicant ? applicant.id : null;
  const requestName = applicant ? applicant.name : '';
  useEffect(() => {
    if (requestId) systemNotify('Screen sharing request', requestName + ' wants to share their screen.', 'screen-' + requestId);
  }, [requestId, requestName]);
  const roomNotices: Notice[] = applicant ? [{
    id: 'screen-' + applicant.id,
    kind: 'screen',
    title: applicant.name,
    text: 'Wants to share their screen',
    decide: allow => decide(allow ? 'allow' : 'decline', applicant.id),
  }, ...notices] : notices;
  const noticeTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const dismiss = useCallback((id: string, swiped = false) => {
    clearTimeout(noticeTimers.current.get(id));
    const remove = () => {
      noticeTimers.current.delete(id);
      setNotices(shown => shown.filter(n => n.id !== id));
    };
    if (!swiped && (id.startsWith('chat-') || id === 'call') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setNotices(shown => shown.map(n => n.id === id ? { ...n, exiting: true } : n));
      noticeTimers.current.set(id, setTimeout(remove, 320));
    } else remove();
  }, []);
  const [compactNotices, setCompactNotices] = useState(() => matchMedia('(max-width: 1023.98px)').matches);
  useEffect(() => {
    const layout = matchMedia('(max-width: 1023.98px)');
    const update = () => setCompactNotices(layout.matches);
    layout.addEventListener('change', update);
    return () => layout.removeEventListener('change', update);
  }, []);
  const arrivals = !compactNotices && <NoticeStack notices={roomNotices.filter(n => n.kind === 'join' || n.kind === 'leave' || n.kind === 'created')} dismiss={dismiss} />;
  const pushNotice = useCallback(
    (notice: Notice, ms: number) => {
      // Give incoming activity the creation pill's slot immediately.
      setNotices((shown) => [
        ...shown.filter((n) => n.id !== notice.id && n.kind !== 'created'), notice,
      ].slice(-3));
      clearTimeout(noticeTimers.current.get(notice.id));
      noticeTimers.current.set(
        notice.id,
        setTimeout(() => dismiss(notice.id), ms),
      );
    },
    [dismiss],
  );
  useEffect(() => {
    if (entryNotice) pushNotice({ id: 'created', kind: 'created', title: entryNotice, text: '' }, 2800);
  }, [entryNotice, pushNotice]);
  useEffect(() => {
    const timers = noticeTimers.current;
    return () => timers.forEach(clearTimeout);
  }, []);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    if (screen.owner) setFullscreen(false);
  }, [screen.owner]);
  const chatVisible = !fullscreen && panel === 'chat';
  const chatVisibleRef = useRef(chatVisible);
  chatVisibleRef.current = chatVisible;
  const [unread, setUnread] = useState(0);
  const openChat = useCallback(() => setPanel('chat'), []);
  useEffect(() => {
    if (!chatVisible) return;
    setUnread(0);
    setNotices((shown) => shown.filter((n) => n.kind !== 'chat'));
  }, [chatVisible]);
  const knownMessages = useRef<Set<string> | null>(null);
  useEffect(() => {
    const known = knownMessages.current;
    knownMessages.current = new Set(room.messages.map((m) => m.id));
    // The messages already there on arriving are history, not news.
    if (!known) return;
    const fresh = room.messages.filter(
      (m) => !known.has(m.id) && !m.system && m.personId !== identity.id,
    );
    for (const message of fresh) {
      if (!roomPushActive()) systemNotify(message.name, message.text, 'inflix-chat');
      if (!chatVisibleRef.current && Date.now() - message.at < 15000) chime('room');
      if (chatVisibleRef.current) continue;
      setUnread((count) => count + 1);
      pushNotice(
        {
          id: `chat-${message.id}`,
          kind: 'chat',
          title: message.name,
          text: message.text,
          open: openChat,
        },
        6000,
      );
    }
  }, [room.messages, identity.id, pushNotice, openChat]);
  // Retained participants can reconnect without appearing as new arrivals.
  const previousMembers = useRef(new Map(room.participants.map(p => [p.id, p.name])));
  useEffect(() => {
    for (const person of room.participants) {
      if (person.id === identity.id || previousMembers.current.has(person.id) || !person.online) continue;
      chime('join');
      pushNotice({ id: 'join-' + person.id, kind: 'join', title: person.name, text: 'joined' }, 3800);
    }
    const next = new Map(room.participants.map(p => [p.id, p.name]));
    for (const [id, name] of previousMembers.current) {
      if (id === identity.id || next.has(id)) continue;
      chime('leave');
      pushNotice({ id: 'leave-' + id, kind: 'leave', title: name, text: 'left' }, 3800);
    }
    previousMembers.current = next;
  }, [room.participants, identity.id, pushNotice]);
  const callerIds = room.participants
    .filter((p) => p.inCall && p.id !== identity.id)
    .map((p) => p.id + (p.online ? '+' : '-'))
    .join();
  const knownCallers = useRef<Set<string> | null>(null);
  useEffect(() => {
    const callers = room.participants.filter((p) => p.inCall && p.online && p.id !== identity.id);
    const known = knownCallers.current;
    // Preserve known callers through a brief signaling outage. Only a new
    // call invitation should ring, never a mute, camera change or reconnect.
    knownCallers.current = new Set(room.participants
      .filter(p => p.id !== identity.id && p.inCall && (p.online || known?.has(p.id)))
      .map(p => p.id));
    // On arriving, it's who is already on the call; after that, whoever joins it.
    const joined = known ? callers.filter((p) => !known.has(p.id)) : callers;
    if (!joined.length) return;
    const names =
      joined.length === 1
        ? joined[0].name
        : joined.length === 2
          ? `${joined[0].name} and ${joined[1].name}`
          : `${joined[0].name} and ${joined.length - 1} others`;
    const title = known
      ? `${names} joined the call`
      : `${names} ${joined.length === 1 ? 'is' : 'are'} on the call`;
    const text = call.inCall ? 'Say hello!' : 'Join to talk while you watch.';
    if (!call.inCall) chime('call');
    systemNotify(title, text, 'inflix-call');
    pushNotice(
      {
        id: 'call',
        kind: 'call',
        title,
        text,
        action: call.inCall ? undefined : { label: 'Join', run: () => joinCallRef.current() },
      },
      9000,
    );
    // Only who is on the call matters here, not everything else about each person.
  }, [callerIds]);
  // Once they're on the call themselves, there's nothing to join.
  useEffect(() => {
    if (call.inCall) setNotices((shown) => shown.filter((n) => n.kind !== 'call' || !n.action));
  }, [call.inCall]);
  useWakeLock(!!screen.owner || (!!room.currentId && room.playback.playing) || call.inCall);
  const closeModal = useCallback(() => {
    setModal(null);
    setFormError('');
  }, []);
  // Use the snapshot clock so a viewer with a skewed device clock sees the same grace period.
  const clockDelta = useMemo(() => room.serverTime - Date.now(), [room.serverTime]);
  const [, refreshPresence] = useState(0);
  const presenceNow = Date.now() + clockDelta;
  const nextExpiry = Math.min(...room.participants.map(p =>
    !p.online && p.watchingUntil && p.watchingUntil > presenceNow ? p.watchingUntil : Infinity));
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return;
    const timer = window.setTimeout(() => refreshPresence(n => n + 1),
      Math.max(0, nextExpiry - clockDelta - Date.now()) + 10);
    return () => window.clearTimeout(timer);
  }, [nextExpiry, clockDelta]);
  const appearsOnline = (p: Room['participants'][number]) =>
    p.online || (p.watchingUntil ?? 0) > presenceNow;
  const online = room.participants.filter(appearsOnline).length;
  useLayoutEffect(() => {
    const list = chatList.current;
    if (!chatVisible || !list) return;
    const showLatest = () => list.scrollTo({ top: list.scrollHeight, behavior: 'instant' });
    showLatest();
    // Keep the newest message visible as the drawer settles.
    const observer = new ResizeObserver(showLatest);
    observer.observe(list);
    return () => observer.disconnect();
  }, [chatVisible, visibleMessages.at(-1)?.id]);
  // Escape steps out of the panel — but never out from under an open dialog, never while the
  // movie owns the whole window, never while someone is typing in a field, and an open
  // person menu closes first.
  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || modal !== null || fullscreen) return;
      if (picker !== 'closed') return setPicker('closed');
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      const menu = document.querySelector('.person-menu[open]');
      if (menu) return menu.removeAttribute('open');
      setPanel(null);
    };
    const dismiss = (event: PointerEvent) => {
      if (!(event.target as Element).closest('.emoji-picker, .reaction-toggle')) setPicker('closed');
      const menu = document.querySelector('.person-menu[open]');
      if (menu && !menu.contains(event.target as Node)) menu.removeAttribute('open');
    };
    document.addEventListener('pointerdown', dismiss);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [panel, modal, fullscreen, picker]);
  // The header's "more" menu on small screens. It opens under its button and closes on a tap
  // elsewhere, on Escape, or when the window changes size. It is drawn on the page itself, so
  // the header can never clip it.
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  function confirmLeave() {
    setAccountMenuOpen(false);
    setModal('leave');
  }
  const closeMenu = useCallback(() => setMenuAnchor(null), []);
  const closeAccountMenu = useCallback(
  () => setAccountMenuOpen(false),
  [],
);

useEffect(() => {
  if (!accountMenuOpen) return;

  const outside = (event: PointerEvent) => {
    const target = event.target as Node;

    if (
      accountMenuRef.current?.contains(target) ||
      accountButtonRef.current?.contains(target)
    ) {
      return;
    }

    closeAccountMenu();
  };

  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      closeAccountMenu();
      accountButtonRef.current?.focus();
    }
  };

  document.addEventListener('pointerdown', outside);
  window.addEventListener('keydown', escape);

  return () => {
    document.removeEventListener('pointerdown', outside);
    window.removeEventListener('keydown', escape);
  };
}, [accountMenuOpen, closeAccountMenu]);

  const toggleMenu = () => {
    const anchor = accountButtonRef.current?.parentElement ?? null;
    setMenuAnchor(open => open ? null : anchor);
  };
  useEffect(() => {
    if (!menuAnchor) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (menuPanel.current?.contains(target) || menuButton.current?.contains(target)) return;
      closeMenu();
    };
    // Captured, so Escape closes only the menu and not the panel behind it.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      closeMenu();
      menuButton.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('resize', closeMenu);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', closeMenu);
    };
  }, [menuAnchor, closeMenu]);
  // Phones: the panel follows a finger dragged down from its handle, and closes on a pull of
  // about 90px or a quick flick; otherwise it springs back. A plain tap closes it too.
  const drawerCard = useRef<HTMLDivElement>(null);
  const drag = useRef<{ y: number; at: number; dy: number } | null>(null);
  const dragged = useRef(false);
  const dragDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    drag.current = { y: event.clientY, at: Date.now(), dy: 0 };
    dragged.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (drawerCard.current) drawerCard.current.style.transition = 'none';
  };
  const dragMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    const card = drawerCard.current;
    if (!d || !card) return;
    d.dy = Math.max(0, event.clientY - d.y);
    card.style.transform = `translateY(${d.dy}px)`;
    card.style.opacity = String(Math.max(0.4, 1 - d.dy / 420));
  };
  const dragUp = () => {
    const d = drag.current;
    const card = drawerCard.current;
    drag.current = null;
    if (!d || !card) return;
    dragged.current = d.dy > 6;
    card.style.transition = '';
    const flick = d.dy / Math.max(1, Date.now() - d.at) > 0.5;
    if (d.dy > 90 || (d.dy > 30 && flick)) {
      // Closing: the card carries on from where the finger left it.
      setPanel(null);
      requestAnimationFrame(() => {
        card.style.transform = '';
        card.style.opacity = '';
      });
    } else {
      card.style.transform = '';
      card.style.opacity = '';
    }
  };
  const previousPanel = useRef(panel);
  useLayoutEffect(() => {
    const before = previousPanel.current;
    previousPanel.current = panel;
    if (!before || !panel || (before === 'queue') === (panel === 'queue') ||
        matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const content = drawerCard.current?.querySelectorAll(':scope > .drawer-head, :scope > [role="tabpanel"]');
    content?.forEach(el => el.animate([
      { opacity: 0, transform: 'translateY(7px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' }));
  }, [panel]);

  // Provider views remount on selection. Start the new highlight at the previous button.
  const previousTab = useRef(discover);
  useLayoutEffect(() => {
    const before = previousTab.current;
    previousTab.current = discover;
    if (view !== 'queue') return;
    const tabs = drawerCard.current?.querySelector<HTMLElement>('.yt-tabs');
    const from = tabs?.querySelectorAll('button')[exploreOrder.indexOf(before)];
    if (tabs && from && before !== discover && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      tabs.animate([{ left: from.offsetLeft + 'px', width: from.offsetWidth + 'px' }, {}], {
        pseudoElement: '::before', duration: 320, easing: 'cubic-bezier(.22,1,.36,1)',
      });
    }
  }, [discover, view, exploreOrder]);

  // Touch gestures stay inside the open panel.
  const swipeIndex = panel === 'queue' ? exploreOrder.indexOf(discover) : panel ? PANEL_ORDER.indexOf(panel) : -1;
  const swipeCount = panel === 'queue' ? exploreOrder.length : PANEL_ORDER.length;
  // The panel follows the finger (resisting at either end) and switches on a pull of about 56px
  // or a quick flick; otherwise it springs back. Vertical swipes still scroll as normal.
  const swipe = useRef<{ x: number; y: number; at: number; dx: number; mode: 'pending' | 'h' | 'v' } | null>(
    null,
  );
  const swiped = useRef(false);
  const [slide, setSlide] = useState<'next' | 'prev' | ''>('');
  const slideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const panelBody = () => panel === 'queue' ? null :
    Array.from(drawerCard.current?.children ?? []).find(
      (el): el is HTMLElement => el.getAttribute('role') === 'tabpanel',
    );
  const swipeDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // A new touch is intentional, even immediately after a swipe.
    swiped.current = false;
    if (event.pointerType !== 'touch' || !panel || swipeIndex < 0) return;
    if ((event.target as HTMLElement).closest('.drawer-handle, input, textarea, select')) return;
    swipe.current = { x: event.clientX, y: event.clientY, at: Date.now(), dx: 0, mode: 'pending' };
  };
  const swipeMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || !panel) return;
    const dx = event.clientX - s.x;
    const dy = event.clientY - s.y;
    if (s.mode === 'pending') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.4) {
        s.mode = 'v';
        return;
      }
      s.mode = 'h';
      event.currentTarget.setPointerCapture(event.pointerId);
      const body = panelBody();
      if (body) body.style.transition = 'none';
    }
    if (s.mode !== 'h') return;
    s.dx = dx;
    const i = swipeIndex;
    const atEnd = (dx > 0 && i === 0) || (dx < 0 && i === swipeCount - 1);
    const shown = dx * (atEnd ? 0.22 : 0.6);
    const body = panelBody();
    if (body) {
      body.style.transform = `translateX(${shown}px)`;
      body.style.opacity = String(1 - Math.min(0.5, Math.abs(shown) / 400));
    }
  };
  const swipeUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || s.mode !== 'h' || !panel) return;
    // The tap that can follow a swipe must not press whatever was under the finger.
    swiped.current = true;
    setTimeout(() => (swiped.current = false), 150);
    const i = swipeIndex;
    const target = s.dx < 0 ? i + 1 : i - 1;
    const flick = Math.abs(s.dx) / Math.max(1, Date.now() - s.at) > 0.45;
    const go = Math.abs(s.dx) > 56 || (Math.abs(s.dx) > 24 && flick);
    if (event.type === 'pointerup' && go && target >= 0 && target < swipeCount) {
      if (panel === 'queue') {
        setDiscover(exploreOrder[target]);
        return;
      }
      setSlide(s.dx < 0 ? 'next' : 'prev');
      clearTimeout(slideTimer.current);
      slideTimer.current = setTimeout(() => setSlide(''), 400);
      setPanel(PANEL_ORDER[target]);
      return;
    }
    const body = panelBody();
    if (body) {
      body.style.transition = 'transform 0.28s var(--rm-ease), opacity 0.28s var(--rm-ease)';
      body.style.transform = '';
      body.style.opacity = '';
    }
  };
  async function action(event: string, data: unknown = {}) {
    try {
      await request(event, data);
    } catch (e) {
      notify((e as Error).message);
    }
  }
  function sendText(text: string): boolean {
    text = text.trim();

    if (!text || text.length > 1500 || !connected) return false;

    const roomCode = room.code;
    const personId = identity.id;
    const message: Message = {
      id: generateUUID(),
      personId,
      name: room.participants.find(
        person => person.id === personId
      )?.name || identity.name,
      text,
      at: Date.now(),
    };

    setOutgoing(previous => [
      ...previous,
      { roomCode, message },
    ]);

    askNotifications();
    deliverOutgoing(message, roomCode);
    return true;
  }

  function deliverOutgoing(message: Message, roomCode: string) {
    const personId = message.personId;
    const generation = chatContext.current.generation;

    if (activeChatDeliveries.current.has(message.id)) return;

    activeChatDeliveries.current.add(message.id);

    const isCurrent = () =>
      chatMounted.current &&
      chatContext.current.generation === generation &&
      chatContext.current.roomCode === roomCode &&
      chatContext.current.personId === personId;

    const isConfirmed = () =>
      chatContext.current.messages.some(
        item => item.id === message.id
      );

    const wait = (ms: number) =>
      new Promise<void>(resolve => setTimeout(resolve, ms));

    void (async () => {
      const deadline = Date.now() + 30000;
      let attempts = 0;
      let failure = 'Message delivery could not be confirmed.';

      while (
        isCurrent() &&
        Date.now() < deadline &&
        attempts < 3
      ) {
        if (isConfirmed()) return;

        if (!chatContext.current.connected) {
          await wait(500);
          continue;
        }

        attempts++;

        const result = await deliverChat(message, roomCode);

        if (!isCurrent() || isConfirmed()) return;

        if (result.status === 'confirmed') {
          setOutgoing(previous =>
            previous.map(item =>
              item.message.id === message.id
                ? { ...item, message: result.message, failed: false }
                : item
            )
          );

          return;
        }

        if (result.status === 'rejected') {
          failure = result.error;
          break;
        }

        await wait(attempts * 500);
      }

      if (!isCurrent() || isConfirmed()) return;

      setOutgoing(previous =>
        previous.map(item =>
          item.message.id === message.id
            ? { ...item, failed: true }
            : item
        )
      );

      notify(failure + ' Tap Retry to try again.');
    })().finally(() => {
      activeChatDeliveries.current.delete(message.id);
    });
  }

  function retryChat(id: string) {
    if (!connected || activeChatDeliveries.current.has(id)) return;

    const item = outgoing.find(entry =>
      entry.message.id === id &&
      entry.roomCode === room.code &&
      entry.message.personId === identity.id &&
      entry.failed
    );

    if (!item || confirmedIds.has(id)) return;

    setOutgoing(previous =>
      previous.map(entry =>
        entry.message.id === id
          ? { ...entry, failed: false }
          : entry
      )
    );

    deliverOutgoing(item.message, item.roomCode);
  }
  const [focusedId, setFocusedId] = useState<string | null>(null);
  useRoomBack('dialog', !!modal, closeModal);
  const sidebar = useRef<HTMLDialogElement>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  function openWatch(tab: DiscoveryTab) {
    if (worldVisible) setWorldPhase('closing');
    if (tab && tab !== 'YouTube' && tab !== 'Dailymotion') setCorner(tab);
    setDiscover(tab);
    setPanel('queue');
  }
  useRoomBack('menu', sidebarOpen || accountMenuOpen || !!menuAnchor || picker !== 'closed', () => {
    if (sidebarOpen) sidebar.current?.close();
    else if (accountMenuOpen) closeAccountMenu();
    else if (menuAnchor) closeMenu();
    else setPicker('closed');
  });
  useRoomBack('room', true, () => {
    const menu = document.querySelector('.person-menu[open]');
    if (menu) return menu.removeAttribute('open');
    if (focusedId && panel === 'video') return setFocusedId(null);
    if (panel) return setPanel(null);
    if (worldVisible) {
      setWorldPhase('closing');
      worldButton.current?.focus();
      return;
    }
    setModal('leave');
  });
  const videoGrid = useRef<HTMLDivElement>(null);
  const reactionButton = (emoji: string) => (
    <button key={emoji} type="button" aria-label={`React ${emoji}`} onClick={() => {
      void action('reaction:send', { emoji });
      setPicker('closed');
    }}>{emoji}</button>
  );
  const participants = new Map(room.participants.map(person => [person.id, person]));
  const focused = focusedId && participants.size > 1 ? participants.get(focusedId) : null;
  useEffect(() => {
    if (!focused && focusedId) setFocusedId(null);
  }, [focused, focusedId]);
  function toggleTile(id: string) {
    setFocusedId(current => current === id ? null : id);
    if (videoGrid.current) videoGrid.current.scrollTop = 0;
  }
  const tile = (person: (typeof room.participants)[number], silent = false) => (
    <PersonTile
      key={person.id}
      person={!person.online && appearsOnline(person)
        ? { ...person, online: true, inCall: false, mic: false, camera: false }
        : person}
      me={person.id === identity.id}
      host={person.id === room.hostId}
      stream={person.id === identity.id ? call.localStream : call.streams[person.id]}
      speakers={speakers}
      onAudioBlocked={onAudioBlocked}
      failed={person.online && call.failedPeers.includes(person.id)}
      silent={silent}
      focused={silent && focused?.id === person.id}
      onFocusTile={silent && participants.size > 1 ? () => toggleTile(person.id) : undefined}
    />
  );
  function send(event: React.FormEvent) {
    event.preventDefault();

    if (sendText(draft)) {
      setDraft('');
    }
  }
  async function addMedia(data: {
    title: string;
    url: string;
    kind: 'video' | 'audio';

  }) {
    setBusy(true);
    setFormError('');
    try {
      let mediaData = data;

      // Resolve ordinary Rumble video pages before adding them to the queue.
      let rumblePage = false;

      try {
        const url = new URL(data.url);
        rumblePage =
          url.protocol === 'https:' &&
          ['rumble.com', 'www.rumble.com'].includes(url.hostname) &&
          !url.username &&
          !url.password &&
          !url.port &&
          /^\/v[a-z0-9]+(?:-[^/]+)?\.html$/i.test(url.pathname);
      } catch {
        // Existing media types continue through their original path.
      }

      if (rumblePage) {
        const response = await fetch('/api/rumble/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: data.url }),
          signal: AbortSignal.timeout(12000),
        });

        const result = await response.json().catch(() => null);

        if (
          !response.ok ||
          typeof result?.url !== 'string' ||
          embedFor(result.url)?.site !== 'rumble'
        ) {
          throw new Error(result?.error || 'Could not resolve this Rumble video.');
        }

        mediaData = {
          ...data,
          url: result.url,
          kind: 'video',
        };
      }

      await request('media:add', mediaData);
      setMediaUrl('');
      setMediaTitle('');

      closeModal();
      setDiscover(false);
      setPanel('queue');
      queueList.current?.scrollTo({ top: 0 });
      notify('Added to your shared queue.', 'success');
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // Plays from this device without uploading, and streams from it to everyone else as they watch.
  async function playLocal() {
    const kind = mediaFile && fileKind(mediaFile);
    if (!mediaFile || !kind || busy) return;
    const url = localUrl(mediaFile);
    const finishAddition = beginLocalAddition(url);

    try {
      chooseLocal(url, mediaFile);
      await addMedia({ title: mediaTitle.trim() || fileTitle(mediaFile), url, kind });
    } finally {
      finishAddition();
    }
  }
  const add = () => {
    setMediaFile(null);
    setMediaTab('local');
    setFormError('');
    setModal('media');
  };
  function openSidebar() {
    sidebar.current?.showModal();
    setSidebarOpen(true);
  }
  function chooseSource(link: boolean) {
    setMediaTab(link ? 'link' : 'local');
    setFormError('');
  }
  const mediaSwipe = useTabSwipe(chooseSource);
  return (
    <div inert={authOpen} className={`watch-app ${panel ? 'with-panel' : ''}`}>
      <RoomAppearance motionPaused={!!screen.owner || call.inCall || !!room.currentId} room={room} host={isHost} connected={connected} user={authUser}
        open={settingsOpen} close={() => setSettingsOpen(false)} notify={notify}
        rename={onAccountNameChange} logout={onAccountLogout} />
      <dialog ref={sidebar} className="room-sidebar" aria-label="Room shortcuts"
        onClose={() => setSidebarOpen(false)}
        onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}
        onClick={event => {
          if (event.target === event.currentTarget || (event.target as Element).closest('button')) {
            event.currentTarget.close();
          }
        }}>
        <nav aria-label="Room destinations">
          <div className="sidebar-title">
            <strong>INFLIX</strong>
          </div>
          <h2>INFLIX World</h2>
          <button onClick={() => { if (!worldOpen) toggleWorld(); }}>Connect <ConnectIcons /></button>
          <p className="sidebar-caption">Meet people who love the same movies.</p>
          <h2>Watch</h2>
          <div className="sidebar-actions">
            <button onClick={() => openWatch(false)}>Queue <ListMusic /></button>
            {canAdd && <button onClick={add}>Upload file <Upload /></button>}
          </div>
          <div className="sidebar-services">
            {providers.map(name => (
              <button key={name} data-brand={name} onClick={() => openWatch(name)}>
                {name} <ProviderMark provider={name} />
              </button>
            ))}
          </div>
          <SidebarShare />
        </nav>
      </dialog>
      <header className="room-header">
        <button className="sidebar-trigger" aria-label="Open shortcuts" aria-haspopup="dialog"
          aria-expanded={sidebarOpen} onClick={openSidebar}><PanelLeft size={19} /></button>
        <Brand flat onClick={() => setModal('leave')} />
        <ChevronRight strokeWidth={1.6} className="header-separator" aria-hidden="true" />
        <div className="room-heading">
          <span>{room.name}</span>
          <small>
            <User size={11} />
            {online}  online
          </small>
        </div>
        <div className="room-header-actions">
          <InstallPill placement="navbar" />
          <button
            className="room-code"
            onClick={async () => {
              if (room.locked) return notify('The host has locked the room.');
              try {
                await navigator.clipboard.writeText(room.code);
                notify('Room code copied.', 'success');
              } catch {
                onShare();
              }
            }}
            title={room.locked ? 'The host has locked the room.' : 'Copy room code'}
            aria-label={room.locked ? `Room locked. Room code ${room.code}` : undefined}
          >
            {room.code}
            {room.locked
              ? <LockKeyhole className="room-code-lock" size={13} strokeWidth={2.5} aria-hidden="true" />
              : <Copy className="room-code-copy" size={13} aria-hidden="true" />}
          </button>
          {(isHost || allowRequests) && (
            <button
              className={`icon-button screen-trigger ${screen.owner || screen.permission === 'approved' ? 'active' : ''}`}
              onClick={() => void screen.toggle()}
              disabled={!connected || screen.busy}
              aria-label={screen.label}
              title={screen.label}
            >
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor"
                strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2.25" y="3.5" width="19.5" height="14.5" rx="3.75" />
                {screen.owner && screen.canStop
                  ? <rect x="9" y="7.75" width="6" height="6" rx="1" fill="currentColor" />
                  : <path d="M12 14V7.5m-3.25 3.25L12 7.5l3.25 3.25" />}
                <path d="M8.5 21h7" />
              </svg>
            </button>
          )}
          <button
            className="icon-button header-action"
            onClick={onShare}
            aria-label="Invite friends"
            title="Invite friends"
          >
            <UserPlus size={18} strokeWidth={1.75} />
          </button>
          <button
              className="icon-button settings-button header-action"
              onClick={() => setModal('settings')}
              aria-label="Room settings"
              title="Room settings"
            >
              <Settings size={18} strokeWidth={1.75} />
            </button>
          {/* Small screens group invites and room settings here. */}
          <div className="header-more">
            <button
              ref={menuButton}
              className="icon-button"
              onClick={toggleMenu}
              aria-label="Room options"
              title="Room options"
              aria-haspopup="menu"
              aria-expanded={!!menuAnchor}
            >
              <Orbit size={19} strokeWidth={1.8} />
            </button>
          </div>

          {!authUser ? (
            <div
              className="room-guest-account"
              onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) closeAccountMenu(); }}
            >
              <button
                ref={accountButtonRef}
                className="room-account-button"
                aria-label="Account menu"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen(open => !open)}
              >
                <User size={18} />
              </button>
              {accountMenuOpen && (
                <div className="account-menu room-guest-options" ref={accountMenuRef}>
                  <div className="account-menu-profile">
                    <span><User size={20} /></span>
                    <div><strong>{identity.name}</strong><small>Guest</small></div>
                  </div>
                  <button onClick={() => { closeAccountMenu(); onAuth('login'); }}><LogIn size={16} />Sign in</button>
                  {isHost && <button onClick={() => { closeAccountMenu(); setSettingsOpen(true); }}><Settings size={16}/>Settings</button>}
                  <AlertButton />
                  <InstallPill placement="menu" />
                  <button className="room-leave-action" onClick={confirmLeave}><ArrowRight size={16} />Leave room</button>
                </div>
              )}
            </div>
          ) : (
            <div className="room-account-anchor">
              <button
                ref={accountButtonRef}
                type="button"
                className="room-account-button"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={accountMenuOpen}
                onClick={() => {
                  setAccountMenuOpen((open) => !open);

                }}
              >
                {authUser.avatarUrl ? (
                  <img
                    src={authUser.avatarUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span>
                    {(authUser.displayName || 'INFLIX user')
                      .charAt(0)
                      .toUpperCase()}
                  </span>
                )}
              </button>
              {accountMenuOpen && (
                <div
                  className="account-menu"
                  role="menu"
                  ref={accountMenuRef}
                >
                  <div className="account-menu-profile">
                    {authUser.avatarUrl ? (
                      <img
                        src={authUser.avatarUrl}
                        alt=""
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <span>
                        {(authUser.displayName || 'INFLIX user')
                          .charAt(0)
                          .toUpperCase()}
                      </span>
                    )}

                    <div>
                      <strong>{authUser.displayName || 'INFLIX user'}</strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="dialog"
                    onClick={() => {
                      closeAccountMenu();
                      accountButtonRef.current?.focus();
                      setSettingsOpen(true);
                    }}
                  >
                    <Settings size={16} />
                    Settings
                  </button>

                  <InstallPill placement="menu" />

                  <button type="button" role="menuitem" className="room-leave-action" onClick={confirmLeave}>
                    <ArrowRight size={16} />
                    Leave room
                  </button>

                </div>
              )}
            </div>
          )}
        </div>
      </header>
      {accountMenuOpen && <div className="account-menu-backdrop" aria-hidden="true" />}
      {!isHost && !screen.owner && screen.permission && (
        <div className="share-prompt" role="status">
          <span>{screen.permission === 'approved' ? 'Screen sharing approved'
            : screen.permission === 'pending' ? 'Waiting for host approval' : 'Host declined screen sharing'}</span>
          <button onClick={() => decide('cancel')}>{screen.permission === 'declined' ? 'Dismiss' : 'Cancel'}</button>
          {screen.permission === 'approved' &&
            <button className="share-allow" disabled={screen.busy} onClick={screen.toggle}>Choose screen</button>}
        </div>
      )}
      <main className="watch-stage">
        {/* Call sound lives here, always mounted, whether or not any panel is
            open. The tiles in the Video panel play no sound, so nobody is
            ever heard twice; these hidden ones are where voices come from. */}
        <div className="call-audio-anchors" aria-hidden="true">
          {room.participants.map((person) => tile(person))}
        </div>
        {screen.owner ? (
          <ScreenStage arrivals={arrivals} key={screen.owner.screenId} owner={screen.owner} people={room.participants}
            local={screen.owner.id === identity.id ? screen.stream : undefined}
            stop={screen.canStop ? screen.toggle : undefined} />
        ) : <Player
          onBuffer={setBufferLabel}
          arrivals={arrivals}
          connected={connected}
          room={room}
          meId={identity.id}
          identity={identity}
          autoplay={autoplay && isHost}
          isHost={isHost}
          canControl={canControl}
          canAdd={canAdd}
          onAdd={add}
          watchTab={panel === 'queue' && discover}
          onWorld={toggleWorld}
          onExplore={() => setPanel('queue')}
          notify={notify}
          onFullscreen={setFullscreen}
          roomPanel={panel}
          worldOpen={worldVisible}

          overlay={
            <FullscreenChat
              notices={roomNotices}
              dismiss={dismiss}
              messages={visibleMessages}
              meId={identity.id}
              connected={connected}
              onSend={sendText}
              failedIds={failedChatIds}
              onRetry={retryChat}
              onMessageReaction={(id, emoji) => void action('chat:react', {code:room.code, id, emoji})}
              onReact={(emoji) => void action('reaction:send', { emoji })}
            />
          }
        />}
        {worldVisible && (
          <WorldPanel
            unread={worldUnread}
            alertTarget={alertTarget}
            cache={worldCache}
            roomCode={room.code}
            open={worldOpen}
            trigger={worldButton}
            onExited={finishWorldExit}
            key={room.code}
            accountId={authUser?.id}
            authOpen={authOpen}
            signIn={() => onAuth('login')}
            close={() => {
              setWorldPhase('closing');
              worldButton.current?.focus();
            }}
          />
        )}
      </main>
      {/* One companion panel at a time, docked beside the movie. It stays
          mounted once opened, so switching panels never disturbs playback. */}
      <aside
        className={`room-drawer ${panel ? 'open' : ''}`}
        data-panel={panel ?? ''}
        aria-hidden={!panel}
        ref={drawerRef}
      >
        <div
          className="drawer-card"
          ref={drawerCard}
          data-slide={slide || undefined}
          onPointerDown={swipeDown}
          onPointerMove={swipeMove}
          onPointerUp={swipeUp}
          onPointerCancel={swipeUp}
          onClickCapture={(event) => {
            if (!swiped.current) return;
            swiped.current = false;
            event.stopPropagation();
            event.preventDefault();
          }}
        >
          {/* Phones: the handle replaces the tab strip. Tap it, or drag it down, to close. */}
          <button
            className="drawer-handle"
            onPointerDown={dragDown}
            onPointerMove={dragMove}
            onPointerUp={dragUp}
            onPointerCancel={dragUp}
            onClick={() => {
              // A drag that ends back on the handle shouldn't also count as a tap.
              if (dragged.current) {
                dragged.current = false;
                return;
              }
              setPanel(null);
            }}
            aria-label="Close panel"
          />
          {view !== 'queue' && <div className="drawer-head">
            <div className="drawer-tabs" data-view={view} role="tablist" aria-label="Room panels">
              {panels.map((tab) => (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={panel === tab.id}
                  className={panel === tab.id ? 'active' : ''}
                  onClick={() => setPanel(tab.id)}
                >
                  <i className="room-tab-symbol">
                    <tab.icon size={15} />
                    {tab.id === 'chat' && unread > 0 && (
                      <small aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</small>
                    )}
                  </i>
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              className="icon-button drawer-close"
              onClick={() => setPanel(null)}
              aria-label="Close panel"
            >
              <X size={18} />
            </button>
          </div>}
          {view === 'chat' && (
            <div className="chat-panel" role="tabpanel">
              <div ref={chatList} className="chat-messages" aria-live="polite" aria-relevant="additions">
                {!connected && !visibleMessages.length && <Skeleton shape="chat" message="Restoring chat…" />}
                {visibleMessages.map((message) =>
                  message.system ? (
                    <div className="system-message" key={message.id}>
                      <span />
                      {message.text}
                    </div>
                  ) : (
                    <div
                      className={`chat-message ${message.personId === identity.id ? 'own' : ''}`}
                      key={message.id}
                    >
                      <span className={`message-avatar ${colorFor(message.name)}`}>
                        <ProfilePhoto name={message.name} url={participants.get(message.personId ?? '')?.avatarUrl} />
                      </span>
                      <div>
                        {message.personId !== identity.id && (
                          <div className="message-meta">
                            <strong>{message.name}</strong>
                            <time>
                              {new Date(message.at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </time>
                          </div>
                        )}
                        <p>{confirmedIds.has(message.id) ?
                          <MessageReactions viewer={identity.id} reactions={message.reactions}
                            onSelect={emoji => action('chat:react', {code:room.code, id:message.id, emoji})}>
                            {message.text}
                          </MessageReactions> : message.text}</p>
                        {failedChatIds.has(message.id) && (
                          <button
                            type="button"
                            disabled={!connected}
                            aria-label={`Retry message: ${message.text}`}
                            onClick={() => retryChat(message.id)}
                            style={{
                              background: 'none',
                              border: 0,
                              color: 'inherit',
                              fontSize: 11,
                              opacity: 0.8,
                              textDecoration: 'underline',
                              cursor: connected ? 'pointer' : 'default',
                              padding: '3px 0',
                            }}
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    </div>
                  ),
                )}
              </div>
              <div className="chat-composer-wrap">
                {picker !== 'closed' && (
                  <div className="emoji-picker" data-expanded={picker === 'expanded'}>
                    <div className="extra-reactions" inert={picker !== 'expanded'}>
                      {extraReactions.map(reactionButton)}
                    </div>
                    <div className="quick-reactions">
                      {quickReactions.map(reactionButton)}
                      <button type="button" aria-label={picker === 'expanded' ? 'Fewer emojis' : 'More emojis'}
                        aria-expanded={picker === 'expanded'}
                        onClick={() => setPicker(picker === 'expanded' ? 'quick' : 'expanded')}>
                        <ChevronUp size={16} />
                      </button>
                    </div>
                  </div>
                )}
                <form className="chat-composer" onSubmit={send}>
                  <input
                    aria-label="Message your room"
                    placeholder="Add to the conversation…"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={1500}
                    disabled={!connected}
                  />
                  <button
                    className="icon-button reaction-toggle"
                    type="button"
                    onClick={() => setPicker(picker === 'closed' ? 'quick' : 'closed')}
                    aria-label="Send a reaction"
                    aria-expanded={picker !== 'closed'}
                  >
                    <Smile size={19} />
                  </button>
                  <button
                    className="send-message"
                    type="submit"
                    aria-label="Send message"
                    disabled={!draft.trim() || !connected}
                  >
                    <Send size={17} />
                  </button>
                </form>
              </div>
            </div>
          )}
          {view === 'video' && (
            // Friends' cameras beside the movie. Their sound already plays from
            // the room's hidden anchors, so these tiles stay silent.
            <div className="video-panel" role="tabpanel">
              <div
                ref={videoGrid}
                className={`video-grid ${focused ? 'has-focus' : participants.size <= 3 ? 'compact-roster' : ''}`}
              >
                {room.participants.map((person) => tile(person, true))}
              </div>
              {!call.inCall && (
                <p className="video-panel-note">
                  Join the call to see and hear each other while you watch.
                </p>
              )}
            </div>
          )}
          {view === 'queue' && (
            <div className="queue-panel" role="tabpanel">
              {!discover && <div className="panel-title">
                <YouTubeTabs watchTabs={watchTabs} more={openSidebar} count={room.playlist.length} open={discover} toggle={setDiscover} />
                {canAdd && !discover && (
                  <button className="button dark-secondary small" onClick={add}>
                    <Upload size={15} />
                    <span>Add media</span>
                  </button>
                )}
              </div>}
              {discover ? (
                <YouTubePanel watchTabs={watchTabs} more={openSidebar} key={discover} session={discover === 'YouTube' || discover === 'Twitch' || discover === 'Kick' ? undefined : providerSessions.get(discover)} provider={discover} toggle={setDiscover} room={room} host={isHost} auto={autoplay} setAuto={setAutoplay}
                  canControl={canControl} canAdd={canAdd} notify={notify} />
              ) : room.playlist.length ? (
                <div className="queue-list" ref={queueList}>
                  {room.playlist.slice().reverse().map((media) => {
                    const thumb = youtubeId(media.url)
                      ? `https://i.ytimg.com/vi/${youtubeId(media.url)}/mqdefault.jpg`
                      : undefined;
                    // Embeds whose player can't be controlled from outside aren't synced.
                    const itemEmbed = embedFor(media.url);
                    const unsynced = !!itemEmbed && !isSyncedEmbed(itemEmbed);
                    const label =
                      media.id === room.currentId
                        ? bufferLabel || 'Now playing'
                        : media.kind === 'audio'
                          ? 'Music'
                          : 'Video';
                    return (
                      <div
                        className={`queue-item ${media.id === room.currentId ? 'current' : ''}`}
                        key={media.id}
                      >
                        <button
                          className="queue-select"
                          disabled={!canControl}
                          onClick={() => action('media:select', { id: media.id })}
                        >
                          <span className="queue-art">
                            {media.kind === 'audio' ? <Music2 size={20} /> : <Film size={20} />}
                            {!thumb && !itemEmbed && !media.adult && media.kind === 'video' && (
                              media.url.startsWith('local:') ? <QueueThumbnail media={media} /> : <QueueFrame url={media.url} />
                            )}
                            {thumb && (
                              <img
                                src={thumb}

                                alt=""
                                loading="lazy"
                                onError={(e) => e.currentTarget.remove()}
                              />
                            )}
                            {media.id === room.currentId && (
                              <span className="equalizer" aria-hidden="true">
                                <i />
                                <i />
                                <i />
                              </span>
                            )}
                          </span>
                          <span className="queue-info">
                            <strong>{media.title}</strong>
                            <small>{unsynced ? `${label} · Not synced` : label}</small>
                          </span>
                        </button>
                        {canControl && (
                          <button
                            className="icon-button"
                            onClick={() => action('media:remove', { id: media.id })}
                            aria-label={`Remove ${media.title}`}
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="panel-empty">
                  <ListMusic size={35} strokeWidth={1.2} />
                  <h3>The night is a blank canvas.</h3>
                  <p>
                    {canAdd
                      ? 'Add a video, a song, or a live stream to your shared queue.'
                      : 'Your host will add something to the queue soon.'}
                  </p>
                  {canAdd && (
                    <button className="button primary small" onClick={add}>
                      <Upload size={15} />
                      Add the first one
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {view === 'people' && (
            <div className="participants-panel" role="tabpanel">
              <div className="panel-title">
                <div>
                  <h3>{room.name}</h3>
                  <p>{online} {online === 1 ? 'person' : 'people'} online{room.participants.length > online && ` · ${room.participants.length - online} reconnecting`}</p>
                </div>
                <button className="icon-button" onClick={onShare} aria-label="Invite friends">
                  <UserPlus size={20} />
                </button>
              </div>
              {[...room.participants]
                .sort((a, b) => Number(b.id === room.hostId) - Number(a.id === room.hostId))
                .map((person) => (
                <div className="participant-row" key={person.id}>
                  <span className={`message-avatar ${colorFor(person.name)}`}>
                    <ProfilePhoto name={person.name} url={person.avatarUrl} />
                    <i className={appearsOnline(person) ? 'online' : ''} />
                  </span>
                  <div className="participant-name">
                    <strong>
                      <span title={person.name}>{person.name}</span>
                      {person.id === identity.id && <small>(you)</small>}
                    </strong>
                    <span>
                      {!appearsOnline(person) ? 'Reconnecting…' : person.id === room.hostId ? (
                        <>
                          <Crown size={11} />
                          Room host
                        </>
                      ) : (room.queueAccess ?? []).includes(person.id) ? (
                        <>
                          <ListPlus size={11} />
                          Can add to the queue
                        </>
                      ) : person.inCall ? (
                        'In the call'
                      ) : (
                        'Here for the good times'
                      )}
                    </span>
                  </div>
                  <div className="participant-status">
                    {person.mic ? <Mic size={14} /> : <MicOff size={14} />}
                    {person.camera ? <Video size={14} /> : <VideoOff size={14} />}
                  </div>
                  {isHost && person.id !== identity.id && (
                    <details
                      className="person-menu"
                      onToggle={(event) => {
                        const details = event.currentTarget;
                        const menu = details.querySelector('div');
                        const panel = details.closest('.participants-panel');
                        if (!details.open || !menu || !panel) return;
                        const bounds = panel.getBoundingClientRect();
                        const row = details.parentElement!.getBoundingClientRect();
                        const height = menu.offsetHeight;
                        const preferred = row.bottom + 6 + height <= bounds.bottom
                          ? row.bottom + 6 : row.top - height - 6;
                        const top = Math.max(bounds.top, Math.min(preferred, bounds.bottom - height));
                        menu.style.top = `${top - row.top - 1}px`;
                      }}
                      // Close the menu once one of its actions is chosen.
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest('button'))
                          e.currentTarget.removeAttribute('open');
                      }}
                    >
                      <summary aria-label={`Manage ${person.name}`}>
                        <ChevronDown size={14} aria-hidden="true" />
                      </summary>
                      <div>
                        <button
                          onClick={() =>
                            action('room:queue-access', {
                              id: person.id,
                              allowed: !(room.queueAccess ?? []).includes(person.id),
                            })
                          }
                        >
                          <ListPlus size={13} />
                          {(room.queueAccess ?? []).includes(person.id)
                            ? 'Stop queue access'
                            : 'Let them add to queue'}
                        </button>
                        {person.online && (
                          <button onClick={() => action('room:transfer', { id: person.id })}>
                            <Crown size={13} />
                            Make host
                          </button>
                        )}
                        <button
                          className="danger-text"
                          onClick={() => action('room:kick', { id: person.id })}
                        >
                          <LogOut size={13} />
                          Remove
                        </button>
                      </div>
                    </details>
                  )}
                </div>
              ))}
              <button className="button dark-secondary wide" onClick={onShare}>
                <UserPlus size={16} />
                Invite your people
              </button>
              <div className="privacy-note">
                <ShieldCheck size={20} />
                <strong>A room just for you.</strong>
                <p>
                  {room.locked
                    ? 'The room is locked. Only returning guests can join.'
                    : 'Only people with your invitation can join. Your host can lock the room anytime.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </aside>
      <nav className="room-dock room-controls" aria-label="Room controls">
        <WorldButton unread={worldUnread} ref={worldButton} open={worldOpen} onClick={toggleWorld} />
        <div className="dock-group">
          {dockPanels.map((p) => (
            <button
              key={p.id}
              className={`dock-button ${p.id === 'queue' ? 'dock-primary' : ''} ${panel === p.id ? 'active' : ''}`}
              onClick={() => setPanel(panel === p.id ? null : p.id)}
              aria-pressed={panel === p.id}
              title={p.label}
              aria-label={p.id === 'queue' ? p.label : undefined}
            >
              <i className="room-tab-symbol">
                <p.icon className={p.id === 'queue' ? 'dock-explore' : undefined} size={19} strokeWidth={1.75} />
                {p.id === 'chat' && unread > 0 && (
                  <small className="dock-badge" aria-label={`${unread} unread`}>
                    {unread > 99 ? '99+' : unread}
                  </small>
                )}
              </i>
              {p.id !== 'queue' && <span>{p.label}</span>}
            </button>
          ))}
        </div>
        <div className="dock-device-pill">
          <button
            className={`dock-icon ${call.mic ? 'on' : ''}`}
            onClick={call.toggleMic}
            disabled={call.busy || !connected}
            title={
              call.mic
                ? 'Mute microphone'
                : call.inCall
                  ? 'Unmute microphone'
                  : 'Turn on your microphone to join'
            }
            aria-label={
              call.mic
                ? 'Mute microphone'
                : call.inCall
                  ? 'Unmute microphone'
                  : 'Join with your microphone'
            }
          >
            {call.busy ? (
              <ButtonLoading message="Connecting…" />
            ) : call.mic ? (
              <Mic size={18} />
            ) : (
              <MicOff size={18} />
            )}
          </button>
          <button
            className={`dock-icon ${call.camera ? 'on' : ''}`}
            onClick={call.toggleCamera}
            disabled={call.busy || !connected}
            title={call.camera ? 'Turn camera off' : 'Turn camera on'}
            aria-label={call.camera ? 'Turn camera off' : 'Turn camera on'}
          >
            {call.camera ? <Video size={18} /> : <VideoOff size={18} />}
          </button>
          <button
            className={`dock-icon ${speakers ? '' : 'muted'}`}
            onClick={() => setSpeakers(!speakers)}
            title={speakers ? 'Mute call audio' : 'Unmute call audio'}
            aria-label={speakers ? 'Mute call audio' : 'Unmute call audio'}
          >
            {speakers ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>
          {call.inCall && (
            <button className="dock-icon" onClick={call.leave} disabled={call.busy}
              aria-label="Leave call" title="Leave call">
              <PhoneOff size={18} />
            </button>
          )}
        </div>
      </nav>
      {!fullscreen && <NoticeStack notices={compactNotices ? roomNotices : roomNotices.filter(n => n.kind !== 'join' && n.kind !== 'leave' && n.kind !== 'created')} dismiss={dismiss} />}
      {modal === 'media' && (
        <Modal
          title="What’s the mood tonight?"
          subtitle="A great watch. A favorite song. Something worth sharing."
          onClose={closeModal}
          className="media-modal"
          focusInput={false}
        >
          <div {...mediaSwipe} className="media-sources">
          <div
            className={`entry-tabs ${mediaTab === 'local' ? 'is-local' : 'is-link'}`}
            role="tablist"
            aria-label="Media source"
          >
            <button
              className={mediaTab === 'local' ? 'active' : ''}
              role="tab"
              aria-selected={mediaTab === 'local'}
              onClick={() => chooseSource(false)}
            >
              <Film size={15} />
              Local file
            </button>
            <button
              className={mediaTab === 'link' ? 'active' : ''}
              role="tab"
              aria-selected={mediaTab === 'link'}
              onClick={() => chooseSource(true)}
            >
              <Link2 size={15} />
              Paste a link
            </button>
          </div>

          {mediaTab === 'link' ? (
            <form
              className={`media-form media-link-form${isEmbedLink ? ' is-embed' : ''}`}
              onSubmit={(e) => {
                e.preventDefault();
                void addMedia({
                  title: mediaTitle.trim(),
                  url: mediaUrl.trim(),
                  kind: isEmbedLink ? 'video' : guessKind(mediaUrl.trim()),

                });
              }}
            >
              <label>
                Media link
                <input
                  type="url"
                  value={mediaUrl}
                  onChange={(e) => { setMediaUrl(e.target.value);  }}
                  placeholder="https://example.com/a-great-movie.mp4"
                  maxLength={2048}
                  required
                />
                <small>
                  YouTube, Facebook, Twitch, Vimeo, Dailymotion, Kick, Rumble, or direct media links. The
                  source must allow playback in your browser.
                </small>
              </label>

              <label className="media-title-field">
                Give it a title
                <input
                  value={mediaTitle}
                  onChange={(e) => setMediaTitle(e.target.value)}
                  placeholder="Something everyone should see"
                  required
                  maxLength={100}
                />
              </label>

              <p className="source-note">
                {isYouTubeLink
                  ? 'Plays in YouTube’s player for everyone. Videos whose owners block embedding won’t play here.'
                  : unsupported ? 'This source is not supported.'
                    : unsyncedEmbed
                      ? 'Everyone plays independently. Playback is not synchronized.'
                    : isEmbedLink
                      ? 'Plays in that site’s own player for everyone. Videos whose owners block embedding won’t play here.'
                      : 'Subscription streaming services aren’t supported. Everyone streams directly from the source.'}
              </p>



              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}

              <button
                className={`button primary wide${
                  mediaUrl.trim() &&
                  (() => {
                    try {
                      const url = new URL(mediaUrl.trim());
                      return url.protocol === 'https:' || url.protocol === 'http:';
                    } catch {
                      return false;
                    }
                  })()
                    ? ' is-ready'
                    : ''
                }`}
                disabled={
                  busy ||
                  !mediaUrl.trim() ||
                  !/^https?:\/\/.+/i.test(mediaUrl.trim()) ||
                  unsupported
                }
              >
                {busy ? (
                  <ButtonLoading message="Adding to the queue…" />
                ) : (
                  <>
                    <Upload size={17} />
                    Add to our queue
                  </>
                )}
              </button>
            </form>
          ) : (
            <form
              className="media-form media-local-form"
              onSubmit={(e) => {
                e.preventDefault();
                void playLocal();
              }}
            >
              <label>
                Video or song
                <input
                  type="file"
                  accept="video/*,audio/*"
                  disabled={busy}
                  required
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    const problem = file && !fileKind(file) ? 'Choose a video or audio file.' : '';
                    setFormError(problem);
                    setMediaFile(problem ? null : file);
                    if (problem) e.target.value = '';
                    else if (file) setMediaTitle(fileTitle(file));
                  }}
                />
                <small>
                  Any size. MP4, WebM, MP3, M4A, and other formats your browser can play.
                </small>
              </label>

              <label className="media-title-field">
                Give it a title
                <input
                  value={mediaTitle}
                  onChange={(e) => setMediaTitle(e.target.value)}
                  placeholder="Something everyone should see"
                  required
                  maxLength={100}
                />
              </label>

              <p className="source-note">
                No waiting for an upload: it starts right away and streams from your device to
                everyone in the room as you watch, in sync.
              </p>

              {formError && (
                <p className="form-error" role="alert">
                  {formError}
                </p>
              )}

              <button
                className={`button primary wide${mediaFile && fileKind(mediaFile) ? ' is-ready' : ''}`}
                disabled={busy || !mediaFile || !fileKind(mediaFile)}
              >
                {busy ? (
                  <ButtonLoading message="Adding to the queue…" />
                ) : (
                  <>
                    <Upload size={17} />
                    Add to our queue
                  </>
                )}
              </button>
            </form>
          )}
          </div>
        </Modal>
      )}
      {modal === 'settings' && (
        <Modal
          title={isHost ? "Your room. Your rules." : "Room settings"}
          subtitle="Keep the good times comfortable for everyone."
          onClose={closeModal}
          className="settings-modal"
          showSymbol={false}
        >
          {isHost && <>
          <div className="setting-row">
            <span>
              <strong>Everyone gets the remote</strong>
              <small>Let friends play, pause, and choose media.</small>
            </span>
            <button
              className={`toggle ${room.everyoneControls ? 'on' : ''}`}
              role="switch"
              aria-checked={room.everyoneControls}
              aria-label="Everyone can control playback"
              onClick={() => action('room:settings', { everyoneControls: !room.everyoneControls })}
            >
              <i />
            </button>
          </div>
          <div className="setting-row">
            <span>
              <strong>Lock the room</strong>
              <small>Only returning guests can join.</small>
            </span>
            <button
              className={`toggle ${room.locked ? 'on' : ''}`}
              role="switch"
              aria-checked={room.locked}
              aria-label="Lock room"
              onClick={() => action('room:settings', { locked: !room.locked })}
            >
              <i />
            </button>
          </div>
          <div className="setting-row">
            <span>
              <strong>Screen sharing requests</strong>
              <small>Approve each guest’s screen share.</small>
            </span>
            <button className={`toggle ${allowRequests ? 'on' : ''}`} role="switch"
              aria-checked={allowRequests} aria-label="Screen sharing requests"
              onClick={() => action('room:settings', { screenRequests: !allowRequests })}>
              <i />
            </button>
          </div>
          <div className="settings-info">
            <Crown size={18} />
            <p>
              You’re the host. You can hand over hosting or remove a participant in the People tab.
            </p>
          </div>
          </>}
          <SwitchRoom join={onSwitch}/>
          {isHost && <button className="button danger wide" onClick={() => setModal('close')}>
            <LogOut size={17} />
            End room for everyone
          </button>}
        </Modal>
      )}
      {(modal === 'leave' || modal === 'close') && (
        <Modal
          title={modal === 'close' ? 'Call it a night?' : 'Heading out?'}
          subtitle={
            modal === 'close'
              ? 'This closes the room for everyone. The chat and queue will be cleared.'
              : isHost && online > 1
                ? 'Your friends can keep watching. Another participant will become the host.'
                : 'You can come back with the same room link while the room is active.'
          }
          onClose={closeModal}
          className={modal === 'close' ? 'end-room-modal' : 'leave-room-modal'}
          showSymbol={false}
        >
          <div className="confirm-actions">
            <button className="button secondary" onClick={closeModal}>
              Stay a little longer
            </button>
            <button
              className="button primary"
              onClick={async () => {
                if (modal === 'close') await action('room:close');
                else {
                  call.leave();
                  await onLeave();
                }
              }}
            >
              {modal === 'close' ? 'End room' : 'Leave room'}
              <ArrowRight size={16} />
            </button>
          </div>
        </Modal>
      )}

      {menuAnchor &&
        createPortal(
          <div
            className="account-menu"
            role="menu"
            ref={menuPanel}
          >
            <button
              role="menuitem"
              onClick={() => {
                closeMenu();
                onShare();
              }}
            >
              <UserPlus size={17} strokeWidth={1.75} />
              Invite friends
            </button>
            <button
                role="menuitem"
                onClick={() => {
                  closeMenu();
                  setModal('settings');
                }}
              >
                <Settings size={17} strokeWidth={1.75} />
                Room settings
              </button>
          </div>,
          menuAnchor,
        )}
    </div>
  );
}
