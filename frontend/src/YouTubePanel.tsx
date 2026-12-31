import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import {
  ExternalLink,
  Search,
  Play,
  Plus,
  Check,
  ArrowLeft,
  MessageCircle,
  ChevronDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { request } from './lib';
import { youtubeId } from './youtube';
import type { Room } from './types';
import './YouTubePanel.css';

type Video = {
  id: string;
  title: string;
  channel: string;
  views?: string;
  duration: string;
  live: boolean;
  url?: string;
  thumbnail?: string;
  channelId?: string;
  offline?: boolean;
  game?: string;
};
type Comment = {
  id: string;
  author: string;
  text: string;
  avatar: string;
  date: string;
  likes: number;
  replies: number;
};
type Results<T> = { items: T[]; next?: string | number };
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const link = (id: string) => 'https://www.youtube.com/watch?v=' + id;
function duration(v: Video) {
  if (v.live) return 'LIVE';
  const parts = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(v.duration);
  if (!parts) return '';
  const [, d = 0, h = 0, m = 0, s = 0] = parts;
  const hours = Number(d) * 24 + Number(h);
  return [hours || null, Number(m), Number(s)]
    .filter((x) => x !== null)
    .map((x, i) => String(x).padStart(i ? 2 : 1, '0'))
    .join(':');
}
function browse<T>(args: object) {
  return request<Results<T>>('youtube:browse', args, 14000);
}
function play(v: Video, after?: { id: string; revision: number }) {
  return request('youtube:play', { video: v.id, title: v.title.slice(0, 100), after });
}

function YouTubeMark({ width = 22 }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 28 20" width={width} height={(width * 20) / 28}>
      <path
        fill="currentColor"
        d="M27.4 3.1A3.5 3.5 0 0 0 25 .65C22.8 0 14 0 14 0S5.2 0 3 .65A3.5 3.5 0 0 0 .6 3.1C0 5.3 0 10 0 10s0 4.7.6 6.9A3.5 3.5 0 0 0 3 19.35C5.2 20 14 20 14 20s8.8 0 11-.65a3.5 3.5 0 0 0 2.4-2.45C28 14.7 28 10 28 10s0-4.7-.6-6.9Z"
      />
      <path fill={width === 22 ? 'white' : '#171922'} d="M11.2 5.8v8.4l7.3-4.2Z" />
    </svg>
  );
}

const providers = ['YouTube', 'Vimeo', 'Twitch'] as const;
type Provider = (typeof providers)[number];
export type DiscoveryTab = false | Provider;

export function ProviderMark({ provider }: { provider: Provider }) {
  if (provider === 'YouTube') return <YouTubeMark />;
  return (
    <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="currentColor">
      {provider === 'Vimeo' ? (
        <path d="M23.98 6.42c-.11 2.34-1.74 5.56-4.9 9.65-3.27 4.27-6.03 6.4-8.29 6.4-1.4 0-2.58-1.29-3.55-3.87L5.3 11.5C4.58 8.91 3.81 7.62 3 7.62c-.18 0-.81.38-1.89 1.13L0 7.3l3.51-3.12C5.09 2.81 6.28 2.1 7.07 2.03c1.87-.18 3.02 1.09 3.45 3.82.47 2.94.79 4.77.97 5.48.54 2.44 1.13 3.66 1.78 3.66.5 0 1.26-.79 2.26-2.37 1-1.58 1.54-2.78 1.61-3.6.15-1.37-.39-2.05-1.61-2.05-.58 0-1.17.13-1.78.38 1.18-3.88 3.44-5.76 6.78-5.65 2.47.07 3.62 1.65 3.45 4.72Z" />
      ) : (
        <path
          fillRule="evenodd"
          d="M5 1h18v13l-5 5h-4l-5 5v-5H2V6zm2 2v13h4v3l3-3h4l3-3V3zm5 3h2v6h-2zm5 0h2v6h-2z"
        />
      )}
    </svg>
  );
}

export function YouTubeTabs({
  count,
  open,
  toggle,
}: {
  count: number;
  open: DiscoveryTab;
  toggle: (value: DiscoveryTab) => void;
}) {
  return (
    <div className="yt-tabs" data-open={open || 'queue'}>
      <button aria-pressed={!open} onClick={() => toggle(false)}>
        Queue ({count})
      </button>
      {providers.map((name) => (
        <button
          key={name}
          aria-label={name}
          title={name}
          aria-pressed={open === name}
          onClick={() => toggle(name)}
        >
          <ProviderMark provider={name} />
        </button>
      ))}
    </div>
  );
}

export type VimeoSession = {
  term: string;
  query: string;
  top: number;
  results?: Results<Video>;
};

function Feed<T extends { id: string }>({
  args,
  provider = 'YouTube',
  cache,
  render,
}: {
  provider?: Provider;
  cache?: { results?: Results<T> };
  args: { mode: string; parent?: string };
  render: (item: T) => React.ReactNode;
}) {
  const [data, set] = useState<Results<T>>(cache?.results ?? { items: [] });
  const [busy, wait] = useState(!cache?.results),
    [error, fail] = useState('');
  const serial = useRef(0);
  async function load(page?: string | number) {
    const id = ++serial.current;
    wait(true);
    fail('');
    try {
      const result =
        provider === 'YouTube'
          ? await browse<T>({ ...args, page })
          : await request<Results<T>>('provider:browse', { ...args, page }, 14000);
      if (serial.current === id)
        set((prev) => ({
          next: result.next,
          items: [
            ...new Map([...prev.items, ...result.items].map((item) => [item.id, item])).values(),
          ],
        }));
    } catch (e) {
      if (serial.current === id) fail((e as Error).message);
    } finally {
      if (serial.current === id) wait(false);
    }
  }
  useLayoutEffect(() => {
    if (cache && !busy && !error) cache.results = data;
  }, [cache, data, busy, error]);
  useEffect(() => {
    if (cache?.results) return;
    void load();
    return () => {
      serial.current++;
    };
  }, []);
  return (
    <>
      {data.items.map((item) => (
        <div key={item.id}>{render(item)}</div>
      ))}
      {busy ? (
        <div
          role="status"
          aria-label={'Loading ' + provider}
          className="yt-loading"
          data-mode={args.mode}
        >
          {Array.from({ length: data.items.length || args.mode === 'replies' ? 1 : 3 }, (_, i) => (
            <div key={i} aria-hidden="true">
              <i />
              <span />
              <b />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="yt-note" role="status">
          {error} <button onClick={() => load(data.next)}>Retry</button>
        </div>
      ) : data.next ? (
        <button className="yt-more" onClick={() => load(data.next)}>
          Load more <ChevronDown size={14} />
        </button>
      ) : !data.items.length ? (
        <p className="yt-note">Nothing to show here yet.</p>
      ) : null}
    </>
  );
}
function CommentRow({ item: c }: { item: Comment }) {
  const [open, toggle] = useState(false);
  return (
    <article className="yt-comment">
      <span className="yt-avatar" aria-hidden="true">
        {Array.from(c.author.replace(/^@/, ''))[0]?.toUpperCase()}
        {c.avatar && (
          <img
            alt=""
            loading="lazy"
            src={c.avatar}
            onError={(e) => {
              e.currentTarget.hidden = true;
            }}
          />
        )}
      </span>
      <div>
        <strong>{c.author}</strong> <small>{new Date(c.date).toLocaleDateString()}</small>
        <p>{c.text}</p>
        <small>
          <ThumbsUp size={12} /> {compact.format(c.likes)}
        </small>
        {!!c.replies && (
          <button aria-expanded={open} onClick={() => toggle(!open)}>
            {open ? 'Hide replies' : c.replies === 1 ? '1 reply' : c.replies + ' replies'}
          </button>
        )}
        {open && (
          <Feed<Comment>
            args={{ mode: 'replies', parent: c.id }}
            render={(item) => <CommentRow item={item} />}
          />
        )}
      </div>
    </article>
  );
}
type Props = {
  vimeo?: VimeoSession;
  provider: Provider;
  toggle: (value: DiscoveryTab) => void;
  room: Room;
  host: boolean;
  auto: boolean;
  setAuto: (v: boolean) => void;
  canControl: boolean;
  canAdd: boolean;
  notify: (s: string) => void;
};
export function YouTubePanel({
  vimeo,
  provider,
  toggle,
  room,
  host,
  auto,
  setAuto,
  canControl,
  canAdd,
  notify,
}: Props) {
  const youtube = provider === 'YouTube';
  const [channel, setChannel] = useState<Video | null>(null);
  const current = room.playlist.find((m) => m.id === room.currentId);
  const liveChannel =
    provider === 'Twitch' &&
    current?.url.match(/^https?:\/\/(?:(?:www|m)\.)?twitch\.tv\/(\w+)\/?(?:[?#].*)?$/i)?.[1];
  const [chatChannel, setChatChannel] = useState('');
  const chatOpen = !!liveChannel && chatChannel === liveChannel;
  useEffect(() => setChatChannel(''), [liveChannel]);
  const id = youtube && youtubeId(current?.url || '');
  const [term, type] = useState(vimeo?.term ?? ''),
    [query, search] = useState(vimeo?.query ?? '');
  function submit(value: string) {
    setChatChannel('');
    if (vimeo && vimeo.query !== value) {
      vimeo.query = value;
      vimeo.top = 0;
      vimeo.results = undefined;
    }
    search(value);
  }
  const [mode, select] = useState<'related' | 'channel' | 'comments'>('related');
  const [order, sort] = useState('relevance'),
    [pending, mark] = useState('');
  const args =
    provider === 'Vimeo'
      ? { mode: 'vimeo', q: query }
      : provider === 'Twitch'
        ? channel
          ? { mode: 'vod', channel: channel.channelId }
          : { mode: 'twitch', q: query || undefined }
        : query
          ? { mode: 'search', q: query }
          : { mode, id, order: mode === 'comments' ? order : undefined };
  const feedKey = JSON.stringify(args);
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    scroll.current?.scrollTo(0, vimeo?.top ?? 0);
  }, [feedKey, vimeo]);
  const queued = new Set(room.playlist.map((m) => youtubeId(m.url)));
  const comments = !query && mode === 'comments' && id;
  function reset() {
    setChannel(null);
    submit('');
    if (vimeo) vimeo.term = '';
    type('');
    select('related');
  }
  async function choose(v: Video, now: boolean) {
    if (v.offline) {
      setChannel(v);
      return;
    }
    mark(v.id);
    try {
      if (now) {
        if (v.url) await request('provider:play', { url: v.url, title: v.title.slice(0, 100) });
        else {
          await play(v);
          reset();
        }
      } else {
        await request('media:add', {
          kind: 'video',
          title: v.title.slice(0, 100),
          url: v.url ?? link(v.id),
        });
        notify('Added to your shared queue.');
      }
    } catch (e) {
      notify((e as Error).message);
    } finally {
      mark('');
    }
  }
  return (
    <div className="yt-view" data-live-chat={chatOpen}>
      <div
        className="yt-scroll"
        ref={scroll}
        onScroll={(e) => {
          if (vimeo) vimeo.top = e.currentTarget.scrollTop;
          e.currentTarget.classList.toggle('is-scrolled', e.currentTarget.scrollTop > 4);
        }}
      >
        <div className="yt-bar">
          <div className="yt-head">
            <YouTubeTabs count={room.playlist.length} open={provider} toggle={toggle} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                setChannel(null);
                submit(term.trim());
                select('related');
              }}
            >
              <button
                aria-label={'Search ' + provider}
                type="submit"
                onClick={(e) => {
                  if (!term.trim()) {
                    e.preventDefault();
                    e.currentTarget.form?.querySelector('input')?.focus();
                  }
                }}
              >
                <Search size={17} />
              </button>
              <input
                aria-label={'Search ' + provider}
                type="search"
                spellCheck={false}
                placeholder="Search"
                maxLength={100}
                value={term}
                onChange={(e) => {
                  if (vimeo) vimeo.term = e.target.value;
                  type(e.target.value);
                }}
              />
              {(term || query) && (
                <button type="button" aria-label="Clear search" onClick={reset}>
                  <X size={16} />
                </button>
              )}
            </form>
          </div>
          {provider === 'Twitch' && (
            <div className="yt-tools">
              {chatOpen ? (
                <button onClick={() => setChatChannel('')}>
                  <ArrowLeft size={15} /> Live chat · {liveChannel}
                </button>
              ) : channel ? (
                <button onClick={() => setChannel(null)}>
                  <ArrowLeft size={15} />
                  {channel.channel} videos
                </button>
              ) : (
                <span>
                  {query ? 'Channels' : 'Live now'}
                  {!liveChannel && ' · Search by channel'}
                </span>
              )}
              {liveChannel && !chatOpen && (
                <button onClick={() => setChatChannel(liveChannel)}>
                  <MessageCircle size={15} /> Live chat
                </button>
              )}
            </div>
          )}
          {id && !query && (
            <div className="yt-tools" key={feedKey}>
              {comments ? (
                <>
                  <button onClick={reset}>
                    <ArrowLeft size={15} /> Comments
                  </button>
                  <button onClick={() => sort(order === 'time' ? 'relevance' : 'time')}>
                    {order === 'time' ? 'Newest' : 'Top comments'} <ChevronDown size={13} />
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => select(mode === 'related' ? 'channel' : 'related')}>
                    {mode === 'related' ? 'Suggested' : 'More from channel'}{' '}
                    <ChevronDown size={13} />
                  </button>
                  <button onClick={() => select('comments')}>
                    <MessageCircle size={15} /> Comments
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {youtube && !room.supportsYouTube ? (
          <div className="yt-note" role="status">
            This room server needs an update for YouTube discovery. You can still add a link in
            Queue.
          </div>
        ) : query || id || provider === 'Twitch' ? (
          comments ? (
            <Feed<Comment>
              key={feedKey}
              args={args}
              render={(item) => <CommentRow item={item} />}
            />
          ) : (
            <Feed<Video>
              cache={vimeo}
              provider={provider}
              key={feedKey}
              args={args}
              render={(v) => {
                const added = v.url ? room.playlist.some((m) => m.url === v.url) : queued.has(v.id);
                const active = v.url ? current?.url === v.url : v.id === id;
                return (
                  <article className="yt-video">
                    <button
                      className="yt-main"
                      disabled={!v.offline && (!canControl || !!pending || active)}
                      aria-label={(v.offline ? 'Videos by ' : 'Play now: ') + v.title}
                      onClick={() => choose(v, true)}
                    >
                      <span className="yt-thumb">
                        {v.url && !v.thumbnail ? (
                          <ProviderMark provider={provider} />
                        ) : (
                          <img
                            src={v.thumbnail ?? 'https://i.ytimg.com/vi/' + v.id + '/mqdefault.jpg'}
                            loading="lazy"
                            alt=""
                          />
                        )}
                        <small>{v.offline ? 'Offline' : duration(v)}</small>
                        {canControl && !v.offline && <Play size={18} />}
                      </span>
                      <span className="yt-copy">
                        <strong>{v.title}</strong>
                        <small>
                          {v.offline ? 'Browse videos' : v.channel}
                          {v.game && ' · ' + v.game}
                          {v.views != null &&
                            ' · ' + compact.format(+v.views) + (v.live ? ' watching' : ' views')}
                        </small>
                      </span>
                    </button>
                    {v.channelId && !v.offline && (
                      <button
                        className="provider-videos"
                        aria-label={'Videos by ' + v.channel}
                        onClick={() => setChannel(v)}
                      >
                        Videos
                      </button>
                    )}
                    {v.url && (
                      <a
                        className="provider-source"
                        aria-label={'Open on ' + provider + ': ' + v.title}
                        href={v.url}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink size={14} />
                      </a>
                    )}
                    {canAdd && !v.offline && (
                      <button
                        className="yt-add"
                        aria-label={(added ? 'Queued: ' : 'Add to queue: ') + v.title}
                        disabled={added || !!pending}
                        onClick={() => choose(v, false)}
                      >
                        {added ? <Check size={15} /> : <Plus size={17} />}
                      </button>
                    )}
                  </article>
                );
              }}
            />
          )
        ) : (
          <div className="yt-note">
            <div className="yt-empty-mark">
              {youtube ? <YouTubeMark width={25} /> : <ProviderMark provider={provider} />}
            </div>
            <p>Search for your favourite {provider} videos here.</p>
          </div>
        )}
      </div>
      {chatOpen && (
        <iframe
          className="twitch-live-chat"
          title={'Twitch live chat for ' + liveChannel}
          src={`https://www.twitch.tv/embed/${liveChannel}/chat?parent=${encodeURIComponent(location.hostname)}&darkpopout`}
        />
      )}
      {youtube && host && room.supportsYouTube && (id || query) && (
        <button
          className="yt-auto"
          data-searching={!!query}
          role="switch"
          aria-checked={auto}
          onClick={() => setAuto(!auto)}
        >
          Autoplay <span />
        </button>
      )}
    </div>
  );
}

export function UpNext({
  room,
  revision,
  cancel,
  notify,
}: {
  room: Room;
  revision: number;
  cancel: () => void;
  notify: (s: string) => void;
}) {
  const [clip, set] = useState<Video>(),
    [seconds, tick] = useState(8);
  const current = room.currentId!;
  const latest = useRef({ cancel, notify });
  latest.current = { cancel, notify };
  useEffect(() => {
    let active = true;
    const seen = new Set(room.playlist.map((m) => youtubeId(m.url)));
    const id = youtubeId(room.playlist.at(-1)!.url);
    const normalize = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const titles = new Set(room.playlist.map((m) => normalize(m.title)));
    async function findNext() {
      for (const mode of ['related', 'channel']) {
        const result = await browse<Video>({ mode, id });
        if (!active) return;
        const next = result.items.find(
          (v) => !seen.has(v.id) && !v.live && !titles.has(normalize(v.title)),
        );
        if (next) {
          set(next);
          return;
        }
      }
      throw new Error('No new suggestions available.');
    }
    void findNext().catch((e) => {
      if (active) {
        latest.current.cancel();
        latest.current.notify(e.message);
      }
    });
    return () => {
      active = false;
    };
  }, [current, revision]);
  useEffect(() => {
    if (!clip) return;
    if (seconds === 0) {
      latest.current.cancel();
      void play(clip, { id: current, revision }).catch((e) => latest.current.notify(e.message));
      return;
    }
    const timer = setTimeout(() => tick(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds, clip, current, revision]);
  return (
    <div className="yt-next">
      <span>
        {clip ? 'Up next in ' + seconds + 's · ' + clip.title : 'Finding the next video…'}
      </span>
      <button onClick={cancel}>Cancel</button>
    </div>
  );
}
