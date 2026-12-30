import DeleteOption from './DeleteOption';
import { AlertButton } from './Alerts';
import EmailSettings from './EmailSettings';
import { ButtonLoading } from './Loading';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Circle,
  Grid2X2,
  Layers,
  Orbit,
  Paintbrush,
  ImagePlus,
  Sparkles,
  Moon,
  Undo2,
  ChevronDown,
  X,
  Eye,
  ChevronLeft,
  Palette,
  Bell,
  LogOut,
  User,
} from 'lucide-react';
import catalog from '../../shared/themes.json';
import { request } from './lib';
import { useRoomBack } from './useRoomBack';
import type { Room } from './types';
import './RoomAppearance.css';

const groups: Record<string, Record<string, string>> = { ...catalog, 'Custom Upload': {} };
const icons = [Moon, Grid2X2, Layers, Orbit, Circle, Paintbrush, Sparkles, ImagePlus];
const entries = Object.entries(groups);
const values = new Map(entries.flatMap(([, group]) => Object.entries(group)));
const original = { name: 'default' };
type Choice = { name: string; image?: string };
const label = (name: string) =>
  name === 'default' ? 'INFLIX Original' : name === 'custom' ? 'Custom Upload' : name;
function paint({ name, image }: Choice, thumbnail = false) {
  const value = values.get(name);
  if (name === 'default') return 'var(--void)';
  if (value && !/^[a-z]+$/.test(value) && !value.startsWith('/')) return value;
  const src = value
    ? value.startsWith('/')
      ? value
      : '/wallpapers/' + (thumbnail ? 'thumb-' : '') + value + '.webp'
    : image;
  if (!src || (!value && !/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(src)))
    return 'var(--void)';
  const dim = Object.hasOwn(catalog.Live, name) ? 0 : thumbnail ? 0.12 : name === 'custom' ? 0.68 : name in catalog.Textures ? 0.66 : 0.47;
  return (
    'linear-gradient(rgb(0 0 0 / ' +
    dim +
    '),rgb(0 0 0 / ' +
    dim +
    ')),url("' +
    src +
    '") center/cover no-repeat #06070a'
  );
}

async function processPhoto(file: File) {
  if (
    !['image/jpeg', 'image/webp', 'image/png'].includes(file.type) ||
    file.size > 12 * 1024 * 1024
  )
    throw Error('Choose a PNG, JPG or WebP image up to 12 MB.');
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    for (const side of [1600, 1280, 960, 720, 480, 320]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#06070a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.65, 0.48]) {
        const image = canvas.toDataURL('image/jpeg', quality);
        if (image.length <= 90000) return image;
      }
    }
    throw Error('Choose a smaller image.');
  } finally {
    bitmap.close();
  }
}

type Props = {
  motionPaused: boolean;
  room: Room;
  host: boolean;
  connected: boolean;
  user: { id: string; displayName?: string | null } | null;
  open: boolean;
  close: () => void;
  rename: (name: string) => Promise<void>;
  logout: () => Promise<void>;
  notify: (text: string) => void;
};
export default function RoomAppearance(props: Props) {
  const { room, host, user, connected, open, notify } = props;
  const storage = 'inflix:background:' + (user?.id ?? 'guest');
  const [photo, setPhoto] = useState<{ version: string; image: string }>();
  const [preview, setPreview] = useState<Choice>();
  const version = room.theme?.version;
  useEffect(() => {
    if (!version || !connected) return;
    let active = true;
    request<{ image: string }>('room:theme-image', { version })
      .then(({ image }) => {
        if (active) setPhoto({ version, image });
      })
      .catch(() => {
        if (active) notify('Could not load the shared background.');
      });
    return () => {
      active = false;
    };
  }, [version, connected, notify]);

  // The server owns the active selection. Only a new host supplies a preference.
  const restored = useRef('');
  useEffect(() => {
    if (!host) {
      restored.current = '';
      return;
    }
    if (!connected || !room.supportsThemes || room.theme) return;
    const key = room.code + storage;
    if (restored.current === key) return;
    restored.current = key;
    try {
      const choice = JSON.parse(localStorage.getItem(storage) || 'null') as Choice | null;
      if (choice && (values.has(choice.name) || choice.name === 'custom'))
        void request('room:theme', choice).catch(() =>
          notify('Could not restore your background.'),
        );
    } catch {
      /* Storage may be unavailable. */
    }
  }, [host, connected, room.code, room.supportsThemes, room.theme, storage, notify]);

  async function apply(choice: Choice) {
    if (!room.supportsThemes)
      throw new Error('This room server needs an update to support themes.');
    await request('room:theme', choice);
    try {
      if (choice.name === 'default') localStorage.removeItem(storage);
      else localStorage.setItem(storage, JSON.stringify(choice));
    } catch {
      notify('Applied to this room. Your browser could not save the preference.');
    }
    props.close();
  }
  const current = {
    name: room.theme?.name ?? 'default',
    image: version && photo?.version === version ? photo.image : undefined,
  };
  const choice = open && host && preview ? preview : current;
  const live = Object.hasOwn(catalog.Live, choice.name);
  const [hidden, setHidden] = useState(document.hidden);
  useEffect(() => {
    if (!live) return;
    const update = () => setHidden(document.hidden);
    update();
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, [live]);
  return (
    <>
      <div
        data-sky={live || undefined}
        data-live={live && !props.motionPaused && !hidden ? 'on' : undefined}
        aria-hidden="true"
        className="room-wallpaper"
        key={choice.name + (preview?.image?.length ?? version ?? '') + !!choice.image}
        data-theme={choice.name}
        style={live ? { '--sky': paint(choice) } as React.CSSProperties : { background: paint(choice) }}
      />
      {open &&
        createPortal(
          <Settings
            key={storage + host}
            {...props}
            current={current}
            apply={apply}
            preview={setPreview}
          />,
          document.body,
        )}
    </>
  );
}

function Settings({
  current,
  host,
  user,
  apply,
  preview,
  close,
  rename,
  logout,
}: Props & {
  current: Choice;
  apply: (choice: Choice) => Promise<void>;
  preview: (choice?: Choice) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [page, go] = useState('Theme');
  const previousSize = useRef<DOMRect | null>(null);
  useLayoutEffect(() => {
    const el = dialog.current;
    const from = previousSize.current;
    previousSize.current = null;
    if (!el || !from || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const to = el.getBoundingClientRect();
    const motion = el.animate(
      [
        { width: from.width + 'px', height: from.height + 'px' },
        { width: to.width + 'px', height: to.height + 'px' },
      ],
      { duration: 400, easing: 'cubic-bezier(.22, 1, .36, 1)' },
    );
    return () => motion.cancel();
  }, [page]);
  const [name, edit] = useState(user?.displayName || '');
  const [group, browse] = useState(0);
  const [selected, select] = useState(current.name);
  const [upload, setUpload] = useState<string>();
  const [full, expand] = useState(false);
  const [busy, wait] = useState(false);
  const [error, report] = useState('');
  const draft = {
    name: selected,
    image: selected === 'custom' ? (upload ?? current.image) : undefined,
  };
  const modified = selected !== current.name || (selected === 'custom' && !!upload);
  function back() {
    if (busy) return;
    if (full) {
      expand(false);
      preview();
    } else close();
  }
  useRoomBack('account', true, back);
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => {
      el.close();
      preview();
    };
  }, [preview]);
  async function perform(task: () => Promise<void>) {
    if (busy) return;
    wait(true);
    report('');
    try {
      await task();
    } catch (e) {
      report(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      wait(false);
    }
  }
  const [category, options] = entries[group];
  const tabs = user ? ['Theme', 'Change name', 'Notifications', 'Log out'] : ['Theme'];
  return (
    <dialog
      ref={dialog}
      className="inflix-settings"
      data-page={page}
      data-preview={full}
      aria-label="Settings"
      onCancel={(e) => {
        e.preventDefault();
        back();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const b = e.currentTarget.getBoundingClientRect();
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
          back();
      }}
    >
      {!full && (
        <>
          <header>
            <h2>Settings</h2>
            <button aria-label="Close settings" disabled={busy} onClick={back}>
              <X size={19} />
            </button>
          </header>
          <nav aria-label="Settings pages">
            {tabs.map((tab, i) => {
              const Icon = [Palette, User, Bell, LogOut][i];
              return (
                <button
                  key={tab}
                  disabled={busy}
                  aria-pressed={page === tab}
                  onClick={() => {
                    if (tab === page) return;
                    previousSize.current = dialog.current?.getBoundingClientRect() ?? null;
                    if (tab === 'Theme') browse(0);
                    go(tab);
                    report('');
                  }}
                >
                  <Icon size={16} />
                  {tab}
                </button>
              );
            })}
          </nav>
          {page === 'Theme' && (
            <>
              <div className="appearance-summary">
                <div>
                  <h3>Room background</h3>
                  <p>
                    {host
                      ? 'Everyone in this room will see your choice.'
                      : 'Only the host can change this room’s background.'}
                  </p>
                </div>
                <button
                  disabled={!host || busy}
                  aria-pressed={current.name === 'default'}
                  onClick={() => perform(() => apply(original))}
                >
                  <Undo2 size={15} color="var(--crimson)" /> Back to INFLIX main theme
                </button>
              </div>
              <div className="appearance-browser">
                <div className="appearance-category">
                  <select
                    aria-label="Wallpaper category"
                    value={group}
                    onChange={(e) => {
                      browse(Number(e.target.value));
                      report('');
                    }}
                  >
                    {entries.map(([key], i) => (
                      <option key={key} value={i}>
                        {key}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={17} aria-hidden="true" />
                </div>
                <aside aria-label="Wallpaper categories">
                  {entries.map(([key], i) => {
                    const Icon = icons[i];
                    return (
                      <button
                        key={key}
                        aria-pressed={i === group}
                        onClick={(e) => {
                          browse(i);
                          report('');
                          e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        }}
                      >
                        <Icon size={17} />
                        {key}
                      </button>
                    );
                  })}
                </aside>
                <div className="appearance-grid" key={category} aria-label={category}>
                  {Object.entries(options).map(([key]) => (
                    <button
                      key={key}
                      disabled={!host || busy}
                      aria-pressed={selected === key}
                      onClick={() => {
                        select(key);
                        report('');
                      }}
                    >
                      <span
                        className="wall-sample"
                        style={{ background: paint({ name: key }, true) }}
                      >
                        {selected === key && <Check size={14} />}
                      </span>
                      {key}
                    </button>
                  ))}
                  {category === 'Custom Upload' && (
                    <div className="appearance-upload">
                      {upload || current.image ? (
                        <div
                          style={{
                            background: paint(
                              { name: 'custom', image: upload || current.image },
                              true,
                            ),
                          }}
                        />
                      ) : (
                        <ImagePlus size={36} />
                      )}
                      {(upload || current.image) && selected !== 'custom' && host && (
                        <button onClick={() => select('custom')}>Use this image</button>
                      )}
                      <label>
                        Choose image
                        <input
                          type="file"
                          disabled={!host || busy}
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file)
                              void perform(async () => {
                                setUpload(await processPhoto(file));
                                select('custom');
                              });
                          }}
                        />
                      </label>
                      <p>PNG, JPG or WebP · Up to 12 MB</p>
                      <p>
                        Applying shares this image in rooms you host on this device until you change
                        it.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
          {user && (
            <div hidden={page !== 'Notifications'}>
              <EmailSettings key={user.id} account={user.id} />
              {'Notification' in window && (
                <div className="notification-row">
                  <span>Device notifications</span>
                  <AlertButton asSwitch />
                </div>
              )}
            </div>
          )}
          {page === 'Change name' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void perform(async () => {
                  await rename(name.trim());
                  close();
                });
              }}
            >
              <h3>Change your name</h3>
              <p>Everyone in this room will see your new name.</p>
              <input
                aria-label="Your name"
                placeholder="Your name"
                value={name}
                onChange={(e) => edit(e.target.value)}
                maxLength={40}
                required
              />
              <button className="appearance-primary" disabled={busy || !name.trim()}>
                Save changes
              </button>
            </form>
          )}
          {page === 'Log out' && (
            <section>
              <h3>Heading out?</h3>
              <p>You can come back with the same room link while the room is active.</p>
              <DeleteOption busy={busy}>
                <footer>
                  <button disabled={busy} onClick={back}>
                    Stay a little longer
                  </button>
                  <button
                    className="appearance-primary"
                    disabled={busy}
                    onClick={() =>
                      perform(async () => {
                        await logout();
                        close();
                      })
                    }
                  >
                    Log out
                  </button>
                </footer>
              </DeleteOption>
            </section>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {page === 'Theme' && (
        <footer>
          <span>{label(host ? selected : current.name)}</span>
          {host && (
            <>
              <button
                disabled={busy}
                onClick={() => {
                  if (full) back();
                  else {
                    preview(draft);
                    expand(true);
                  }
                }}
              >
                {full ? (
                  <>
                    <ChevronLeft size={16} />
                    Back
                  </>
                ) : (
                  <>
                    <Eye size={16} />
                    Preview
                  </>
                )}
              </button>
              <button
                className="appearance-primary"
                disabled={busy || !modified}
                onClick={() => perform(() => apply(draft))}
              >
                {busy ? <ButtonLoading message="Applying theme…" /> : 'Apply'}
              </button>
            </>
          )}
        </footer>
      )}
    </dialog>
  );
}
