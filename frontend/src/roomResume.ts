import recovery from '../../backend/src/roomRecovery.json';
import { getIdentity, rememberIdentity } from './lib';
import type { Identity } from './types';

// Android may relaunch the installed site at / in a fresh browsing context.
// Regular mobile tabs only write a checkpoint when sent to the background.
const key = 'inflix-mobile-resume';
const lifetime = recovery.graceMs;
const mobile =
  matchMedia('(pointer: coarse)').matches ||
  matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

function readResume() {
  const saved = JSON.parse(localStorage.getItem(key) || 'null');
  if (!saved) return null;
  if (
    !Number.isFinite(saved.until) ||
    saved.until <= Date.now() ||
    !/^[A-Z2-9]{6}$/.test(saved.code) ||
    !saved.identity?.name
  ) {
    localStorage.removeItem(key);
    return null;
  }
  return saved as { code: string; identity: Identity; until: number };
}

export function forgetResume(id: string) {
  try {
    if (readResume()?.identity.id === id) localStorage.removeItem(key);
  } catch {
    // Storage may be disabled.
  }
}

let expiryTimer: number | undefined;

export function saveResume(code: string, identity: Identity) {
  if (!mobile) return;
  try {
    const until = Date.now() + lifetime;
    localStorage.setItem(key, JSON.stringify({ code, identity, until }));
    window.clearTimeout(expiryTimer);
    expiryTimer = window.setTimeout(() => {
      try {
        readResume();
      } catch {
        /* Storage was disabled. */
      }
    }, lifetime);
  } catch {
    // The original tab can still reconnect without cross-tab storage.
  }
}

export function restoreMobileRoom() {
  try {
    const saved = readResume();
    if (!saved || !mobile) return;
    const { code, identity } = saved;
    if (
      location.pathname !== '/' &&
      location.pathname.toUpperCase().replace(/\/$/, '') !== '/ROOM/' + code
    )
      return;
    const current = getIdentity();
    if (current.name && current.id !== identity.id) return;
    rememberIdentity(identity);
    if (getIdentity().id !== identity.id) return;
    history.replaceState({}, '', '/room/' + code + (location.hash.startsWith('#alert-') ? location.hash : ''));
    // Keep the checkpoint until the server confirms the join, even across another restart.
  } catch {
    // Follow the original route if storage or history is unavailable.
  }
}
