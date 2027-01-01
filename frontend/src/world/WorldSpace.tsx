import { providers, ProviderMark } from '../YouTubePanel';
import { useTabSwipe } from '../useTabSwipe';
import MessageReactions from '../MessageReactions';
import UnreadBadge from './UnreadBadge';
import type { WorldCache } from './WorldCache';
import { ButtonLoading } from '../Loading';
import { Skeleton } from '../Skeleton';
import { flushSync } from 'react-dom';
import { generateUUID, request } from '../lib';
import { useRoomBack } from '../useRoomBack';
import { useWorldUpdates } from './useWorldUpdates';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ChevronLeft, Ellipsis,
  Languages,
  CalendarClock,
  Clapperboard, Play,
  Pencil,
  UserCheck,
  Heart,
  Tags,
  Clock3,
  Film,
  Plus,
  ArrowUp,
  Search,
  Trash2,
  Smile,
  ChevronDown,
} from 'lucide-react';
import './WorldSpace.css';

type Person = {
  connectionId?: string;
  name: string;
  country?: string;
  visible?: boolean;
  seen?: number;
  photo?: string;
  avatar?: string;
  bio?: string;
  languages?: string;
  preferences?: string;
  genres?: string;
  favourites?: string;
  social?: string;
  social2?: string;
};
type Post = {
  id: string;
  owner: string;
  title: string;
  genre: string;
  video?: number;
  language: string;
  invitation: string;
  preferred: string;
  poster?: string;
  expires_at: number;
  pending: number;
  connected: number;
};
type Request = {
  id: string;
  title: string;
  owner: string;
  sender: string;
  status: string;
  expires_at: number;
};
type Connection = {
  id: string;
  title: string;
  partner: string;
  preview?: string;
  activity?: number;
  author?: string;
  unread?: number;
};
type Message = {
  reactions?: Record<string,string>;
  connection: string;
  id: string;
  sender: string;
  body: string;
  room?: string;
  created_at: number;
  expires_at: number;
};
export type Snapshot = {
  now: number;
  more?: boolean;
  people: Record<string, Person>;
  posts?: Post[];
  requests?: Request[];
  connections?: Connection[];
  blocked?: {id:string; name:string}[];
  messages?: Message[];
};
type Props = {
  counts: import('./UnreadBadge').WorldCounts;
  cache: WorldCache;
  preview?: boolean;
  compactSearch: boolean;
  setCompactSearch: (compact: boolean) => void;
  discoverySearch: React.RefObject<HTMLInputElement | null>;
  section: string;
  account: string;
  room: string;
  description: string;
};
type Fields = Record<string, unknown>;
const profileFields = {
  bio: 'About me',
  languages: 'Languages',
  preferences: 'Watching preferences',
  genres: 'Favourite genres',
  favourites: 'Favourite movies and shows',
} as const;
const keys = Object.keys(profileFields) as (keyof typeof profileFields)[];
const countries = new Intl.DisplayNames(['en'], { type: 'region' });
const countryNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
const countryOptions = Array.from({ length: 676 }, (_, i) =>
  String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26)),
)
  .filter((code) => countryNames.of(code) && !['EU', 'UN', 'ZZ'].includes(code))
  .sort((a, b) => countries.of(a)!.localeCompare(countries.of(b)!));
const flag = (code: string) =>
  String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt(0)));
function remaining(ms: number) {
  return ms >= 3600000 ? Math.ceil(ms / 3600000) + 'h' : Math.ceil(ms / 60000) + 'm';
}
const genres = [
  'Sci-fi', 'Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary',
  'Drama', 'Family', 'Fantasy', 'History', 'Horror', 'Mystery', 'Romance', 'Romantic comedy',
  'Thriller', 'Psychological thriller', 'Musical', 'War', 'Western', 'Anime', 'Sports',
  'Mindfuck', 'Disturbing', 'WTF',
];

function InvitationField({ initial = '', video }: { initial?: string; video: boolean }) {
  const [remaining, setRemaining] = useState(200 - initial.length);
  return (
    <label className="ws-invitation">
      Invitation · 200 characters
      <span className="ws-note-box">
        <textarea required name="invitation" rows={4} maxLength={200} defaultValue={initial}
        placeholder={video ? 'Who wants to watch this live with me?' : 'Anyone up for a movie tonight? First-time viewers welcome.'}
        onChange={e => setRemaining(200 - e.target.value.length)} />
        <small aria-hidden="true" data-low={remaining <= 10}>{remaining < 200 ? remaining + ' left' : ''}</small>
      </span>
    </label>
  );
}

function Invitation({ text }: { text: string }) {
  const [expanded, expand] = useState(false);
  const chars = Array.from(text);
  const long = chars.length > 115 || text.split('\n').length > 3;
  const short = chars.slice(0, 115).join('').split('\n').slice(0, 3).join('\n').trimEnd();
  return (
    <p>
      {long && !expanded ? short + '…' : text}
      {long && (
        <>
          {' '}
          <button className="ws-expand" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? 'See less' : 'See more'}
          </button>
        </>
      )}
    </p>
  );
}
class ReadCooldown extends Error {
  constructor(readonly delay: number) {
    super('Refreshing automatically…');
  }
}

class WorldAccessError extends Error {}

async function api(account: string, action: string, fields: Fields = {}): Promise<Snapshot> {
  const res = await fetch('/api/world', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...fields, action, account }),
    signal: action === 'view' ? AbortSignal.timeout?.(15000) : undefined,
  });
  if (res.status === 401 || res.status === 403)
    throw new WorldAccessError('Sign in again to continue.');
  if (res.status === 429 && action === 'view')
    throw new ReadCooldown(Math.max(1, Number(res.headers.get('Retry-After')) || 10) * 1000);
  if (res.status === 404) throw new Error('World is unavailable on this server.');
  const data = await res.json();
  if (['send', 'save', 'profile'].includes(action) && res.status === 409 && !fields.acceptTerms &&
      data.error === 'Accept the Terms of Service before sharing.' &&
      window.confirm('Do you accept the INFLIX Terms of Service at /terms? Do not share abusive, sexual or illegal content.')) {
    return api(account, action, {...fields, acceptTerms:true});
  }
  if (data.error === 'Unknown action.' && ['react','clearChat','unblock'].includes(action))
    throw new Error('This server needs an update before you can use this feature.');
  if (!res.ok) throw new Error(data.error || 'Please try again.');
  return data as Snapshot;
}

type Match = { title: string; type: string; year?: number; poster: string };
async function videoCovers(query: string, source: string): Promise<Match[]> {
  const dm = source.trim().toLowerCase() === 'dailymotion';
  const { items } = await request<{ items: { id: string; title: string; thumbnail?: string }[] }>(
    dm ? 'provider:browse' : 'youtube:browse', { mode: dm ? 'dailymotion' : 'search', q: query }, 14000,
  );
  return items.flatMap(item => {
    const poster = dm ? item.thumbnail : 'https://i.ytimg.com/vi/' + item.id + '/mqdefault.jpg';
    return poster ? [{ poster, title: item.title, type: dm ? 'Dailymotion' : 'YouTube' }] : [];
  }).slice(0, 6);
}

function Avatar({ person }: { person: Person }) {
  const src = person.photo || person.avatar;
  const [failed, fail] = useState('');
  return src && src !== failed ? (
    <img src={src} alt="" referrerPolicy="no-referrer" onError={() => fail(src)} />
  ) : (
    <b>{Array.from(person.name)[0]?.toUpperCase()}</b>
  );
}

function VideoMark({ platform }: { platform: string }) {
  const brand = providers.find(name => name.toLowerCase() === platform.trim().toLowerCase());
  return brand ? (
    <span className="ws-service" data-brand={brand} aria-hidden="true">
      <ProviderMark provider={brand} />
    </span>
  ) : <Play className="ws-local-play" />;
}

function Photo({
  viewer,
  initial,
  poster = false,
  source,
  account = '',
  title = '',
  onChoose,
  loading,
}: {
  viewer?: Person;
  onChoose?: (s: string) => void;
  loading?: (v: boolean) => void;
  initial?: string;
  poster?: boolean;
  source?: string;
  account?: string;
  title?: string;
}) {
  const chosen = useRef('');
  const [matches, setMatches] = useState<Match[]>([]);
  const [manual, override] = useState(!!initial);
  const [removed, searchAgain] = useState<{ title: string }>();
  const [status, report] = useState('');
  useEffect(() => {
    if (!poster || manual) return;
    if (chosen.current && title === chosen.current) return;
    chosen.current = '';
    const query = title.trim();
    set('');
    setMatches([]);
    report('');
    if (!query || (source !== undefined && query.length < 3)) return;
    loading?.(true);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      report('Looking for posters…');
      try {
        if (source !== undefined) {
          const covers = await videoCovers(query, source);
          if (controller.signal.aborted) return;
          setMatches(covers);
          report(covers.length ? '' : 'No covers found. Choose your own photo or post without one.');
          return;
        }
        const res = await fetch('/api/world', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ account, action: 'posters', title: query }),
        });
        if (!res.ok) throw Error();
        const { items }: { items: Match[] } = await res.json();
        if (controller.signal.aborted) return;
        setMatches(items);
        const exact = items.find((item) => item.title.toLowerCase() === query.toLowerCase());
        if (exact && removed?.title !== query) set(exact.poster);
        report(items.length ? '' : 'No match. You can upload a poster.');
      } catch {
        if (!controller.signal.aborted) report('Search unavailable. Tap the pencil to add a cover.');
      } finally {
        if (!controller.signal.aborted) loading?.(false);
      }
    }, source === undefined ? 400 : 650);
    return () => {
      clearTimeout(timer);
      controller.abort();
      loading?.(false);
    };
  }, [account, title, poster, manual, loading, removed, source]);
  const [src, set] = useState(initial || '');
  const [error, fail] = useState(false);
  async function resize(file: File) {
    try {
      if (file.size > 10000000 || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error();
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = source !== undefined ? 384 : poster ? 240 : 112;
      canvas.height = source !== undefined ? 216 : poster ? 360 : 112;
      const scale = Math.max(canvas.width / bitmap.width, canvas.height / bitmap.height);
      const w = bitmap.width * scale,
        h = bitmap.height * scale;
      canvas
        .getContext('2d')!
        .drawImage(bitmap, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      bitmap.close();
      override(true);
      setMatches([]);
      report('');
      set(canvas.toDataURL('image/jpeg', 0.8));
      fail(false);
    } catch {
      fail(true);
    }
  }
  return (
    <div className="ws-photo" data-video={source !== undefined || undefined}>
      {!poster && viewer && <Avatar person={{ ...viewer, photo: src }} />}
      {status === 'Looking for posters…' && <Skeleton shape="poster" message={status} />}
      {status && status !== 'Looking for posters…' && <small role="status">{status}</small>}
      {!!matches.length && (
        <div className="ws-matches" aria-label="Poster matches">
          {matches.map((item) => (
            <button
              key={item.poster}
              type="button"
              aria-pressed={src === item.poster}
              onClick={() => {
                set(item.poster);
                setMatches([]);
                report('');
                fail(false);
                chosen.current = source !== undefined ? title : item.title;
                onChoose?.(item.title);
              }}
            >
              <img referrerPolicy="no-referrer" src={item.poster} alt={item.title} />
              <span>
                {item.title}
                <small>
                  {item.type}{item.year && ' · ' + item.year}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
      <input type="hidden" name={poster ? 'poster' : 'photo'} value={src} />
      <div className={poster ? 'ws-cover' : 'ws-avatar-tools'}>
        <label>
          {poster ? src ? (
            <img className="ws-blank" referrerPolicy="no-referrer" src={src} alt="Preview" />
          ) : <Pencil aria-hidden="true" /> : 'Choose photo'}
          <input
            aria-label={poster ? (src ? 'Replace cover' : 'Choose cover') : 'Choose photo'}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void resize(f);
            }}
          />
        </label>
        {src && (
          <button
            type="button"
            aria-label={poster ? 'Remove cover' : undefined}
            onClick={() => {
              set('');
              fail(false);
              chosen.current = '';
              override(false);
              searchAgain({ title: title.trim() });
              setMatches([]);
              report('');
            }}
          >
            {poster ? <Trash2 aria-hidden="true" /> : 'Remove'}
          </button>
        )}
      </div>
      {error && <small>Choose a JPG, PNG or WebP under 10 MB.</small>}
    </div>
  );
}

export async function preloadWorld(account: string, section: string, cache: WorldCache, sent = false) {
  const key = sent ? 'Requests:sent' : section;
  if (cache.has(key)) return;
  try {
    await cache.load(key, () => api(account, 'view', { section, offset: 0, sent }));
  } catch {
    /* The active page handles retries and errors. */
  }
}
export default function WorldSpace({ compactSearch, setCompactSearch, discoverySearch, counts, account, section, description, cache, preview }: Props) {
  const [data, setData] = useState<Snapshot | undefined>(() => cache.get(section));
  const [error, setError] = useState('');
  const [offline, setOffline] = useState('');
  const [pendingAction, setPendingAction] = useState<{action: string; id: string}>();
  const busy = !!pendingAction;
  const interested = pendingAction?.action === 'interest' ? pendingAction.id : '';
  const [revision, refresh] = useState(0);
  useWorldUpdates(preview ? '' : account, section, refresh);
  const [finding, setFinding] = useState(false);
  const [videoDraft, setVideoDraft] = useState(false);
  const [platform, setPlatform] = useState('');
  const [genre, setGenre] = useState('');
  const [title, setTitle] = useState('');
  const [offset, page] = useState(0);
  const [editing, edit] = useState<Post | 'new' | 'profile'>();
  const [profile, visit] = useState('');
  const [chat, open] = useState('');
  const [sent, outgoing] = useState(false);
  const [posterView, viewPoster] = useState<{src: string; title: string}>();
  function switchRequests(next: boolean) {
    if (sent === next && !offset) return;
    const saved = cache.get(next ? 'Requests:sent' : 'Requests');
    setData(saved);
    if (saved) setLoadedView(JSON.stringify(['', 0, listPage, next, search]));
    page(0);
    outgoing(next);
  }
  const [now, tick] = useState(Date.now);
  const [clearing, clearDialog] = useState(false);
  const [scope, chooseScope] = useState('incoming');
  const [outbox, setOutbox] = useState<Message[]>([]);
  const [options, setOptions] = useState<{kind: 'post' | 'user' | 'chat'; id: string}>();
  const [confirmation, ask] = useState<{ label: string; prompt: string; report?: boolean; run: (reason: string) => void }>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[chat] || '';
  const write = (value: string) => setDrafts((prev) => ({ ...prev, [chat]: value }));
  const [listPage, setListPage] = useState(0);
  const [inbox, setInbox] = useState<Snapshot | undefined>(() => cache.get(section));
  const [emoji, showEmoji] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const lastScroll = useRef(0);
  useEffect(() => {
    if (profile && !preview && section === 'Discovery') setCompactSearch(false);
  }, [profile, preview, section, setCompactSearch]);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  // Only replace content for a new view. Polling keeps the current results on screen.
  const viewKey = JSON.stringify([chat, offset, listPage, sent, search]);
  const [loadedView, setLoadedView] = useState(viewKey);
  const waiting = !error && !offline && (!data || loadedView !== viewKey);
  const showSkeleton = waiting && !editing && !profile && !chat;
  useEffect(() => {
    const timer = setTimeout(() => {
      page(0);
      setSearch(query.trim());
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  function settleBack(box: HTMLDivElement, back: boolean) {
    swipe.current = null;
    const distance = parseFloat(box.style.getPropertyValue('--back')) || 0;
    const done = () => {
      if (back) flushSync(() => {
        if (profile) visit('');
        else selectChat('');
      });
      box.style.removeProperty('--back');
      delete box.dataset.dragging;
      delete box.dataset.settling;
    };
    if (!distance || matchMedia('(prefers-reduced-motion: reduce)').matches) return done();
    box.dataset.settling = 'true';
    const target = back ? box.clientWidth : 0;
    const animations = Array.from(box.children).map((child) => {
      const from = child.classList.contains('ws-list') ? -box.clientWidth : 0;
      return child.animate(
        [distance, target].map((x) => ({ transform: 'translateX(' + (from + x) + 'px)' })),
        { duration: 170, easing: 'ease-out' },
      );
    });
    animations[0].onfinish = done;
  }
  function selectChat(id: string) {
    if (busy) return;
    visit('');

    if (chat === id) return;
    if (!id && inbox) {
      setData(inbox);
      setLoadedView(JSON.stringify(['', 0, listPage, sent, search]));
    }
    page(0);
    showEmoji(false);
    open(id);
  }
  useRoomBack(
    'worldDetail',
    !preview && !!(posterView || clearing || options || confirmation || emoji || editing || profile || chat),
    () => {
      if (posterView) viewPoster(undefined);
      else if (clearing) clearDialog(false);
      else if (options) setOptions(undefined);
      else if (confirmation) ask(undefined);
      else if (emoji) showEmoji(false);
      else if (editing) edit(undefined);
      else if (profile) visit('');
      else selectChat('');
    },
  );
  const end = useRef<HTMLDivElement>(null);
  // Anchor the thread to the visible part of the stage, including when a
  // mobile browser pans the visual viewport to reveal the focused field.
  useEffect(() => {
    const field = input.current;
    const panel = field?.closest<HTMLElement>('.world-panel');
    const stage = panel?.closest<HTMLElement>('.watch-stage');
    const viewport = window.visualViewport;
    if (!field || !panel || !stage || !viewport || preview) return;
    let frame = 0;
    const measure = () => {
      const bounds = stage.getBoundingClientRect();
      const top = Math.max(0, viewport.offsetTop - bounds.top);
      const bottom = Math.max(0, bounds.bottom - viewport.offsetTop - viewport.height);
      const wasOpen = panel.classList.contains('world-typing');
      const open = viewport.scale === 1 && window.innerHeight - viewport.height > 80;
      panel.classList.toggle('world-typing', open);
      panel.style.setProperty('--thread-top', (open ? Math.round(top) : 0) + 'px');
      panel.style.setProperty('--thread-bottom', (open ? Math.round(bottom) : 0) + 'px');
      if (wasOpen && !open && document.activeElement === field && viewport.scale === 1)
        field.blur();
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(stage);
    measure();
    viewport.addEventListener('scroll', schedule);
    viewport.addEventListener('resize', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      viewport.removeEventListener('scroll', schedule);
      viewport.removeEventListener('resize', schedule);
      window.removeEventListener('resize', schedule);
      panel.classList.remove('world-typing');
      panel.style.removeProperty('--thread-top');
      panel.style.removeProperty('--thread-bottom');
    };
  }, [chat, profile, preview]);
  const latest = data?.messages?.at(-1);
  const last = latest?.connection === chat ? latest.id : undefined;
  useEffect(() => {
    const log = end.current?.parentElement;
    if (!log) return;
    const bottom = () => {
      log.scrollTop = log.scrollHeight;
    };
    bottom();
    const observer = new ResizeObserver(bottom);
    observer.observe(log);
    return () => observer.disconnect();
  }, [last, chat, profile, outbox]);
  useEffect(() => {
    if (preview) return;
    let active = true,
      timer: number,
      delta = 0;
    let currentView = loadedView === viewKey;
    async function load() {
      let delay = chat ? 6000 : 45000;
      try {
        const fetchPage = () => api(account, 'view', {
          section,
          id: chat,
          search,
          offset: section === 'Connections' && !chat ? listPage : offset,
          sent,
        });
        const next = !chat && !offset && !listPage && !search
          ? await cache.load(sent ? 'Requests:sent' : section, fetchPage, revision > 0)
          : await fetchPage();
        if (!active) return;
        delta = next.now - Date.now();
        tick(next.now);
        setOffline('');
        if (!chat) setInbox(next);
        else {
          // Keep the back-swipe preview current without waiting for a second inbox request.
          const thread = next.connections?.find((c) => c.id === chat);
          if (thread)
            setInbox(
              (previous) =>
                previous && {
                  ...previous,
                  people: { ...previous.people, ...next.people },
                  connections: previous.connections?.map((c) => (c.id === chat ? thread : c)),
                },
            );
        }
        if (next.messages?.length)
          setOutbox((prev) =>
            prev.length
              ? prev.filter((m) => !next.messages?.some((saved) => saved.id === m.id))
              : prev,
          );
        currentView = true;
        setData(next);
        setLoadedView(viewKey);
        if (profile && !next.people[profile]) visit('');
        if (chat && !next.connections?.some((c) => c.id === chat)) {
          open('');
          page(0);
          write('');
        }
      } catch (e) {
        if (active) {
          if (e instanceof ReadCooldown) {
            delay = e.delay;
            return;
          }
          if (e instanceof WorldAccessError) {
            cache.clear();
            setInbox(undefined);
            setData(undefined);
          } else if (!currentView || chat) {
            setData(undefined);
          }
          delay = 6000;
          setOffline(e instanceof TypeError || !(e instanceof Error) || e.name === 'TimeoutError'
            ? 'Unable to refresh World. Retrying…'
            : e.message);
        }
      } finally {
        if (active) timer = window.setTimeout(load, delay);
      }
    }
    // Brief swipes through cached pages should not trigger a full refresh.
    if (section !== 'Requests' && cache.has(section) && !chat && !revision && !sent && !offset && !search && !listPage)
      timer = window.setTimeout(load, 250);
    else void load();
    const clock = setInterval(() => tick(Date.now() + delta), 1000);
    return () => {
      active = false;
      clearInterval(clock);
      clearTimeout(timer);
    };
  }, [account, section, chat, offset, listPage, sent, revision, profile, search, cache, preview, viewKey]);

  async function sendMessage() {
    const body = draft.trim();
    if (!body || !chat) return;
    const nonce = generateUUID();
    const id = account + ':' + nonce;
    setOutbox((prev) => [
      ...prev,
      { id, connection: chat, sender: account, body, created_at: now, expires_at: now + 86400000 },
    ]);
    write('');
    page(0);
    setError('');
    try {
      await api(account, 'send', { id: chat, body, nonce });
      refresh((n) => n + 1);
    } catch (e) {
      setOutbox((prev) => prev.filter((m) => m.id !== id));
      setDrafts((prev) => ({ ...prev, [chat]: [body, prev[chat]].filter(Boolean).join(' ') }));
      setError(e instanceof Error ? e.message : 'Message could not be sent.');
    }
  }
  function choose(item: NonNullable<typeof confirmation>) {
    setOptions(undefined);
    ask(item);
  }
  async function act(action: string, id = '', fields: Fields = {}) {
    if (busy) return;
    setPendingAction({ action, id });
    setError('');
    try {
      await api(account, action, { ...fields, id });
      if(action==='report') window.alert('Report sent for review.');
      if (action === 'unblock') {
        cache.delete('Discovery');
        cache.delete('My Profile');
        setData(old => old && {...old, blocked: old.blocked?.filter(person => person.id !== id)});
      }
      if(action==='block') { location.reload(); return; }
      if (action === 'save' || action === 'close') cache.delete('My Posts');
      if (action === 'hide') cache.delete('Discovery');
      if (action === 'profile') cache.delete('My Profile');
      if (action === 'clearChat') { page(0); setData(old => old && {...old, messages: []}); }
      if (action === 'clearChat' || action === 'remove' || action === 'accept') cache.delete('Connections');
      if (action === 'interest' || action === 'clearRequests') cache.delete('Requests:sent');
      if (action === 'clearRequests') {
        cache.delete(section);
        page(0);
      }
      if (action === 'interest') {
        cache.delete(section);
        setData(
          (old) =>
            old && {
              ...old,
              posts: old.posts?.map((p) => (p.id === id ? { ...p, pending: 1 } : p)),
            },
        );
      }
      if (action === 'remove') {
        visit('');
        open('');
        page(0);
        write('');
      }
      edit(undefined);
      refresh((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setPendingAction(undefined);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    if (finding) return;
    if (editing === 'profile')
      void act('profile', '', { ...fields, visible: fields.visible === 'on' });
    else void act('save', typeof editing === 'object' ? editing.id : '', fields);
  }
  function person(id: string) {
    const p = data?.people[id] || { name: 'Viewer' };
    const online = !!p.seen && now - p.seen < 90000;
    return (
      <div className="ws-person">
        {profile || section === 'My Profile' ? (
          <Avatar person={p} />
        ) : (
          <button
            type="button"
            className="ws-face"
            aria-label={'View profile of ' + p.name}
            onClick={() => visit(id)}
          >
            <Avatar person={p} />
          </button>
        )}
        <span>
          <strong>{p.name}</strong>
          <small>
            {!!p.seen && (
              <span className={online ? 'ws-online' : undefined}>
                {online ? 'Online' : 'Offline'}
              </span>
            )}
            {p.country && (
              <>
                {p.seen ? ' · ' : ''}
                {countries.of(p.country)} {flag(p.country)}
              </>
            )}
          </small>
        </span>
      </div>
    );
  }
  const mine = section === 'My Posts';
  const posts = data?.posts?.filter((p) => p.expires_at > now);
  const requests = data?.requests?.filter((r) => (r.sender === account) === sent);
  const current = data?.connections?.find((c) => c.id === chat);
  useEffect(() => {
    if (preview || !chat || !last || !current?.unread || profile || offset) return;
    const mark = () => {
      if (!document.hidden)
        void api(account, 'read', { id: chat, through: last })
          .then(() => {
            // Back navigation can restore a snapshot taken before this read.
            // Never clear a newer message that arrived while it was in flight.
            cache.delete('Connections');
            setInbox((old) => old && ({
              ...old,
              connections: old.connections?.map((c) => c === current ? { ...c, unread: 0 } : c),
            }));
            window.dispatchEvent(new Event('inflix-read'));
          }).catch(() => {
          /* Retry with the next snapshot. */
        });
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [account, chat, last, current, profile, offset, preview, cache]);
  const self = data?.people[account];
  const who = profile ? data?.people[profile] : self;
  const post = typeof editing === 'object' ? editing : undefined;
  const video = post ? !!post.video : videoDraft;
  function chooseKind(next: boolean) {
    if (video === next) return;
    setVideoDraft(next);
    setTitle('');
  }
  const postSwipe = useTabSwipe(chooseKind);
  const empty = (
    <div className="ws-empty">
      <strong>
        {mine
          ? 'No active invitations'
          : section === 'Discovery'
            ? search
              ? 'No matching titles'
              : 'No invitations here yet'
            : section === 'Requests'
              ? 'No ' + (sent ? 'outgoing' : 'incoming') + ' requests'
              : 'No connections yet'}
      </strong>
      <p>{search ? 'Try another title or topic.' : description}</p>
    </div>
  );
  const partner = [...(data?.connections ?? []), ...(inbox?.connections ?? [])].find(
    (c) => c.partner === profile,
  );
  const connectionId = who?.connectionId || partner?.id;
  const detailIcons = {
    languages: Languages,
    preferences: CalendarClock,
    genres: Tags,
    favourites: Heart,
    bio: Film,
  };
  const profileView = who ? (
    <div className="ws-profile">
      <div className="ws-identity">
        {profile && <button aria-label="Close profile" onClick={() => visit('')}><ChevronLeft /></button>}
        {person(profile || account)}
        {!profile ? (
          <button onClick={() => edit('profile')}>
            <Pencil />
            Edit profile
          </button>
        ) : (
          profile !== account && <button aria-label="Profile options" onClick={() => setOptions({kind:'user', id:profile})}>
            <Ellipsis />
          </button>
        )}
      </div>
      {who.bio && <p>{who.bio}</p>}
      <dl>
        {keys.map((k) => {
          if (k === 'bio' || !who[k]) return null;
          const Icon = detailIcons[k];
          return (
            <div key={k} data-field={k}>
              <dt>
                <Icon />
                {profileFields[k]}
              </dt>
              <dd>
                {who[k]
                  .split(/[,;\n]/)
                  .map((v) => v.trim())
                  .filter(Boolean)
                  .map((v, i) => (
                    <span key={i}>{v}</span>
                  ))}
              </dd>
            </div>
          );
        })}
      </dl>
      <div className="ws-links">
        {[who.social, who.social2].map((link, i) => {
          if (!link || !URL.canParse(link)) return null;
          const url = new URL(link);
          if (url.protocol !== 'https:' || url.username || url.password) return null;
          return <a key={i} href={url.href} target="_blank" rel="noopener noreferrer nofollow ugc">
            {url.hostname.replace(/^www\./, '')} ↗
          </a>;
        })}
      </div>
      {!profile && section === 'My Profile' && !!data?.blocked?.length && (
        <details className="ws-blocked">
          <summary>Blocked users ({data.blocked.length})</summary>
          {data.blocked.map(user => (
            <div key={user.id}>
              <span>{user.name}</span>
              <button disabled={busy} onClick={() => choose({
                label: 'Unblock',
                prompt: 'Unblock ' + user.name + '? This won’t restore your previous connection.',
                run: () => act('unblock', user.id),
              })}>Unblock</button>
            </div>
          ))}
        </details>
      )}
    </div>
  ) : null;
  const examples = {
    bio: 'I love late-night movies',
    languages: 'English, Hindi',
    preferences: 'Weekends after 8 pm',
    genres: 'Comedy, sci-fi',
    favourites: 'Interstellar, Dark',
  };
  return (
    <>
      {editing && (
        <h2 className="ws-edit-heading">
          {editing === 'new' ? 'Create post' : editing === 'profile' ? 'Edit profile' : 'Edit post'}
        </h2>
      )}
      {posterView && (
        <dialog className="ws-viewer" aria-label={posterView.title}
          ref={(el) => { if (el && !el.open) el.showModal(); }}
          onCancel={() => viewPoster(undefined)}
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => { if (e.target === e.currentTarget) viewPoster(undefined); }}>
          <figure>
            <img src={posterView.src} alt={posterView.title} referrerPolicy="no-referrer" />
            <figcaption>{posterView.title}</figcaption>
          </figure>
        </dialog>
      )}
      {clearing && (
        <dialog
          className="ws-confirm ws-clear" data-danger="true"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          aria-label="Clear requests" aria-describedby="clear-request-info"
          onCancel={() => clearDialog(false)}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <h3>Clear requests?</h3>
          <p id="clear-request-info">
            This only clears your list. Pending requests stay active. Chats and connections stay untouched.
          </p>
          <div className="ws-scope" role="group" aria-label="Requests to clear">
            {['incoming', 'outgoing', 'both'].map((option) => (
              <button
                key={option}
                aria-pressed={scope === option}
                onClick={() => chooseScope(option)}
              >
                {option}
              </button>
            ))}
          </div>
          <div className="ws-actions">
            <button onClick={() => clearDialog(false)}>Cancel</button>
            <button
              onClick={() => {
                clearDialog(false);
                void act('clearRequests', '', { scope });
              }}
            >
              Clear requests
            </button>
          </div>
        </dialog>
      )}
      {options && (
        <dialog className="ws-confirm ws-options" aria-label="More actions"
          ref={el => { if (el && !el.open) el.showModal(); }}
          onCancel={() => setOptions(undefined)} onKeyDown={e => e.stopPropagation()}>
          {options.kind === 'chat' ? <>
            <button disabled={busy} onClick={() => {
              setOptions(undefined);
              void act('clearChat', options.id);
            }}>Clear chat</button>
          </> : <button className="ws-caution" onClick={() => choose({
            label: 'Report ' + options.kind,
            prompt: 'Are you sure you want to report this ' + options.kind + '?',
            report: true,
            run: reason => act('report', options.id, {kind: options.kind, reason}),
          })}>Report {options.kind}</button>}
          {options.kind === 'post' && <button onClick={() => {
            setOptions(undefined);
            void act('hide', options.id);
          }}>Ignore post</button>}
          {options.kind === 'user' && <>
            <button className="ws-caution" onClick={() => choose({
              label: 'Block user',
              prompt: 'Block this user? This ends your connection and prevents new requests.',
              run: () => act('block', options.id),
            })}>Block user</button>
            {options.id === profile && connectionId && <button onClick={() => choose({
              label: 'Remove friend',
              prompt: 'Remove this friend and delete the chat for both of you? You can reconnect through a new request.',
              run: () => act('remove', connectionId),
            })}>Remove friend</button>}
          </>}
          <button onClick={() => setOptions(undefined)}>Cancel</button>
        </dialog>
      )}
      {confirmation && (
        <dialog
          className="ws-confirm" data-danger="true"
          ref={(el) => {
            if (el && !el.open) el.showModal();
          }}
          aria-label={confirmation.label}
          onCancel={() => ask(undefined)}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <form onSubmit={e => {
            e.preventDefault();
            confirmation.run(String(new FormData(e.currentTarget).get('reason') || '').trim());
            ask(undefined);
          }}>
            <p>{confirmation.prompt}</p>
            {confirmation.report && <input name="reason" aria-label="Report reason" placeholder="What happened?"
              maxLength={300} required pattern=".*\S.*" />}
            <div className="ws-actions">
              <button type="button" onClick={() => ask(undefined)}>Cancel</button>
              <button type="submit">{confirmation.label}</button>
            </div>
          </form>
        </dialog>
      )}
      {section === 'Discovery' && !profile && (
        <div className="ws-search" inert={compactSearch}>
          <Search aria-hidden="true" />
          <input
            type="search"
            ref={discoverySearch}
            placeholder="Search movies, series and videos"
            aria-label="Search movies and series"
            value={query}
            maxLength={100}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      <div className="ws" role="region" aria-label={section} aria-busy={busy || waiting}
        onScroll={({ currentTarget }) => {
          if (section !== 'Discovery' || profile || preview) return;
          const top = currentTarget.scrollTop;
          currentTarget.classList.toggle('ws-scrolled', top > 1);
          const down = top > lastScroll.current;
          lastScroll.current = top;
          if (!compactSearch && down && top > 10) {
            discoverySearch.current?.blur();
            setCompactSearch(true);
          }
        }}
        onTouchStart={(e) => {
          if (!profile || section === 'Connections') return;
          e.stopPropagation();
          const point = e.touches[0];
          swipe.current = e.touches.length === 1 && e.currentTarget.clientWidth <= 740
            ? { x: point.clientX, y: point.clientY } : null;
        }}
        onTouchCancel={() => { swipe.current = null; }}
        onTouchEnd={(e) => {
          if (!profile || section === 'Connections') return;
          const start = swipe.current;
          swipe.current = null;
          const point = e.changedTouches[0];
          if (start && point && point.clientX - start.x >= Math.max(55, Math.abs(point.clientY - start.y) * 1.6))
            visit('');
        }}
      >
        {(error || offline) && (
          <button
            role="alert"
            onClick={() => {
              setError('');
              refresh((n) => n + 1);
            }}
          >
            {error || offline} · Refresh
          </button>
        )}
        {editing ? (
          <form
            {...(editing === 'new' ? postSwipe : {})}
            className={editing === 'profile' ? 'ws-form ws-editor' : 'ws-form'}
            onSubmit={submit}
          >
            {editing === 'profile' ? (
              <>
                <Photo viewer={self} initial={self?.photo} />
                <label>
                  World display name
                  <input
                    name="name"
                    placeholder="Alex"
                    required
                    maxLength={40}
                    defaultValue={self?.name}
                  />
                </label>
                <label>
                  Country
                  <select name="country" defaultValue={self?.country || ''}>
                    <option value="">Prefer not to say</option>
                    {countryOptions.map((code) => (
                      <option value={code} key={code}>
                        {flag(code)} {countries.of(code)}
                      </option>
                    ))}
                  </select>
                </label>
                {keys.map((k) => (
                  <label key={k} data-field={k}>
                    {profileFields[k]}
                    <input
                      placeholder={examples[k]}
                      name={k}
                      maxLength={160}
                      defaultValue={self?.[k]}
                    />
                  </label>
                ))}
                {(['social', 'social2'] as const).map((key, i) => (
                  <label key={key}>
                    Public social link {i + 1} · optional
                    <input type="url" name={key} maxLength={300} pattern="https://.+"
                      title="Use a full https:// link" defaultValue={self?.[key]}
                      placeholder={i ? 'https://discord.gg/…' : 'https://instagram.com/…'} />
                  </label>
                ))}
                <label className="ws-privacy">
                  Show online and last seen
                  <input
                    type="checkbox"
                    role="switch"
                    name="visible"
                    defaultChecked={self?.visible}
                  />
                </label>
              </>
            ) : (
              <>
                {!post && <div className="ws-kinds" role="group" aria-label="Post type">
                  {[false, true].map(isVideo => (
                    <button type="button" key={String(isVideo)} aria-pressed={video === isVideo}
                      onClick={() => chooseKind(isVideo)}>
                      {isVideo ? 'Video or live stream' : 'Movie or series'}
                    </button>
                  ))}
                </div>}
                <input type="hidden" name="video" value={video ? '1' : '0'} />
                <label>
                  {video ? 'Video, creator or topic' : 'Movie or series'}
                  <input
                    name="title"
                    placeholder={video ? 'IShowSpeed live, space facts…' : 'Interstellar'}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    readOnly={!!post}
                    value={post?.title ?? title}
                    maxLength={100}
                  />
                </label>
                <Photo
                  key={video ? 'video' : 'movie'}
                  source={video ? platform : undefined}
                  loading={video ? undefined : setFinding}
                  onChoose={post || video ? undefined : setTitle}
                  account={account}
                  initial={post?.poster}
                  title={post?.title || title}
                  poster
                />
                <div className="ws-pair">
                  <div className="ws-platform">
                    <label>
                      {video ? 'Platform' : 'Genre'}
                      <input name="genre" required maxLength={40} placeholder={video ? 'YouTube' : 'Sci-fi, Action'}
                        value={video ? platform : genre}
                        onChange={e => (video ? setPlatform : setGenre)(e.target.value)} />
                    </label>
                    <span className="ws-picker">
                      <ChevronDown aria-hidden="true" size={16} />
                      <select aria-label={video ? 'Choose a service' : 'Choose a category'} value=""
                        onChange={e => {
                          const choice = e.target.value;
                          if (video) return setPlatform(choice);
                          const entries = genre.split(',').map(item => item.trim()).filter(Boolean);
                          if (!entries.some(item => item.toLowerCase() === choice.toLowerCase()))
                            setGenre([...entries, choice].join(', '));
                        }}>
                        <option value="" disabled>{video ? 'Choose a service' : 'Add a genre'}</option>
                        {(video ? [...providers, 'Offline'] : genres).map(name =>
                          <option key={name} disabled={!video && genre.trim().replace(/,+$/, '').length + (genre.trim() ? 2 : 0) + name.length > 40}>{name}</option>)}
                      </select>
                    </span>
                  </div>
                  <label>
                    Language
                    <input
                      name="language"
                      placeholder="English"
                      required
                      maxLength={40}
                      defaultValue={post?.language}
                    />
                  </label>
                </div>
                <label>
                  Preferred time · optional
                  <input
                    name="preferred"
                    maxLength={60}
                    defaultValue={post?.preferred}
                    placeholder="Tonight at 8 pm IST"
                  />
                </label>
                <InvitationField initial={post?.invitation} video={video} />
                <small>Invitations expire 24 hours after posting.</small>
              </>
            )}
            <div className="ws-actions">
              <button type="button" onClick={() => edit(undefined)}>
                Cancel
              </button>
              <button className="primary" disabled={busy || finding}>
                {busy || finding ? (
                  <ButtonLoading message={finding ? 'Finding poster…' : 'Saving…'} />
                ) : editing === 'new' ? 'Publish' : 'Save changes'}
              </button>
            </div>
          </form>
        ) : (profile && section !== 'Connections') || section === 'My Profile' ? (
          showSkeleton ? <Skeleton shape="profile" message="Loading profile…" /> : profileView
        ) : (
          <>
            {mine && (
              <button
                className="ws-create"
                onClick={() => {
                  setTitle('');
                  setVideoDraft(false);
                  setPlatform('');
                  setGenre('');
                  edit('new');
                }}
              >
                <Plus />
                Create post
              </button>
            )}
            {showSkeleton && (mine || section === 'Discovery') && (
              <Skeleton shape={mine ? 'mine' : 'post'} message="Loading posts…" />
            )}
            {!showSkeleton && posts?.length === 0 && empty}
            {!showSkeleton && posts?.map((p) => (
              <article key={p.id} data-video={!!p.video || undefined} className={mine ? 'ws-card' : 'ws-card ws-discovery'}>
                {p.poster ? (
                  <button className="ws-poster" aria-label={'View poster for ' + p.title}
                    onClick={() => viewPoster({ src: p.poster!, title: p.title })}>
                    <img referrerPolicy="no-referrer" className="ws-poster" src={p.poster} alt={p.title} />
                  </button>
                ) : (
                  <div className="ws-poster" aria-hidden="true">
                    {p.video ? <Play /> : <Film />}
                  </div>
                )}
                <div className="ws-top">
                  {person(p.owner)}
                  <small>
                    <Clock3 />
                    {remaining(p.expires_at - now)} left
                  </small>
                  {!mine && (
                    <button aria-label="Post options" onClick={() => setOptions({kind:'post', id:p.id})}>
                      <ChevronDown size={16} strokeWidth={1.7} />
                    </button>
                  )}
                </div>
                <div className="ws-copy">
                  <Invitation text={p.invitation} />
                  <div className="ws-tags">
                    {mine ? (
                      <strong>{!!p.video && <VideoMark platform={p.genre} />}{p.title}</strong>
                    ) : (
                      <div className="ws-title">
                        <strong>
                          {p.video ? <VideoMark platform={p.genre} /> : <Clapperboard />}
                          <span>{p.title}</span>
                        </strong>
                      </div>
                    )}
                    <span className="ws-genre">{p.genre}</span>
                    <span>
                      <Languages />
                      {p.language}
                    </span>
                    {p.preferred && (
                      <span className="ws-time">
                        <CalendarClock />
                        {p.preferred}
                      </span>
                    )}
                  </div>
                </div>
                <div className="ws-actions">
                  {!mine && p.preferred && (
                    <span className="ws-schedule">
                      <CalendarClock />
                      {p.preferred}
                    </span>
                  )}
                  {mine ? (
                    <>
                      {!!p.pending && (
                        <small>
                          {p.pending} pending {p.pending === 1 ? 'request' : 'requests'}
                        </small>
                      )}
                      <button onClick={() => { setPlatform(p.video ? p.genre : ''); setGenre(p.video ? '' : p.genre); edit(p); }}>Edit</button>
                      <button
                        className="ws-delete"
                        onClick={() =>
                          ask({
                            label: 'Delete post',
                            prompt: 'Delete this post? Pending requests will expire.',
                            run: () => act('close', p.id),
                          })
                        }
                      >
                        Delete
                      </button>
                    </>
                  ) : (
                    <button
                      className="primary"
                      aria-disabled={busy || undefined}
                      disabled={interested === p.id || !!p.pending || !!p.connected}
                      data-requested={!!p.pending || interested === p.id}
                      onClick={() => act('interest', p.id)}
                    >
                      {p.connected ? (
                        <>
                          <UserCheck />
                          Connected
                        </>
                      ) : interested === p.id ? (
                        <ButtonLoading message="Sending request…" />
                      ) : p.pending ? (
                        'Requested'
                      ) : (
                        "I'm Interested"
                      )}
                    </button>
                  )}
                </div>
              </article>
            ))}

            {section === 'Requests' && (
              <div className="ws-actions ws-filters">
                <div className="ws-scope" role="group" aria-label="Request list">
                  <button
                    aria-pressed={!sent}
                    aria-description={counts.incoming ? `${counts.incoming} pending` : undefined}
                    onClick={() => switchRequests(false)}
                  >
                    Incoming <UnreadBadge count={counts.incoming} />
                  </button>
                  <button
                    aria-pressed={sent}
                    aria-description={counts.outgoing ? `${counts.outgoing} pending` : undefined}
                    onClick={() => switchRequests(true)}
                  >
                    Outgoing <UnreadBadge count={counts.outgoing} />
                  </button>
                </div>
                {!showSkeleton && !!requests?.length && (
                  <button
                    className="ws-clear-list"
                    disabled={busy}
                    onClick={() => {
                      chooseScope(sent ? 'outgoing' : 'incoming');
                      clearDialog(true);
                    }}
                  >
                    {pendingAction?.action === 'clearRequests' ? <ButtonLoading message="Clearing requests…" /> : 'Clear all'}
                  </button>
                )}
              </div>
            )}
            {showSkeleton && section === 'Requests' && (
              <Skeleton shape="request" message={sent ? 'Loading outgoing requests…' : 'Loading incoming requests…'} />
            )}
            {!showSkeleton && !requests?.length && requests && empty}
            {!showSkeleton && requests?.map((r) => {
              const status = r.status === 'Pending' && r.expires_at <= now ? 'Expired' : r.status;
              return (
                <article className="ws-row ws-request" key={r.id}>
                  {person(sent ? r.owner : r.sender)}
                  <strong className="ws-film">
                    <Clapperboard />
                    {r.title}
                  </strong>
                  <div className="ws-actions">
                    {pendingAction?.id === r.id ? (
                      <ButtonLoading message="Updating request…" />
                    ) : status !== 'Pending' ? (
                      <span className="ws-state" data-approved={status === 'Accepted'}>
                        {status === 'Accepted' ? 'Approved' : status}
                      </span>
                    ) : sent ? (
                      <>
                        <small>Pending</small>
                        <button className="ws-delete" onClick={() => act('cancel', r.id)}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button className="primary" onClick={() => act('accept', r.id)}>
                          Accept
                        </button>
                        <button className="ws-delete" onClick={() => act('decline', r.id)}>Decline</button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
            {section === 'Connections' && showSkeleton && <Skeleton shape="connection" message="Loading connections…" />}
            {section === 'Connections' && data && !showSkeleton && (
              <>
                {!inbox?.connections?.length && !listPage && !chat && empty}
                {!!(inbox?.connections?.length || listPage || chat) && (
                  <div
                    className="ws-inbox"
                    data-open={!!(chat || profile)}
                    onTouchStart={(e) => {
                      swipe.current = null;
                      if ((!chat && !profile) || busy || e.currentTarget.dataset.settling) return;
                      e.stopPropagation();
                      if (
                        e.touches.length !== 1 ||
                        (e.target as Element).closest('form') ||
                        (e.currentTarget.closest('.world-panel')?.clientWidth ?? 0) > 740
                      )
                        return;
                      swipe.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
                    }}
                    onTouchMove={(e) => {
                      const start = swipe.current;
                      if (!start) return;
                      const dx = e.touches[0].clientX - start.x,
                        dy = e.touches[0].clientY - start.y;
                      if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
                        settleBack(e.currentTarget, false);
                        return;
                      }
                      if (!profile || !chat) e.currentTarget.dataset.dragging = 'true';
                      e.currentTarget.style.setProperty('--back', Math.max(0, dx) + 'px');
                    }}
                    onTouchCancel={(e) => {
                      if (swipe.current) settleBack(e.currentTarget, false);
                    }}
                    onTouchEnd={(e) => {
                      const start = swipe.current;
                      if (!start) return;
                      const point = e.changedTouches[0];
                      settleBack(
                        e.currentTarget,
                        !!point &&
                          point.clientX - start.x >=
                            Math.max(55, Math.abs(point.clientY - start.y) * 1.6),
                      );
                    }}
                  >
                    <div className="ws-list">
                      {inbox?.connections?.map((c) => {
                        const partner = inbox.people[c.partner] || { name: 'Viewer' };
                        const unread = !!c.unread && !(chat === c.id && !offset && last && current);
                        const date = c.activity ? new Date(c.activity) : null;
                        const time =
                          date &&
                          (date.toDateString() === new Date(now).toDateString()
                            ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                            : date.toLocaleDateString([], { month: 'short', day: 'numeric' }));
                        return (
                          <article
                            className="ws-conversation"
                            data-selected={chat === c.id}
                            data-unread={unread}
                            key={c.id}
                          >
                            <button
                              className="ws-avatar"
                              aria-label={'View profile of ' + partner.name}
                              onClick={() => visit(c.partner)}
                            >
                              <Avatar person={partner} />
                            </button>
                            <button
                              className="ws-chat-link"
                              aria-label={
                                'Open chat with ' + partner.name + (unread ? ', unread' : '')
                              }
                              aria-description={unread ? `${c.unread} unread messages` : undefined}
                              onClick={() => selectChat(c.id)}
                            >
                              <strong>{partner.name}</strong>
                              {date && <time dateTime={date.toISOString()}>{time}</time>}
                              <span>
                                {c.preview ? (
                                  (c.author === account ? 'You · ' : '') + c.preview
                                ) : partner.seen ? (
                                  now - partner.seen < 90000 ? (
                                    <span className="ws-online">Online</span>
                                  ) : (
                                    'Offline'
                                  )
                                ) : (
                                  'Start a conversation'
                                )}
                              </span>
                              {unread && <UnreadBadge count={c.unread ?? 0} />}
                            </button>
                          </article>
                        );
                      })}
                      <div className="ws-actions">
                        {listPage > 0 && (
                          <button onClick={() => setListPage(listPage - 12)}>Previous</button>
                        )}
                        {inbox?.more && (
                          <button onClick={() => setListPage(listPage + 12)}>Next</button>
                        )}
                      </div>
                    </div>
                    {profile ? (
                      <div className="ws-partner">{profileView}</div>
                    ) : (
                      chat && (
                        <div className="ws-thread" data-thread={chat} key={chat}>
                          <div className="ws-actions">
                            {current && person(current.partner)}
                            <button
                              type="button"
                              className="ws-chat-options"
                              aria-label="Chat options"
                              onClick={() => setOptions({kind:'chat', id:chat})}
                            >
                              <Ellipsis />
                            </button>
                          </div>
                          <div className="ws-log" role="log">
                            {waiting && <Skeleton shape="chat" message="Loading conversation…" />}
                            {[...(waiting ? [] : data?.messages ?? []), ...outbox]
                              .filter((m) => m.connection === chat && m.expires_at > now)
                              .map((m) => (
                                <div key={m.id} className={m.sender === account ? 'own' : ''}>
                                  <MessageReactions viewer={account} reactions={m.reactions}
                                    onSelect={emoji => act('react', m.connection, {messageId:m.id, emoji})}>
                                  {m.room ? (
                                    <a
                                      href={'/room/' + m.room}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                    >
                                      {m.body} · {m.room}
                                    </a>
                                  ) : (
                                    m.body
                                  )}
                                  <small>
                                    {new Date(m.created_at).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </small>
                                  </MessageReactions>
                                </div>
                              ))}
                            <div ref={end} />
                          </div>

                          <small>Messages disappear after 24 hours.</small>
                          <form
                            className="ws-compose"
                            onMouseDown={(e) => {
                              if ((e.target as Element).closest('button')) e.preventDefault();
                            }}
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (!draft.trim()) return;
                              showEmoji(false);
                              void sendMessage();
                            }}
                            onKeyDown={(e) => {
                              if (emoji && e.key === 'Escape') {
                                e.stopPropagation();
                                showEmoji(false);
                                input.current?.focus();
                              }
                            }}
                            onBlur={(e) => {
                              if (!e.currentTarget.contains(e.relatedTarget)) showEmoji(false);
                            }}
                          >
                            {emoji && (
                              <div className="ws-emoji" role="group" aria-label="Emoji">
                                {[
                                  '😀',
                                  '😂',
                                  '🥹',
                                  '😍',
                                  '😎',
                                  '🤔',
                                  '😭',
                                  '😅',
                                  '🙌',
                                  '👍',
                                  '👏',
                                  '❤️',
                                  '🔥',
                                  '✨',
                                  '🍿',
                                  '🎬',
                                  '👀',
                                  '🚀',
                                ].map((icon) => (
                                  <button
                                    key={icon}
                                    type="button"
                                    onClick={() => {
                                      const el = input.current;
                                      if (!el) return;
                                      const at = el.selectionStart ?? draft.length;
                                      const value =
                                        draft.slice(0, at) +
                                        icon +
                                        draft.slice(el.selectionEnd ?? at);
                                      if (value.length > 1500) return;
                                      write(value);
                                      showEmoji(false);
                                      el.focus();
                                      requestAnimationFrame(() =>
                                        el.setSelectionRange(at + icon.length, at + icon.length),
                                      );
                                    }}
                                  >
                                    {icon}
                                  </button>
                                ))}
                              </div>
                            )}
                            <button
                              type="button"
                              aria-label="Choose emoji"
                              aria-expanded={emoji}
                              onClick={() => showEmoji(!emoji)}
                            >
                              <Smile />
                            </button>
                            <input
                              ref={input}
                              readOnly={busy}
                              enterKeyHint="send"
                              aria-label="Private message"
                              placeholder="Write a message"
                              maxLength={1500}
                              value={draft}
                              onChange={(e) => write(e.target.value)}
                              onFocus={() => showEmoji(false)}
                            />
                            <button
                              disabled={!current || busy || !draft.trim()}
                              aria-label="Send message"
                            >
                              <ArrowUp />
                            </button>
                          </form>
                        </div>
                      )
                    )}
                  </div>
                )}
              </>
            )}
            {!waiting && (section !== 'Connections' || chat) && (offset > 0 || data?.more) && (
              <div className="ws-actions">
                {offset > 0 && (
                  <button onClick={() => page(Math.max(0, offset - (chat ? 100 : 12)))}>
                    {chat ? 'Newer' : 'Previous'}
                  </button>
                )}
                {data?.more && (
                  <button onClick={() => page(offset + (chat ? 100 : 12))}>
                    {chat ? 'Older' : 'Next'}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
