import { request, socket } from './lib';

type Pull = { id: string; kind: 'file' | 'screen' | 'poster'; start: number; length: number };
const algorithm = { name: 'ECDH', namedCurve: 'P-256' };
// One ephemeral key pair per pull. Only the public keys, IV and ciphertext
// cross the room socket. Room membership and source routing rely on the server.
async function keys() {
  const pair = await crypto.subtle.generateKey(algorithm, false, ['deriveKey']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { raw, async shared(remote: Uint8Array<ArrayBuffer>) {
    const publicKey = await crypto.subtle.importKey('raw', remote, algorithm, false, []);
    return crypto.subtle.deriveKey({ name: 'ECDH', public: publicKey }, pair.privateKey,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }};
}

// Keep the legacy limit until the connected server advertises a larger window.
// A larger window hides long round trips without changing the server byte rate.
let limit = 12, active = 0;
const queue: Array<() => void> = [];
function pump() {
  while (active < limit && queue.length) {
    active++;
    queue.shift()!();
  }
}
socket.on('disconnect', () => { limit = 12; });
export async function pullMedia(input: Pull, signal?: AbortSignal) {
  await new Promise<void>(resolve => { queue.push(resolve); pump(); });
  try {
    signal?.throwIfAborted();
    return await fetchPiece(input);
  } finally {
    active--;
    pump();
  }
}

async function fetchPiece(input: Pull) {
  const pair = await keys();
  const { packet, fileWindow } = await request<{ packet: ArrayBuffer; fileWindow?: number }>('media:pull',
    { ...input, key: btoa(String.fromCharCode(...pair.raw)) });
  if (fileWindow === 24 && limit !== fileWindow) {
    limit = fileWindow;
    pump();
  }
  const bytes = new Uint8Array(packet);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(65, 77) },
    await pair.shared(bytes.slice(0, 65)), bytes.subarray(77));
}

export function serveMedia(kind: Pull['kind'], id: string | null, read: (data: Pull) => Promise<ArrayBuffer>) {
  let closed = false;
  const receive = async (data: Pull & { key: string }, reply: (value: unknown) => void) => {
    if ((id !== null && data.id !== id) || data.kind !== kind) return;
    try {
      const payload = await read(data);
      const pair = await keys();
      const key = await pair.shared(Uint8Array.from(atob(data.key), c => c.charCodeAt(0)));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload);
      const packet = new Uint8Array(77 + encrypted.byteLength);
      packet.set(pair.raw);
      packet.set(iv, 65);
      packet.set(new Uint8Array(encrypted), 77);
      reply(closed ? null : packet.buffer);
    } catch {
      reply(null);
    }
  };
  socket.on('media:read', receive);
  return () => { closed = true; socket.off('media:read', receive); };
}
