import { useEffect, useRef, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { generateUUID } from './lib';
import { useWorldUpdates } from './world/useWorldUpdates';

const changed = 'inflix-alerts';
const muted = () => {
  try {
    return localStorage.getItem('inflix-mute-alerts') === '1';
  } catch {
    return false;
  }
};
const allowed = () => 'Notification' in window && Notification.permission === 'granted' && !muted();
export async function askNotifications() {
  if (!('Notification' in window) || muted() || Notification.permission !== 'default') return;
  try {
    await Notification.requestPermission();
  } catch {
    /* The browser controls permission prompts. */
  }
  if (allowed()) window.dispatchEvent(new Event(changed));
}

export function AlertButton({ asSwitch = false }: { asSwitch?: boolean }) {
  const [enabled, setEnabled] = useState(allowed);
  const [blocked, setBlocked] = useState(false);
  if (!('Notification' in window)) return null;
  const label = blocked
    ? 'Allow alerts in site settings'
    : enabled
      ? 'Mute notifications'
      : 'Enable notifications';
  return (
    <>
    <button
      title={label}
      aria-label={asSwitch ? 'Device notifications' : label}
      className={asSwitch ? 'preference-switch' : undefined}
      role={asSwitch ? 'switch' : undefined}
      aria-checked={asSwitch ? enabled : undefined}
      type="button"
      aria-pressed={asSwitch ? undefined : enabled}
      onClick={async () => {
        try {
          if (enabled) localStorage.setItem('inflix-mute-alerts', '1');
          else localStorage.removeItem('inflix-mute-alerts');
        } catch {
          return;
        }
        const prompted = !enabled && Notification.permission === 'default';
        if (prompted) await askNotifications();
        setBlocked(Notification.permission === 'denied');
        setEnabled(allowed());
        if (!prompted) window.dispatchEvent(new Event(changed));
      }}
    >
      {!asSwitch && <>{enabled ? <Bell size={16} /> : <BellOff size={16} />}{label}</>}
    </button>
    {asSwitch && blocked && <p role="status">Allow notifications in your device or browser settings.</p>}
    </>
  );
}

// Two short, overlapping glass transients with a softer, lower room-chat variant.
let audio: AudioContext | undefined;
const lastTone = { call: 0, created: 0, ended: 0, join: 0, leave: 0, message: 0 };
function unlock() {
  if (!window.AudioContext || muted()) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume().catch(() => {});
  } catch {
    /* Visual notifications still work without audio. */
  }
}
export function chime(kind: 'call' | 'room' | 'direct' | 'post' | 'join' | 'leave' | 'created' | 'ended') {
  // A fast room response can arrive before the browser finishes unlocking audio.
  if ((kind === 'call' || kind === 'join' || kind === 'created') && audio?.state === 'suspended' && !muted() && !document.hidden) {
    const context = audio;
    const deadline = performance.now() + 1200;
    void context.resume().then(() => {
      if (context.state === 'running' && performance.now() < deadline) chime(kind);
    }).catch(() => {});
    return;
  }
  const group = kind === 'call' || kind === 'created' || kind === 'ended' || kind === 'join' || kind === 'leave' ? kind : 'message';
  if (
    !audio ||
    audio.state !== 'running' ||
    document.hidden ||
    muted() ||
    Date.now() - lastTone[group] < 900
  )
    return;
  lastTone[group] = Date.now();
  const base = kind === 'leave' ? 380 : kind === 'join' ? 415 : kind === 'room' ? 640 : kind === 'direct' ? 800 : 720;
  const start = audio.currentTime;
  for (const [delay, ratio, volume, decay] of kind === 'call' ? [
    // A brief double pulse for a call invitation, independent of chat alerts.
    [0, 0.8, 0.055, 0.16],
    [0.09, 1, 0.046, 0.18],
    [0.26, 0.8, 0.05, 0.16],
    [0.35, 1, 0.043, 0.28],
  ] : kind === 'created' ? [
    [0, 0.6, 0.048, 0.21],
    [0.105, 0.9, 0.04, 0.34],
  ] : kind === 'ended' ? [
    [0, 0.8, 0.042, 0.2],
    [0.125, 0.5, 0.038, 0.36],
  ] : kind === 'join' ? [
    [0, 0.75, 0.064, 0.105],
    [0.055, 1.25, 0.052, 0.17],
    [0.13, 2, 0.037, 0.35],
  ] : kind === 'leave' ? [
    [0, 1.6, 0.048, 0.13],
    [0.095, 1, 0.043, 0.26],
  ] : [
    [0, 1, 0.07, 0.16],
    [0, 2.63, 0.014, 0.08],
    [0.085, 1.48, 0.048, 0.28],
    [0.085, 3.13, 0.008, 0.12],
  ]) {
    const at = start + delay;
    const wave = audio.createOscillator(),
      gain = audio.createGain();
    wave.frequency.setValueAtTime(base * ratio * 1.08, at);
    wave.frequency.exponentialRampToValueAtTime(base * ratio, at + 0.035);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    wave.connect(gain).connect(audio.destination);
    wave.start(at);
    wave.stop(at + decay);
  }
}

async function api(data: object, signal?: AbortSignal) {
  const res = await fetch('/api/world', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    signal: signal ?? AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Error('Notifications unavailable');
  return res.json();
}

const engagementPrompts = new Set<string>();

async function syncEngagement(account: string) {
  if (!account || !allowed() || document.hidden) return;

  const key = 'inflix-engagement-choice:' + account;

  if (engagementPrompts.has(account)) return;
  engagementPrompts.add(account);

  try {
    if (localStorage.getItem(key)) return;

    const preference = await api({
      action: 'push-engagement',
      account,
    });

    if (preference.enabled) {
      localStorage.setItem(key, '1');
      return;
    }

    if (!allowed() || document.hidden) return;

    const enabled = window.confirm(
      'Want occasional hangout reminders from INFLIX? ' +
      'Get up to two daily notifications with ideas for watching ' +
      'and meeting new people. Your regular notifications stay unchanged.'
    );

    await api({
      action: 'push-engagement',
      account,
      enabled,
    });

    localStorage.setItem(key, enabled ? '1' : '0');
  } finally {
    engagementPrompts.delete(account);
  }
}

export const roomPushActive = () => registered && allowed();
export const alertsMuted = muted;
let registered = false;
let registration = Promise.resolve();
async function sync(code: string | undefined, token: string) {
  if (!navigator.serviceWorker || !window.PushManager) return;
  if (muted()) {
    registered = false;
    const device = localStorage.getItem('inflix-alert-device');
    const worker = await navigator.serviceWorker.getRegistration();
    await Promise.allSettled([
      device && api({ action: 'push-remove', device }),
      (await worker?.pushManager.getSubscription())?.unsubscribe(),
    ]);
    return;
  }
  if (!allowed()) return;
  const { key } = await api({ action: 'push-key' });
  if (!key) return;
  const worker = await navigator.serviceWorker.register('/stream-sw.js');
  if (!worker.active) await navigator.serviceWorker.ready;
  let subscription = await worker.pushManager.getSubscription();
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
  const old = subscription?.options.applicationServerKey;
  if (old && new Uint8Array(old).some((value, i) => value !== bytes[i])) {
    await subscription!.unsubscribe();
    subscription = null;
  }
  subscription ??= await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes,
  });
  const device = localStorage.getItem('inflix-alert-device') || generateUUID();
  localStorage.setItem('inflix-alert-device', device);
  const roomKey = code
    ? Array.from(
        new Uint8Array(
          await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code + ':' + token)),
        ),
        (n) => n.toString(16).padStart(2, '0'),
      ).join('')
    : null;
  await api({ action: 'push-register', subscription, device, roomKey });
  registered = !!code;
}

export async function announceParty(account: string, receipt: unknown) {
  // The server deduplicates retries. Room entry never waits for this request.
  const data = { action: 'party', account, receipt };
  try {
    await api(data);
  } catch {
    window.setTimeout(() => void api(data).catch(() => {}), 3000);
  }
}

export function useAlerts(
  account: string,
  code: string | undefined,
  token: string,
  notify: (message: string, kind?: 'direct') => void,
) {
  const [revision, refresh] = useState(0);
  const [badge, setBadge] = useState({ account: '', count: 0, incoming: 0, outgoing: 0 });
  const previous = useRef({ account: '', count: 0 });
  useWorldUpdates(account, 'Badges', refresh);
  useEffect(() => {
    if (!account) return;
    const ping = () => {
      if (!document.hidden && navigator.onLine) void api({ account, action: 'heartbeat' }).catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, 45000);
    document.addEventListener('visibilitychange', ping);
    window.addEventListener('online', ping);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', ping);
      window.removeEventListener('online', ping);
    };
  }, [account]);
  useEffect(() => {
    let retry: number,
      disposed = false;
    const update = () => {
      clearTimeout(retry);
      registration = registration.then(async () => {
        if (disposed) return;
        try {
          await sync(code, token);
          if (!disposed && account && allowed()) {
            void syncEngagement(account).catch(() => {});
          }
        } catch {
          registered = false;
          if (!disposed && allowed()) retry = window.setTimeout(update, 60000);
        }
      });
    };
    update();
    window.addEventListener(changed, update);
    window.addEventListener('online', update);
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('click', unlock);
    window.addEventListener('keydown', unlock);
    return () => {
      disposed = true;
      registered = false;
      clearTimeout(retry);
      window.removeEventListener(changed, update);
      window.removeEventListener('online', update);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('click', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [account, code, token]);

  useEffect(() => {
    const update = () => refresh((n) => n + 1);
    const receive = ({ data }: MessageEvent) => {
      if (data?.type !== 'inflix-alert' || muted()) return;
      if (data.kind === 'direct') update();
      if (data.kind === 'post' || data.kind === 'online' || data.kind === 'party') {
        notify(data.title + ' ' + data.body, 'direct');
        chime('post');
      }
    };
    navigator.serviceWorker?.addEventListener('message', receive);
    window.addEventListener('inflix-read', update);
    const timer = window.setInterval(() => {
      if (!document.hidden && account) update();
    }, 45000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('inflix-read', update);
      navigator.serviceWorker?.removeEventListener('message', receive);
    };
  }, [account, notify]);

  useEffect(() => {
    if (!account) {
      previous.current = { account: '', count: 0 };
      setBadge({ ...previous.current, incoming: 0, outgoing: 0 });
      return;
    }
    const controller = new AbortController();
    let timer: number;
    void api({ account, action: 'unread' }, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || !Number.isInteger(data.unread)) return;
        if (
          previous.current.account === account &&
          data.unread > previous.current.count &&
          !document.hidden &&
          !muted() &&
          (!data.thread ||
            data.thread !==
              document.querySelector<HTMLElement>('.world-preview:not([inert]) .ws-thread')?.dataset
                .thread)
        ) {
          chime('direct');
          notify('Connections · New message', 'direct');
        }
        previous.current = { account, count: data.unread };
        setBadge({ ...previous.current, incoming: data.incoming ?? 0, outgoing: data.outgoing ?? 0 });
        if (data.expiry)
          timer = window.setTimeout(
            () => refresh((n) => n + 1),
            Math.max(500, data.expiry - data.now),
          );
      })
      .catch(() => {});
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [account, revision]);
  return badge.account === account ? badge : { count: 0, incoming: 0, outgoing: 0 };
}
