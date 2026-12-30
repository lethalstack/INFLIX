import { useState, useEffect, useRef } from 'react';
import {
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
type Results<T> = { items: T[]; next?: string };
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

export function YouTubeTabs({
  count,
  open,
  toggle,
}: {
  count: number;
  open: boolean;
  toggle: (value: boolean) => void;
}) {
  return (
    <div className="yt-tabs" data-open={open}>
      <button aria-pressed={!open} onClick={() => toggle(false)}>
        Queue ({count})
      </button>
      <button aria-label="YouTube" title="YouTube" aria-pressed={open} onClick={() => toggle(true)}>
        <YouTubeMark />
      </button>
    </div>
  );
}

function Feed<T extends { id: string }>({
  args,
  render,
}: {
  args: { mode: string; parent?: string };
  render: (item: T) => React.ReactNode;
}) {
  const [data, set] = useState<Results<T>>({ items: [] });
  const [busy, wait] = useState(true),
    [error, fail] = useState('');
  const serial = useRef(0);
  async function load(page?: string) {
    const id = ++serial.current;
    wait(true);
    fail('');
    try {
      const result = await browse<T>({ ...args, page });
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
  useEffect(() => {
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
          aria-label="Loading YouTube"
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
  toggle: (value: boolean) => void;
  room: Room;
  host: boolean;
  auto: boolean;
  setAuto: (v: boolean) => void;
  canControl: boolean;
  canAdd: boolean;
  notify: (s: string) => void;
};
export function YouTubePanel({
  toggle,
  room,
  host,
  auto,
  setAuto,
  canControl,
  canAdd,
  notify,
}: Props) {
  const id = youtubeId(room.playlist.find((m) => m.id === room.currentId)?.url || '');
  const [term, type] = useState(''),
    [query, search] = useState('');
  const [mode, select] = useState<'related' | 'channel' | 'comments'>('related');
  const [order, sort] = useState('relevance'),
    [pending, mark] = useState('');
  const args = query
    ? { mode: 'search', q: query }
    : { mode, id, order: mode === 'comments' ? order : undefined };
  const feedKey = JSON.stringify(args);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
  }, [feedKey]);
  const queued = new Set(room.playlist.map((m) => youtubeId(m.url)));
  const comments = !query && mode === 'comments' && id;
  function reset() {
    search('');
    type('');
    select('related');
  }
  async function choose(v: Video, now: boolean) {
    mark(v.id);
    try {
      if (now) {
        await play(v);
        reset();
      } else {
        await request('media:add', {
          kind: 'video',
          title: v.title.slice(0, 100),
          url: link(v.id),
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
    <div className="yt-view">
      <div
        className="yt-scroll"
        ref={scroll}
        onScroll={(e) =>
          e.currentTarget.classList.toggle('is-scrolled', e.currentTarget.scrollTop > 4)
        }
      >
        <div className="yt-bar">
          <div className="yt-head">
            <YouTubeTabs count={room.playlist.length} open toggle={toggle} />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                search(term.trim());
                select('related');
              }}
            >
              <button
                aria-label="Search YouTube"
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
                aria-label="Search YouTube"
                type="search"
                spellCheck={false}
                placeholder="Search"
                maxLength={100}
                value={term}
                onChange={(e) => type(e.target.value)}
              />
              {(term || query) && (
                <button type="button" aria-label="Clear search" onClick={reset}>
                  <X size={16} />
                </button>
              )}
            </form>
          </div>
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
        {!room.supportsYouTube ? (
          <div className="yt-note" role="status">
            This room server needs an update for YouTube discovery. You can still add a link in
            Queue.
          </div>
        ) : query || id ? (
          comments ? (
            <Feed<Comment>
              key={feedKey}
              args={args}
              render={(item) => <CommentRow item={item} />}
            />
          ) : (
            <Feed<Video>
              key={feedKey}
              args={args}
              render={(v) => {
                const added = queued.has(v.id);
                return (
                  <article className="yt-video">
                    <button
                      className="yt-main"
                      disabled={!canControl || !!pending || v.id === id}
                      aria-label={'Play now: ' + v.title}
                      onClick={() => choose(v, true)}
                    >
                      <span className="yt-thumb">
                        <img
                          src={'https://i.ytimg.com/vi/' + v.id + '/mqdefault.jpg'}
                          loading="lazy"
                          alt=""
                        />
                        <small>{duration(v)}</small>
                        {canControl && <Play size={18} />}
                      </span>
                      <span className="yt-copy">
                        <strong>{v.title}</strong>
                        <small>
                          {v.channel}
                          {v.views && ' · ' + compact.format(+v.views) + ' views'}
                        </small>
                      </span>
                    </button>
                    {canAdd && (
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
              <YouTubeMark width={25} />
            </div>
            <p>Search for your favourite YouTube videos here.</p>
          </div>
        )}
      </div>
      {host && room.supportsYouTube && (id || query) && (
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
