import { createRoot } from 'react-dom/client';
import { useState, useEffect, useRef } from 'react';
import {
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
  stats?: Row;
  rows: Row[];
  more?: boolean;
  trend?: { d: string; active: number; registrations: number }[];
  platforms?: Row[];
  issues?: Row[];
};
const notes: Record<Section, string> = {
  Overview: 'Signed-in activity · Online within 3 minutes · India time',
  Users: 'Registered accounts · Room counts cover linked visits from the last 31 days.',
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
  ['Time', 'Last seen', 'Checked', 'Posted', 'Next attempt', 'Received', 'Started', 'Joined'].includes(k)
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
    <img src="/wordmark-symbol.svg" alt="" />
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
          width: 268,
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
        <div ref={target} hidden={!!credential} />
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
function Trend({ days }: { days: NonNullable<Data['trend']> }) {
  const [picked, pick] = useState('');
  const selected = days.find((x) => x.d === picked) ?? days[days.length - 1];
  const date = (d: string) =>
    new Date(d + 'T12:00Z').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
  const max = Math.max(1, ...days.flatMap((x) => [x.active, x.registrations]));
  if (!selected) return null;
  return (
    <section className="chart">
      <header>
        <h2>Last seven days</h2>
        <small>{date(selected.d)}</small>
      </header>
      <p className="legend">
        <i />
        Active accounts <b>{selected.active}</b>
        <i />
        Registrations <b>{selected.registrations}</b>
      </p>
      <div className="trend">
        {days.map((x) => (
          <button
            key={x.d}
            aria-pressed={selected.d === x.d}
            aria-label={
              date(x.d) + ', ' + x.active + ' active accounts, ' + x.registrations + ' registrations'
            }
            onFocus={() => pick(x.d)}
            onClick={() => pick(x.d)}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse') pick(x.d);
            }}
          >
            <span className="bars">
              {[x.active, x.registrations].map((n, i) => (
                <i key={i} style={{ height: (100 * n) / max + '%' }} />
              ))}
            </span>
            <small>{date(x.d)}</small>
          </button>
        ))}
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
};
type Choice = { operation: string; id: string; name: string };
function Dashboard() {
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
        const next = await request({ action: 'read', section, offset, query, passive });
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
    }, 60000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [section, offset, query, revision, signed]);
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
  function reset() {
    show(undefined);
    page(0);
    fail('');
  }
  function action(operation: string, id: Row[string], name: Row[string]) {
    return (
      <button
        onClick={() => {
          choose({ operation, id: String(id), name: String(name) });
          dialog.current?.showModal();
        }}
      >
        {labels[operation]}
      </button>
    );
  }
  function table(rows: Row[], title: string) {
    const columns = Object.keys(rows[0] || {}).filter((k) => !['id', 'item', 'kind'].includes(k));
    return (
      <section>
        <h2>{title}</h2>
        {rows.length === 0 ? (
          <p>No records to show.</p>
        ) : (
          <div className="table">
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
                    {row.id && (
                      <td data-label="Actions">
                        {section === 'Users'
                          ? action(
                              row['World access'] === 'Suspended' ? 'restore' : 'suspend',
                              row.id,
                              row.Email,
                            )
                          : action('close', row.id, row.Title)}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }
  return (
    <div className="shell">
      <aside>
        {brand}
        <nav>
          {(Object.keys(icons) as Section[]).map((k) => {
            const Icon = icons[k];
            return (
              <button
                key={k}
                aria-current={section === k ? 'page' : undefined}
                onClick={(e) => {
                  if (section !== k) {
                    reset();
                    select(k);
                    search('');
                    window.scrollTo(0, 0);
                  }
                  e.currentTarget.scrollIntoView({ inline: 'nearest', block: 'nearest' });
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
      </aside>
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
            {data.stats && (
              <div className="cards">
                {Object.entries(data.stats).map(([k, v]) => (
                  <section key={k}>
                    <small>{k}</small>
                    <strong>{v ?? '—'}</strong>
                  </section>
                ))}
              </div>
            )}
            {data.trend && <Trend days={data.trend} />}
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
                    {r.Status !== 'resolved' && (
                      <footer>
                        {action('resolve', r.id, r.Category)}
                        {r.item && action(r.kind === 'post' ? 'close' : 'remove', r.item, r.item)}
                      </footer>
                    )}
                  </section>
                ))}
              </>
            ) : (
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
            {data.platforms && table(data.platforms, 'Last playback source per room')}
            {data.issues && table(data.issues, 'Recent service errors')}
            {(!!offset || data.more) && (
              <footer>
                <button disabled={!offset} onClick={() => page((n) => n - 30)}>
                  <ArrowLeft size={15} /> Previous
                </button>
                <button disabled={!data.more} onClick={() => page((n) => n + 30)}>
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
              aria-label="Cancel"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              <X size={16} />
            </button>
            <h2>{labels[choice.operation]}?</h2>
            <p>{choice.name}</p>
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
                disabled={busy}
                onClick={async () => {
                  wait(true);
                  try {
                    await request({
                      action: 'change',
                      operation: choice.operation,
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
                {labels[choice.operation]}
              </button>
            </footer>
          </>
        )}
      </dialog>
    </div>
  );
}
createRoot(document.getElementById('admin')!).render(<Dashboard />);
