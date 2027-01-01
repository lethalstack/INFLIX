import '../touch-fields.css';
import { createRoot } from 'react-dom/client';
import { useState, useEffect, useRef } from 'react';
import {
  Menu,
  LayoutDashboard,
  Users,
  MonitorPlay,
  Globe2,
  ShieldAlert,
  Inbox,
  Bell,
  Activity,
  History,
  LogOut,
  RefreshCw,
  ArrowLeft,
  ArrowRight,
  Search,
  LockKeyhole,
  X,
} from 'lucide-react';
import './style.css';

const icons = {
  Overview: LayoutDashboard,
  Users,
  Rooms: MonitorPlay,
  World: Globe2,
  Reports: ShieldAlert,
  Support: Inbox,
  Notifications: Bell,
  Health: Activity,
  Activity: History,
};
type Section = keyof typeof icons;
type Row = Record<string, string | number | null>;
type Data = {
  roomTracking?: 'Missing' | 'Stale' | 'Ready';
  stats?: Row;
  rows: Row[];
  more?: boolean;
  trend?: { d: string; active: number; registrations: number }[];
  platforms?: Row[];
  issues?: Row[];
};
const notes: Record<Section, string> = {
  Overview: 'Signed-in activity · Online within 3 minutes · India time',
  Users:
    'Online first (last 3 minutes) · Sorted by recent activity or signup · Room counts cover 31 days.',
  Rooms: 'Anonymous rooms · Sampled once a minute · Play time is an estimate.',
  World: 'Public posts and community activity',
  Reports: 'Only evidence submitted for review is shown here.',
  Support: 'Contact, feedback, copyright and child safety submissions',
  Notifications:
    'Push outcomes today (IST) and retained email jobs. Accepted means the provider took the request.',
  Health: 'Latest server checks · Configuration alone does not confirm provider availability.',
  Activity: 'Owner sign-ins and moderation actions · 90-day history',
};
const format = (k: string, v: Row[string]) =>
  v &&
  [
    'Time',
    'Last seen',
    'Checked',
    'Posted',
    'Next attempt',
    'Received',
    'Started',
    'Joined',
  ].includes(k)
    ? new Date(Number(v) * 1000).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : (v ?? '—');
async function request(body: object) {
  const r = await fetch('/api/admin', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-INFLIX-Admin': '1' },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (r.status === 401) throw Error('expired');
  if (!r.ok) throw Error(data.error || 'Unable to load data.');
  return data;
}
const brand = (
  <div className="brand">
    INFLIX <small>Admin</small>
  </div>
);
function Login({ done }: { done: () => void }) {
  const target = useRef<HTMLDivElement>(null);
  const [credential, set] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const script = document.createElement('script');
    async function start() {
      try {
        const { nonce, clientId } = await request({ action: 'challenge' });
        if (cancelled) return;
        if (!window.google) {
          await new Promise<void>((resolve, reject) => {
            script.src = 'https://accounts.google.com/gsi/client';
            script.onload = () => resolve();
            script.onerror = () => reject(Error('Google Sign-In could not load.'));
            document.head.append(script);
          });
        }
        if (!target.current || cancelled || !window.google) return;
        const config = {
          client_id: clientId,
          nonce,
          callback: ({ credential }: { credential: string }) => set(credential),
        };
        window.google.accounts.id.initialize(config);
        window.google.accounts.id.renderButton(target.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          width: Math.min(300, target.current.clientWidth),
          logo_alignment: 'left',
        });
      } catch (e) {
        fail((e as Error).message);
      }
    }
    void start();
    return () => {
      cancelled = true;
      script.remove();
    };
  }, []);
  return (
    <main className="gate">
      <section>
        {brand}
        <LockKeyhole size={26} />
        <h1>{credential ? 'Verify sign-in' : 'Owner access'}</h1>
        <p>
          {credential
            ? 'Enter the six-digit code from your authenticator.'
            : 'Use your authorized Google account to continue.'}
        </p>
        <div className="googleSignIn" ref={target} hidden={!!credential} />
        {credential && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const code = new FormData(form).get('code');
              wait(true);
              try {
                await request({ action: 'login', credential, code });
                done();
              } catch (e) {
                fail((e as Error).message);
                form.reset();
              } finally {
                wait(false);
              }
            }}
          >
            <input
              autoFocus
              name="code"
              aria-label="Authenticator code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoComplete="one-time-code"
            />
            <button className="primary" disabled={busy}>
              Verify
            </button>
          </form>
        )}
        {error && <p role="alert">{error}</p>}
        {(error || credential) && <button onClick={() => location.reload()}>Start over</button>}
      </section>
    </main>
  );
}
const ranges = { '24h': '24 hours', '7d': '7 days', '30d': '30 days', all: 'All time' };
type Period = keyof typeof ranges;
function Trend({ days, range }: { days: NonNullable<Data['trend']>; range: Period }) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [range, days.length]);
  const [picked, pick] = useState('');
  const selected = days.find((x) => x.d === picked) ?? days[days.length - 1];
  const date = (d: string) =>
    range === '24h'
      ? d.slice(11, 16)
      : new Date(d + 'T12:00Z').toLocaleDateString('en-GB', {
          day: 'numeric',
          month: 'short',
          timeZone: 'UTC',
        });
  const max = Math.ceil(Math.max(2, ...days.flatMap((x) => [x.active, x.registrations])) / 2) * 2;
  const points = days.map((x, i) => [
    ((i + 0.5) * 100) / days.length,
    100 - (100 * x.active) / max,
  ]);
  const line = 'M' + points.join(' L');
  const [lines, toggle] = useState(false);
  if (!selected) return null;
  return (
    <section className="chart">
      <header>
        <h2>
          {
            {
              '7d': 'Last seven days',
              '24h': 'Hourly activity · IST',
              '30d': 'Last 30 days',
              all: 'Daily history',
            }[range]
          }
        </h2>
        <button className="mode" onClick={() => toggle(!lines)} aria-label="Switch chart type">
          {lines ? 'View bars' : 'View trend'}
        </button>
      </header>
      <p className="legend">
        <i />
        Active accounts <b>{selected.active}</b>
        <i />
        Registrations <b>{selected.registrations}</b>
        <small>{range === '24h' ? selected.d.replace('T', ' ') : selected.d}</small>
      </p>
      <div className="scrollChart" ref={scroller}>
        <div
          className={lines ? 'trend lines' : 'trend'}
          style={{
            gridTemplateColumns: 'repeat(' + days.length + ',minmax(0,1fr))',
            minWidth: days.length > 7 ? days.length * 43 : undefined,
          }}
        >
          <div className="scale" aria-hidden="true">
            <span>{max}</span>
            <span>{max / 2}</span>
            <span>0</span>
          </div>
          {lines && (
            <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
              <defs>
                <linearGradient id="wash" x2="0" y2="1">
                  <stop stopColor="#ff2848" stopOpacity=".28" />
                  <stop offset="1" stopColor="#ff2848" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d={line + ' L' + points[points.length - 1][0] + ',100 L' + points[0][0] + ',100 Z'}
                fill="url(#wash)"
              />
              <path
                d={line}
                stroke="var(--red)"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
          )}
          {days.map((x, j) => (
            <button
              key={x.d}
              aria-pressed={selected.d === x.d}
              aria-label={
                date(x.d) +
                ', ' +
                x.active +
                ' active accounts, ' +
                x.registrations +
                ' registrations'
              }
              onFocus={() => pick(x.d)}
              onClick={() => pick(x.d)}
              onPointerEnter={(e) => {
                if (e.pointerType === 'mouse') pick(x.d);
              }}
            >
              <span className="bars">
                {[x.active, x.registrations].map((n, i) => (
                  <i
                    key={i}
                    style={{ height: (100 * n) / max + '%', animationDelay: (j % 7) * 65 + 'ms' }}
                  />
                ))}
              </span>
              <small>{date(x.d)}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
function Audience({ stats }: { stats: Row }) {
  const total = Number(stats.Accounts),
    active = Number(stats['Active today']);
  const share = total ? Math.min(1, active / total) : 0;
  return (
    <section className="audience">
      <h2>Active today</h2>
      <div>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="42" />
          <circle
            cx="50"
            cy="50"
            r="42"
            pathLength="100"
            strokeDasharray="100"
            strokeDashoffset={100 - share * 100}
          />
          <text x="50" y="56" textAnchor="middle">
            {total ? Math.round(share * 100) + '%' : '—'}
          </text>
        </svg>
        <div>
          <b>
            {active} of {total}
          </b>
          <p>Registered accounts active today</p>
          <p>{stats['Online now']} online now</p>
        </div>
      </div>
    </section>
  );
}
const labels: Record<string, string> = {
  suspend: 'Suspend World access',
  restore: 'Restore World access',
  close: 'Close post',
  remove: 'Remove message',
  resolve: 'Mark resolved',
  warn: 'Email author',
};
type Choice = { operation: string; id: string; name: string };
function Dashboard() {
  const [message, compose] = useState('');
  const [range, setRange] = useState<Period>('7d');
  const drawer = useRef<HTMLDialogElement>(null);
  const [verified, verify] = useState(false);
  const [section, select] = useState<Section>('Overview'),
    [data, show] = useState<Data>(),
    [offset, page] = useState(0),
    [query, search] = useState(''),
    [revision, refresh] = useState(0);
  const [error, fail] = useState(''),
    [signed, access] = useState(true),
    [busy, wait] = useState(false),
    [choice, choose] = useState<Choice>(),
    [updated, time] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const last = useRef(Date.now()),
    sent = useRef(0);
  function lock() {
    verify(false);
    access(false);
    show(undefined);
    choose(undefined);
    search('');
    page(0);
    select('Overview');
    fail('');
  }
  async function logout() {
    lock();
    try {
      await request({ action: 'logout' });
    } catch {
      fail('Sign-out could not reach the server.');
    }
  }
  useEffect(() => {
    if (!signed) return;
    const touch = () => {
      if (Date.now() - last.current >= 900000) void logout();
      else last.current = Date.now();
    };
    const timer = setInterval(() => {
      if (Date.now() - last.current >= 900000) void logout();
    }, 5000);
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
    events.forEach((k) => window.addEventListener(k, touch));
    return () => {
      clearInterval(timer);
      events.forEach((k) => window.removeEventListener(k, touch));
    };
  }, [signed]);
  useEffect(() => {
    if (!signed) return;
    let cancelled = false,
      running = false;
    async function load() {
      if (running) return;
      running = true;
      try {
        const passive = last.current <= sent.current;
        const tick = last.current;
        const next = await request({ action: 'read', section, offset, query, passive, range });
        if (!cancelled) {
          verify(true);
          sent.current = tick;
          show(next);
          fail('');
          time(new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }));
        }
      } catch (e) {
        if (!cancelled) {
          if ((e as Error).message === 'expired') lock();
          else fail((e as Error).message);
        }
      } finally {
        running = false;
      }
    }
    const first = setTimeout(load, query ? 300 : 0);
    const timer = setInterval(() => {
      if (!document.hidden && !dialog.current?.open) void load();
    }, section === 'Users' ? 15000 : 60000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [section, offset, query, revision, signed, range]);
  if (!signed) return <Login done={() => location.reload()} />;
  if (!verified)
    return (
      <main className="gate">
        <section>
          {brand}
          <p role="status">{error || 'Checking access…'}</p>
          {error && <button onClick={() => refresh((n) => n + 1)}>Retry</button>}
        </section>
      </main>
    );
  function turnPage(next: number) {
    show(undefined);
    page(next);
    window.scrollTo(0, 0);
  }
  function reset() {
    show(undefined);
    page(0);
    fail('');
  }
  function action(operation: string, id: Row[string], name: Row[string]) {
    return (
      <button
        onClick={() => {
          fail('');
          if (operation === 'warn')
            compose(
              'After reviewing your post, we found that it violates our community guidelines regarding [specific rule]. Please remove the post and avoid repeating this behavior. Further violations may lead to suspension of your World access.',
            );
          choose({ operation, id: String(id), name: String(name) });
          dialog.current?.showModal();
        }}
      >
        {labels[operation]}
      </button>
    );
  }
  function table(rows: Row[], title: string) {
    const roomCount = (row: Row, key: string) =>
      data?.roomTracking !== 'Ready' && !row[key] ? '—' : (row[key] ?? '—');
    if (rows.length && section === 'Users')
      return (
        <section className="directory">
          {rows.map((r) => (
            <details key={r.id}>
              <summary>
                <span className="identity">
                  <b>
                    {!!r.Online && <span className="presence">Online</span>}
                    {r.Name}
                  </b>
                  <small>{r.Email}</small>
                </span>
                <span className="desktopInfo">
                  <small>Last seen</small>
                  {format('Last seen', r['Last seen']) || '—'}
                </span>
                <span className="desktopInfo">
                  <small>Created / Joined</small>
                  {roomCount(r, 'Created')} / {roomCount(r, 'Rooms joined')}
                </span>
                <span className="state" data-state={r['World access']}>
                  {r['World access']}
                </span>
              </summary>
              <div className="facts">
                {Object.entries(r)
                  .filter(([k]) => !['id', 'Name', 'Online', 'World access', 'isOwner'].includes(k))
                  .map(([k, v]) => (
                    <div key={k}>
                      <small>
                        {k === 'Devices' ? 'Push devices' : k === 'Created' ? 'Rooms created' : k}
                      </small>
                      <span>{['Created', 'Rooms joined'].includes(k) ? roomCount(r, k) : format(k, v)}</span>
                    </div>
                  ))}
                {!r.isOwner && action(r['World access'] === 'Suspended' ? 'restore' : 'suspend', r.id, r.Email)}
              </div>
            </details>
          ))}
        </section>
      );
    const columns = Object.keys(rows[0] || {}).filter((k) => !['id', 'item', 'kind'].includes(k));
    return (
      <section>
        <h2>{title}</h2>
        {rows.length === 0 ? (
          <p>No records to show.</p>
        ) : (
          <div className={'table ' + section + (columns.length > 3 ? ' wide' : ' short')}>
            {columns.length > 3 && (
              <div className="compact">
                {rows.map((r, i) => (
                  <details key={r.id || r.Room || i}>
                    <summary>
                      <span className="identity">
                        <b>
                          {r.Title ?? r.Room ?? r.Channel} {r.Type}
                        </b>
                        <small>{r.Language ?? r.Platform ?? r.Outcome}</small>
                      </span>
                      <small>
                        {r.Total ??
                          (r.Online != null ? r.Online + ' online' : format('Posted', r.Posted))}
                      </small>
                    </summary>
                    <div className="facts">
                      {columns.map((k) => (
                        <div key={k}>
                          <small>{k}</small>
                          {format(k, r[k])}
                        </div>
                      ))}
                      {r.id && action('close', r.id, r.Title)}
                    </div>
                  </details>
                ))}
              </div>
            )}
            <table>
              <thead>
                <tr>
                  {columns.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                  {rows[0].id && <th>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={row.id || i}>
                    {columns.map((k) => (
                      <td data-label={k} key={k}>
                        {format(k, row[k])}
                      </td>
                    ))}
                    {row.id && <td data-label="Actions">{action('close', row.id, row.Title)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }
  const navigation = (
    <>
      {brand}
      <nav>
        {(Object.keys(icons) as Section[]).map((k) => {
          const Icon = icons[k];
          return (
            <button
              key={k}
              aria-current={section === k ? 'page' : undefined}
              onClick={() => {
                if (section !== k) {
                  reset();
                  select(k);
                  search('');
                  window.scrollTo(0, 0);
                }
                drawer.current?.close();
              }}
            >
              <Icon size={17} />
              {k}
            </button>
          );
        })}
      </nav>
      <button className="logout" onClick={logout}>
        <LogOut size={16} />
        Sign out
      </button>
    </>
  );
  return (
    <div className="shell">
      <aside>{navigation}</aside>
      <div className="mobileBar">
        <button aria-label="Open navigation" onClick={() => drawer.current?.showModal()}>
          <Menu size={18} />
        </button>
        {brand}
      </div>
      <dialog
        className="drawer"
        ref={drawer}
        aria-label="Navigation"
        onClick={(e) => {
          if (e.target === e.currentTarget) drawer.current?.close();
        }}
      >
        <div>
          <button
            className="dismiss"
            aria-label="Close navigation"
            onClick={() => drawer.current?.close()}
          >
            <X size={17} />
          </button>
          {navigation}
        </div>
      </dialog>
      <main>
        <header>
          <div>
            <h1>{section}</h1>
            <p>{notes[section]}</p>
          </div>
          <button aria-label="Refresh" onClick={() => refresh((n) => n + 1)}>
            <RefreshCw size={15} />
            {updated}
          </button>
        </header>
        {section === 'Overview' && (
          <div className="periods" role="group" aria-label="Chart period">
            {(Object.keys(ranges) as Period[]).map((k) => (
              <button
                key={k}
                aria-pressed={range === k}
                onClick={() => {
                  if (range !== k) {
                    show(undefined);
                    setRange(k);
                  }
                }}
              >
                {ranges[k]}
              </button>
            ))}
          </div>
        )}
        {section === 'Users' && (
          <label>
            <Search size={17} />
            <input
              type="search"
              value={query}
              placeholder="Search by name or email"
              onChange={(e) => {
                reset();
                search(e.target.value);
              }}
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        {!data && !error && <p role="status">Checking access and loading data…</p>}
        {data && (
          <>
            {section === 'Rooms' && data.roomTracking && data.roomTracking !== 'Ready' && (
              <p role="status" className="tracking">
                {data.roomTracking === 'Missing'
                  ? 'Room tracking has not started.'
                  : 'Room tracking has stopped updating.'}{' '}
                Room counts may be incomplete.
              </p>
            )}
            {data.stats && (
              <div className={'cards ' + section}>
                {Object.entries(data.stats).map(([k, v]) => (
                  <section key={k}>
                    <small>{k === 'Returning today' ? 'Returning' : k}</small>
                    <strong>
                      {data.roomTracking &&
                      data.roomTracking !== 'Ready' &&
                      (k === 'Live rooms' ||
                        k === 'Live participants' ||
                        (section === 'Rooms' && !data.stats?.['Rooms tracked']))
                        ? '—'
                        : (v ?? '—')}
                    </strong>
                  </section>
                ))}
              </div>
            )}
            {data.trend && (
              <div className="analytics">
                <Trend days={data.trend} range={range} />
                {data.stats && <Audience stats={data.stats} />}
              </div>
            )}
            {data.trend && table(data.rows, 'Recent registrations')}
            {data.platforms?.length ? (
              <section className="sources">
                <h2>Last playback source per room</h2>
                {data.platforms.map((r) => (
                  <div key={r.Platform}>
                    {r.Platform}
                    <span>
                      <i
                        style={{
                          width:
                            (100 * Number(r.Rooms)) /
                              data.platforms!.reduce((sum, v) => sum + Number(v.Rooms), 0) +
                            '%',
                        }}
                      />
                    </span>
                    {r.Rooms}
                  </div>
                ))}
              </section>
            ) : null}
            {section === 'Reports' || section === 'Support' ? (
              <>
                {!data.rows.length && <section>No submissions yet.</section>}
                {data.rows.map((r) => (
                  <section key={r.id} className="case">
                    <small>
                      {r.Category} · {r.Status} · {format('Received', r.Received)}
                    </small>
                    {r.Contact && <h2>{r.Contact}</h2>}
                    <pre>{r.Message}</pre>
                    {r.Warning && <p role="status">Author email · {r.Warning}</p>}
                    {r.Status !== 'resolved' && (
                      <footer>
                        {r.postTitle && !r.Warning && action('warn', r.id, r.postTitle)}
                        {action('resolve', r.id, r.Category)}
                        {r.item && action(r.kind === 'post' ? 'close' : 'remove', r.item, r.item)}
                      </footer>
                    )}
                  </section>
                ))}
              </>
            ) : (
              !data.trend &&
              table(
                data.rows,
                section === 'Overview'
                  ? 'Recent registrations'
                  : section === 'World'
                    ? 'Active posts'
                    : section === 'Notifications'
                      ? 'Delivery activity'
                      : section === 'Rooms'
                        ? 'Room activity'
                        : section,
              )
            )}

            {data.issues && table(data.issues, 'Recent service errors')}
            {(!!offset || data.more) && (
              <footer>
                <button disabled={!offset} onClick={() => turnPage(offset - 30)}>
                  <ArrowLeft size={15} /> Previous
                </button>
                <button disabled={!data.more} onClick={() => turnPage(offset + 30)}>
                  Next <ArrowRight size={15} />
                </button>
              </footer>
            )}
          </>
        )}
      </main>
      <dialog
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
          else choose(undefined);
        }}
      >
        {choice && (
          <>
            <button
              className="dismiss"
              aria-label="Close dialog"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              <X size={16} />
            </button>
            <h2>{labels[choice.operation]}?</h2>
            <p>{choice.name}</p>
            {choice.operation === 'warn' && (
              <>
                <p>
                  Community guidelines notice · Sent only to the post author. Replace the bracketed
                  rule before sending.
                </p>
                <textarea
                  aria-label="Warning to post author"
                  rows={7}
                  maxLength={1500}
                  value={message}
                  onChange={(e) => compose(e.target.value)}
                />
                <p>Sending does not close the post or suspend the account.</p>
              </>
            )}
            {choice.operation === 'suspend' && (
              <p>
                Suspension closes posts, cancels requests, disconnects friends and removes the World
                profile. Restoring access won’t recover that data.
              </p>
            )}
            {['remove', 'close'].includes(choice.operation) && <p>This cannot be undone.</p>}
            {error && <p role="alert">{error}</p>}
            <footer>
              <button disabled={busy} onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={
                  busy ||
                  (choice.operation === 'warn' &&
                    (message.trim().length < 10 || message.includes('[specific rule]')))
                }
                onClick={async () => {
                  wait(true);
                  try {
                    await request({
                      action: 'change',
                      operation: choice.operation,
                      ...(choice.operation === 'warn' ? { message } : {}),
                      id: choice.id,
                      confirm: true,
                    });
                    dialog.current?.close();
                    choose(undefined);
                    refresh((n) => n + 1);
                  } catch (e) {
                    if ((e as Error).message === 'expired') lock();
                    else fail((e as Error).message);
                  } finally {
                    wait(false);
                  }
                }}
              >
                {choice.operation === 'warn' ? 'Send warning email' : labels[choice.operation]}
              </button>
            </footer>
          </>
        )}
      </dialog>
    </div>
  );
}
createRoot(document.getElementById('admin')!).render(<Dashboard />);
