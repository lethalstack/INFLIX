import { request, socket } from './lib';

type Pull = { id: string; kind: 'file' | 'screen'; start: number; length: number };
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

// Share the server's twelve outstanding slots across overlapping ranges and seeks.
let available = 12;
const queue: Array<() => void> = [];
export async function pullMedia(input: Pull, signal?: AbortSignal) {
  if (available) available--;
  else await new Promise<void>(resolve => queue.push(resolve));
  try {
    signal?.throwIfAborted();
    return await fetchPiece(input);
  } finally {
    const next = queue.shift();
    if (next) next();
    else available++;
  }
}

async function fetchPiece(input: Pull) {
  const pair = await keys();
  const { packet } = await request<{ packet: ArrayBuffer }>('media:pull',
    { ...input, key: btoa(String.fromCharCode(...pair.raw)) });
  const bytes = new Uint8Array(packet);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(65, 77) },
    await pair.shared(bytes.slice(0, 65)), bytes.subarray(77));
}

export function serveMedia(kind: Pull['kind'], id: string, read: (data: Pull) => Promise<ArrayBuffer>) {
  let closed = false;
  const receive = async (data: Pull & { key: string }, reply: (value: unknown) => void) => {
    if (data.id !== id || data.kind !== kind) return reply(null);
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
