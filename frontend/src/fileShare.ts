import { mediaConfiguration, publishDescription } from './rtcConfig';
import { pullMedia, serveMedia } from './mediaRelay';
// Prefer direct streaming. If ICE fails, relay encrypted pieces without storing the file.
// The device holding the file normally streams it
// straight to the others in the room, peer to peer, while everyone watches: nobody waits for
// an upload. Each viewer's <video> asks for the bytes it needs as it would from a web server;
// a service worker (public/stream-sw.js) hands those requests to this page, which fetches them
// from the sharer in blocks over a data channel. So seeking works, and only what is watched
// is sent.
import { request, socket } from './lib';
import { chosenFile, localFile } from './localFiles';
import { nameType } from './uploads';
import { BLOCK, createRangeReader } from './rangeReader';

const PIECE = 16 * 1024 - 4; // Include the request header in the 16 KiB message budget.
const STALL_MS = 6000;

type Signal = {
  from: string;
  link: string;
  // Which end of the connection sent it: the one watching, or the one with the file.
  role: 'viewer' | 'source';
  description?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
};
type Link = { id: string; peer: string; pc: RTCPeerConnection };
// What a viewer asks the sharer for: bytes `start` up to `end` of the file behind a `local:` link.
type BlockRequest = { id: number; url: string; start: number; end: number };
type Read = { piece(bytes: ArrayBuffer): void; end(failed: boolean): void };
type Upstream = Link & {
  channel: RTCDataChannel;
  opened: Promise<void>;
  pending: RTCIceCandidateInit[];
  reads: Map<number, Read>;
  lastActivity: number;
  close(): void;
};
type Stream = {
  id: string;
  directRetryAt: number;
  lastByte: number;
  relaySequence: number;
  relayReceived: number;
  url: string;
  size: number;
  type: string;
  source: string;
  link?: Upstream;
  connecting?: Promise<Upstream>;
  readers: Set<{ cancel(): void }>;
  // The sharer's device can't be reached, or no longer has the file open.
  waiting: boolean;
  stopped: boolean;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const signal = (link: Link, role: Signal['role'], data: Partial<Signal>) =>
  request('file:signal', { to: link.peer, link: link.id, role, ...data });

// ── The device that has the file ──────────────────────────────────────────────────────────

const viewers = new Map<string, Link>();
function dropViewer(link: Link) {
  if (viewers.get(link.id) === link) viewers.delete(link.id);
  link.pc.close();
}
const drained = (channel: RTCDataChannel) =>
  new Promise<void>((resolve) => {
    const done = () => {
      channel.removeEventListener('bufferedamountlow', done);
      channel.removeEventListener('close', done);
      resolve();
    };
    channel.addEventListener('bufferedamountlow', done);
    channel.addEventListener('close', done);
    if (
      channel.readyState !== 'open' ||
      channel.bufferedAmount <= channel.bufferedAmountLowThreshold
    )
      done();
  });
function serve(link: Link, channel: RTCDataChannel) {
  channel.binaryType = 'arraybuffer';
  channel.bufferedAmountLowThreshold = BLOCK / 4;
  const active = new Set<number>();
  const send = async ({ id, url, start, end }: BlockRequest) => {
    const file = chosenFile(url);
    try {
      if (!file || !(start >= 0 && start < end && end <= file.size && end - start <= BLOCK))
        throw new Error('That part of the file isn’t here.');
      active.add(id);
      const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer());
      // Each piece carries the number of the request it answers.
      for (let at = 0; at < bytes.length && active.has(id); at += PIECE) {
        // Only as fast as it goes out, so a slow connection doesn't fill this device's memory.
        while (
          channel.readyState === 'open' &&
          active.has(id) &&
          channel.bufferedAmount > BLOCK
        )
          await drained(channel);
        if (!active.has(id) || channel.readyState !== 'open') break;
        const piece = new Uint8Array(4 + Math.min(PIECE, bytes.length - at));
        new DataView(piece.buffer).setUint32(0, id);
        piece.set(bytes.subarray(at, at + PIECE), 4);
        channel.send(piece);
      }
      if (active.delete(id)) channel.send(JSON.stringify({ id }));
    } catch {
      active.delete(id);
      if (channel.readyState === 'open') channel.send(JSON.stringify({ id, failed: true }));
    }
  };
  channel.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    // The viewer's player moved on (a seek, say) before this block was sent.
    if (message.stop) active.delete(message.stop);
    else void send(message);
  };
  channel.onclose = () => {
    active.clear();
    dropViewer(link);
  };
}
async function fromViewer({ from, link: id, description, candidate }: Signal) {
  let link = viewers.get(id);
  if (!link) {
    if (description?.type !== 'offer') return;
    // Each viewer keeps one connection to us: a new one replaces the last.
    for (const old of [...viewers.values()]) if (old.peer === from) dropViewer(old);
    const created: Link = { id, peer: from, pc: new RTCPeerConnection(await mediaConfiguration()) };
    link = created;
    viewers.set(id, created);
    created.pc.onconnectionstatechange = () => {
      if (created.pc.connectionState === 'failed') dropViewer(created);
    };
    created.pc.ondatachannel = ({ channel }) => serve(created, channel);
  }
  if (description) {
    await link.pc.setRemoteDescription(description);
    await publishDescription(link.pc, data => signal(link!, 'source', data));
  } else if (candidate) await link.pc.addIceCandidate(candidate);
}

// ── Everyone watching it ──────────────────────────────────────────────────────────────────

const upstreams = new Map<string, Upstream>();
async function connect(stream: Stream): Promise<Upstream> {
  const peer = stream.source;
  const options = await mediaConfiguration();
  if (stream.stopped) throw new Error('No longer watching.');
  const pc = new RTCPeerConnection(options);
  const channel = pc.createDataChannel('file');
  channel.binaryType = 'arraybuffer';
  const id = crypto.randomUUID(),
    reads = new Map<number, Read>();
  let close = () => {};
  let disconnected: ReturnType<typeof setTimeout> | undefined;
  const opened = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => close(), 20_000);
    channel.onopen = () => {
      clearTimeout(timer);
      resolve();
    };
    close = () => {
      clearTimeout(timer);
      clearTimeout(disconnected);
      if (!upstreams.delete(id)) return;
      pc.close();
      reject(new Error('The connection was lost.'));
      for (const read of [...reads.values()]) read.end(true);
      reads.clear();
    };
  });
  opened.catch(() => {});
  const link: Upstream = {
    id,
    peer,
    pc,
    channel,
    opened,
    pending: [],
    reads,
    close,
    lastActivity: Date.now(),
  };
  stream.link = link;
  upstreams.set(id, link);
  channel.onclose = () => link.close();
  pc.onconnectionstatechange = () => {
    clearTimeout(disconnected);
    if (pc.connectionState === 'failed') link.close();
    // Brief Wi-Fi/mobile handovers can recover without discarding buffered transfers.
    else if (pc.connectionState === 'disconnected')
      disconnected = setTimeout(() => link.close(), STALL_MS);
  };
  channel.onmessage = ({ data }) => {
    link.lastActivity = Date.now();
    if (typeof data !== 'string')
      return reads.get(new DataView(data).getUint32(0))?.piece(data.slice(4));
    const message = JSON.parse(data);
    const read = reads.get(message.id);
    reads.delete(message.id);
    read?.end(!!message.failed);
  };
  try {
    await publishDescription(pc, data => signal(link, 'viewer', data));
  } catch (error) {
    link.close();
    throw error;
  }
  return link;
}
async function fromSource({ link: id, description, candidate }: Signal) {
  const link = upstreams.get(id);
  if (!link) return;
  if (description) {
    await link.pc.setRemoteDescription(description);
    for (const queued of link.pending.splice(0))
      await link.pc.addIceCandidate(queued).catch(() => {});
  } else if (candidate) {
    if (link.pc.remoteDescription) await link.pc.addIceCandidate(candidate);
    else link.pending.push(candidate);
  }
}

const streams = new Map<string, Stream>(); // by media id
// A live channel can still deliver too slowly to sustain playback. Closing
// pending reads hands their remaining bytes to the relay without reloading.
export function recoverSlowStream(id: string, quietMs = 0) {
  const stream = streams.get(id);
  if (!stream?.link?.reads.size || stream.stopped) return;
  if (quietMs && Date.now() - stream.lastByte < quietMs) return;
  // Once direct transfer has starved playback, stay on the working relay
  // for this movie. A stalled relay below re-enables direct negotiation.
  stream.directRetryAt = Infinity;
  stream.link.close();
}

const listeners = new Set<() => void>();
function setWaiting(stream: Stream, waiting: boolean) {
  if (stream.waiting === waiting) return;
  stream.waiting = waiting;
  listeners.forEach((listener) => listener());
}
/** Whether the device streaming this media is out of reach right now. */
export const streamWaiting = (mediaId: string) => !!streams.get(mediaId)?.waiting;
export function onStreamChange(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
// The stream's connection to the sharer, made when first needed and again whenever it's lost.
function upstream(stream: Stream) {
  if (stream.connecting) return stream.connecting;
  if (stream.link && upstreams.has(stream.link.id)) return Promise.resolve(stream.link);
  return (stream.connecting ??= connect(stream)
    .then(async (link) => {
      await link.opened;
      if (stream.stopped) {
        link.close();
        throw new Error('No longer watching.');
      }
      return (stream.link = link);
    })
    .finally(() => {
      stream.connecting = undefined;
    }));
}
let requests = 0;
function readBlock(
  link: Upstream,
  stream: Stream,
  start: number,
  end: number,
  piece: (bytes: ArrayBuffer) => void,
) {
  const id = ++requests;
  const started = Date.now();
  let stalledOut: ReturnType<typeof setTimeout> | undefined;
  let received = start;
  let stop = () => {};
  // Nothing for a while: the sharer's device is asleep or out of reach. It carries on if it
  // comes back.
  const watch = () => {
    clearTimeout(stalledOut);
    // A queued block can wait behind another block on a slow link. Only reconnect when
    // the entire connection stops delivering data, not while another request progresses.
    const quietFor = () => Date.now() - Math.max(started, link.lastActivity);
    stalledOut = setTimeout(() => {
      if (quietFor() < STALL_MS) return watch();
      stream.directRetryAt = Date.now() + 15000;
      link.close();
    }, STALL_MS);
  };
  const done = new Promise<void>((resolve, reject) => {
    link.reads.set(id, {
      piece(bytes) {
        watch();
        stream.lastByte = Date.now();
        setWaiting(stream, false);
        received += bytes.byteLength;
        if (received > end) return link.close();
        piece(bytes);
      },
      end: (failed) =>
        failed || received !== end ? reject(new Error('The file isn’t available.')) : resolve(),
    });
    stop = () => {
      if (link.reads.delete(id) && link.channel.readyState === 'open')
        link.channel.send(JSON.stringify({ stop: id }));
      resolve();
    };
  }).finally(() => {
    clearTimeout(stalledOut);
  });
  watch();
  try {
    const asked: BlockRequest = { id, url: stream.url, start, end };
    link.channel.send(JSON.stringify(asked));
  } catch {
    const read = link.reads.get(id);
    link.reads.delete(id);
    read?.end(true);
    link.close();
  }
  return { done, stop };
}
// One request from the player: bytes `start` up to `end`, handed over a piece at a time.
function readRange(stream: Stream, start: number, end: number) {
  const buffered = createRangeReader(start, end, async (from, to, piece, signal) => {
    try {
      // Never let a slow ICE handshake hold up the whole range. Keep it
      // alive in parallel so subsequent blocks can return to direct transfer.
      let link: Upstream | undefined;
      if (stream.link?.channel.readyState === 'open' && upstreams.has(stream.link.id)) link = stream.link;
      else if (!stream.directRetryAt) {
        link = await Promise.race([upstream(stream).catch(() => undefined), sleep(3500).then(() => undefined)]);
        if (!link) stream.directRetryAt = Date.now() + 15000;
      } else if (Date.now() >= stream.directRetryAt) {
        // A retry must never pause a working relay.
        stream.directRetryAt = Date.now() + 30000;
        void upstream(stream).catch(() => {});
      }
      if (signal.aborted) return;
      let offset = from;
      if (link) {
        const block = readBlock(link, stream, from, to, bytes => {
          piece(bytes);
          offset += bytes.byteLength;
        });
        signal.addEventListener('abort', block.stop, { once: true });
        try {
          await block.done;
          return;
        } catch {
          // Continue at the first missing byte without another handshake.
          stream.directRetryAt = Math.max(stream.directRetryAt, Date.now() + 30000);
        } finally {
          signal.removeEventListener('abort', block.stop);
        }
      }
      // Queue the earliest block first so the next frame needn't wait behind
      // later blocks. All ranges share the server's negotiated request limit.
      const pending = [];
      while (!signal.aborted && offset < to) {
        const length = Math.min(65536, to - offset);
        const input = { kind: 'file' as const, id: stream.id, start: offset, length };
        const seq = ++stream.relaySequence;
        const read = async () => {
          const bytes = await pullMedia(input, signal);
          if (bytes.byteLength !== length) throw Error('Incomplete relay range');
          stream.relayReceived = Math.max(stream.relayReceived, seq);
          return bytes;
        };
        pending.push({ seq, read, first: read().catch(() => undefined) });
        offset += length;
      }
      // A lost reply otherwise blocks all later bytes for the full socket timeout.
      // Retry only the next needed piece, once, if newer requests are succeeding.
      // Both attempts share the same connection limit and only one is consumed.
      for (const { seq, read, first } of pending) {
        if (signal.aborted) return;
        let timer = 0;
        const retry = new Promise<ArrayBuffer>((resolve, reject) => {
          timer = window.setTimeout(() => {
            if (!signal.aborted && stream.relayReceived >= seq + 3)
              read().then(resolve, reject);
            else reject(Error('No later data'));
          }, 1200);
        });
        const bytes = await Promise.any([first.then(value => {
          if (!value) throw Error('Missing reply');
          return value;
        }), retry]).finally(() => clearTimeout(timer));
        if (signal.aborted) return;
        stream.lastByte = Date.now();
        setWaiting(stream, false);
        piece(bytes);
      }
    } catch (error) {
      if (!signal.aborted && !stream.stopped && Date.now() - stream.lastByte >= STALL_MS) {
        if (stream.directRetryAt === Infinity) stream.directRetryAt = Date.now();
        setWaiting(stream, true);
      }
      throw error;
    }
  });
  const reader = {
    next: buffered.next,
    cancel() {
      buffered.cancel();
      stream.readers.delete(reader);
    },
  };
  stream.readers.add(reader);
  return reader;
}
// A request from the player, passed on by the service worker: answer with the response's
// status and headers, then a piece of the body each time it asks.
function answer(event: MessageEvent) {
  if (event.data?.type !== 'p2p-range') return;
  const port = event.ports[0],
    stream = streams.get(String(event.data.path).split('/')[2]);
  if (!stream) {
    port.postMessage(null);
    return port.close();
  }
  const { size } = stream;
  const range = /^bytes=(\d*)-(\d*)$/.exec(event.data.range || '');
  let start = 0,
    end = size;
  if (range?.[1]) {
    start = Number(range[1]);
    if (range[2]) end = Math.min(size, Number(range[2]) + 1);
  } else if (range?.[2]) start = Math.max(0, size - Number(range[2]));
  const satisfiable = start < end;
  port.postMessage({
    status: !satisfiable ? 416 : range ? 206 : 200,
    headers: {
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Type': stream.type,
      ...(satisfiable ? { 'Content-Length': String(end - start) } : {}),
      ...(!satisfiable
        ? { 'Content-Range': `bytes */${size}` }
        : range
          ? { 'Content-Range': `bytes ${start}-${end - 1}/${size}` }
          : {}),
    },
  });
  const reader = readRange(stream, start, Math.max(start, end));
  port.onmessage = async ({ data }) => {
    if (!data) {
      reader.cancel();
      return port.close();
    }
    const piece = await reader.next();
    if (piece) port.postMessage(piece, [piece]);
    else {
      port.postMessage(null);
      reader.cancel();
      port.close();
    }
  };
}
let worker: Promise<void> | undefined;
// The service worker has to be in charge of this page before the player asks for anything.
const ready = () =>
  (worker ??= (async () => {
    const workers = navigator.serviceWorker;
    await workers.register('/stream-sw.js');
    const { active } = await workers.ready;
    workers.addEventListener('message', answer);
    workers.startMessages();
    if (workers.controller) return;
    const claimed = new Promise((resolve) =>
      workers.addEventListener('controllerchange', resolve, { once: true }),
    );
    active?.postMessage('claim');
    await Promise.race([
      claimed,
      sleep(5000).then(() => {
        if (!workers.controller) throw new Error('The stream worker didn’t start.');
      }),
    ]);
  })().catch((error) => {
    navigator.serviceWorker?.removeEventListener('message', answer);
    worker = undefined;
    throw error;
  }));

let awake: ReturnType<typeof setInterval> | undefined;
/**
 * Streams a file from the device of the person sharing it. Resolves with the address to give
 * a <video>, or rejects where that can't work (no service worker: an old browser, or no HTTPS).
 */
export async function watchFile(media: { id: string; url: string }, source: string) {
  const file = localFile(media.url);
  if (!file) throw new Error('Not a file played from a device.');
  await ready();
  const stream: Stream = {
    id: media.id, directRetryAt: 0, lastByte: Date.now(), relaySequence: 0, relayReceived: 0,
    url: media.url,
    size: file.size,
    type: nameType(file.name) || 'application/octet-stream',
    source,
    readers: new Set(),
    waiting: false,
    stopped: false,
  };
  streams.set(media.id, stream);
  // Browsers put an idle service worker to sleep, which would cut the stream off.
  awake ??= setInterval(() => navigator.serviceWorker.controller?.postMessage('awake'), 20_000);
  return {
    src: `/p2p/${media.id}`,
    stop() {
      stream.stopped = true;
      if (streams.get(media.id) === stream) streams.delete(media.id);
      for (const reader of [...stream.readers]) reader.cancel();
      stream.link?.close();
      if (!streams.size) {
        clearInterval(awake);
        awake = undefined;
      }
      listeners.forEach((listener) => listener());
    },
  };
}

let inbox = Promise.resolve();
const receive = (incoming: Signal) => {
  // One at a time, in order: a connection's description has to be in place before its candidates.
  inbox = inbox
    .then(() => (incoming.role === 'viewer' ? fromViewer(incoming) : fromSource(incoming)))
    .catch(() => {});
};
/** Starts answering friends who want a file that's open on this device, and the reverse. */
export function serveCurrentFile(id: string, url: string) {
  return serveMedia('file', id, async ({ start, length }) => {
    const file = chosenFile(url);
    if (!file || start + length > file.size) throw Error();
    return file.slice(start, start + length).arrayBuffer();
  });
}

export function shareFiles() {
  socket.on('file:signal', receive);
  return () => {
    socket.off('file:signal', receive);
    for (const link of [...viewers.values()]) dropViewer(link);
  };
}
