import { providerDiscovery, providerMedia } from './providers.js';
import { discovery } from './youtube.js';
import {enabled,visit,trackState} from './admin/metrics.js';
import { memberMessage } from './roomMessages.js';
import { attachMediaRelay } from './mediaRelay.js';
import { partyReceipt, queueRoom } from './push.js';
import recovery from '../../shared/roomRecovery.json' with { type: 'json' };
import { prepareTheme, themeInfo, themeImage } from './roomTheme.js';
import { reactToMessage, roomReaction } from './reaction.js';
import { prohibited } from './safety.js';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod/v3';
import { deleteUploads, droppedUploads, sameSecret } from './uploads.js';
import { cleanupAiRoom } from './ai/cleanup.js';

// Only allow Google account photo hosts, never arbitrary remote images.
export const avatarSchema = z.string().max(2048).url()
  .regex(/^https:\/\/lh\d+\.googleusercontent\.com\//i).nullable();

const identity = z.object({
  id: z.string().uuid(),
  token: z.string().min(32).max(128),
  name: z.string().trim().min(1).max(40),
});
const codeSchema = z.string().regex(/^[A-Z2-9]{6}$/);
// A request about one person or one queue item. Whether it exists is checked afterwards, so
// the reply can say so plainly.
const idSchema = z.object({ id: z.string().min(1).max(64) });
const offCall = { inCall: false, mic: false, camera: false };
// Sent when rejoining after a dropped connection, so an ongoing call isn't reset.
export const callSchema = z
  .object({ inCall: z.boolean(), mic: z.boolean(), camera: z.boolean() })
  .transform((call) => (call.inCall ? call : offCall))
  .default(offCall);
// Optional for clients predating generation-aware call negotiation.
export const callSignalSchema = z.object({
  to: z.string().uuid(),
  revision: z.number().int().safe().nonnegative().optional(),
  rebuild: z.boolean().optional(),
  recover: z.boolean().optional(),
  description: z.object({ type: z.enum(['offer', 'answer']), sdp: z.string().max(65536) }).optional(),
  candidate: z.record(z.unknown()).optional(),
});
const mediaSchema = z.object({
  title: z.string().trim().min(1).max(100),
  url: z
    .string()
    .url()
    .max(2048)
    // A web link, or a file played from the device of whoever added it (its name and size).
    .refine(
      (value) => /^https?:\/\//i.test(value) || /^local:[^#]+#\d+$/.test(value),
      'Use an http or https media URL.',
    ),
  kind: z.enum(['video', 'audio']),

});

export function playDiscovery(room, by, data) {
  if (screenOwner(room)) throw new Error('Stop sharing before changing the video.');
  const { video, title, after } = z.object({
    video: z.string().regex(/^[\w-]{11}$/),
    title: z.string().max(100),
    after: z.object({ id: z.string(), revision: z.number() }).optional(),
  }).parse(data);
  if (after && (room.hostId !== by || room.currentId !== after.id ||
      room.playlist.at(-1)?.id !== after.id || room.playback.playing ||
      room.playback.updatedAt !== after.revision)) throw new Error('Autoplay cancelled. The room changed.');
  const url = 'https://www.youtube.com/watch?v=' + video;
  playUrl(room, by, url, title);
}

export function playProvider(room, by, data) {
  if (screenOwner(room)) throw new Error('Stop sharing before changing the video.');
  const { url, title } = providerMedia.parse(data);
  playUrl(room, by, url, title);
}

function playUrl(room, by, url, title) {
  let item = room.playlist.find(m => m.url === url);
  if (!item) {
    if (room.playlist.length >= 40) throw new Error('Your queue is full. Remove an item first.');
    item = roomMedia(room, by, { url, title, kind: 'video' });
    room.playlist.push(item);
  }
  room.currentId = item.id;
  room.playback = { position: 0, playing: true, rate: 1, updatedAt: Date.now() };
}

export function roomMedia(room, by, data) {
  const fields = mediaSchema.parse(data);
  if (prohibited(fields.url)) throw new Error('This source is not supported.');
  return { ...fields, id: randomUUID(), by };
}

// Sets up the peer-to-peer connection that streams such a file to someone watching. `role` is
// the sender's end of it, and `link` tells one connection from the next between the same two.
export const fileSignalSchema = z.object({
  to: z.string().uuid(),
  link: z.string().min(1).max(64),
  role: z.enum(['viewer', 'source']),
  description: z
    .object({ type: z.enum(['offer', 'answer']), sdp: z.string().max(65536) })
    .optional(),
  candidate: z.record(z.unknown()).optional(),
});
// A share belongs to the current socket's participant record. Rejoining replaces
// that record, so an old capture cannot be published by a new connection.
function roomPeople(room) {
  return room.people instanceof Map ? [...room.people.values()] : Object.values(room.people);
}

// Only the current file's source or a controller can report completion. Compare
// both the item and revision inside the room mutation, so a seek or second
// report cannot skip the next clip. File durations are known only to clients.
export function finishFile(room, actor, data) {
  const { id, updatedAt, duration } = idSchema.extend({
    updatedAt: z.number().finite(),
    duration: z.number().positive().finite(),
  }).parse(data);
  const index = room.playlist.findIndex(item => item.id === id);
  const item = room.playlist[index];
  const now = Date.now();
  if (room.currentId !== id || !item?.url.startsWith('local:') ||
      room.playlist.length < 2 || screenOwner(room) || !room.playback.playing ||
      updatedAt !== room.playback.updatedAt || positionAt(room.playback, now) + 0.25 < duration ||
      (actor !== item.by && !permitted(room, actor, 'control'))) return false;
  room.currentId = room.playlist[(index + 1) % room.playlist.length].id;
  room.playback = { position: 0, playing: true, rate: 1, updatedAt: now };
  return true;
}

export function screenOwner(room) {
  return roomPeople(room).find(person => person.online && person.screenId);
}

export function applySettings(room, input) {
  Object.assign(room, input);
  if (input.screenRequests === false) {
    for (const person of roomPeople(room)) delete person.screenPermission;
  }
}

export function screenPermission(room, person, data) {
  const { action, id } = z.object({
    action: z.enum(['request', 'cancel', 'allow', 'decline']),
    id: z.string().uuid().optional(),
  }).parse(data);
  if (action === 'cancel') {
    delete person.screenPermission;
    return;
  }
  if (room.screenRequests !== true) throw new Error('The host disabled screen sharing requests.');
  if (screenOwner(room)) throw new Error('Someone is already sharing.');
  if (action === 'request') {
    if (person.id !== room.hostId && person.screenPermission !== 'approved')
      person.screenPermission = 'pending';
    return;
  }
  if (person.id !== room.hostId) throw new Error(deniedMessage('host'));
  const guest = roomPeople(room).find(p => p.id === id && p.online);
  if (guest?.screenPermission !== 'pending') throw new Error('This request is no longer active.');
  guest.screenPermission = action === 'allow' ? 'approved' : 'declined';
}

export function updateScreen(room, person, data) {
  const { id, active } = z.object({ id: z.string().uuid(), active: z.boolean() }).parse(data);
  const owner = screenOwner(room);
  if (!active) {
    if (owner?.screenId !== id || (owner.id !== person.id && room.hostId !== person.id))
      throw new Error('Only the presenter or host can stop this share.');
    delete owner.screenId;
    return;
  }
  if (room.hostId !== person.id && (room.screenRequests !== true || person.screenPermission !== 'approved'))
    throw new Error('Ask the host before sharing your screen.');
  if (owner) throw new Error('Someone is already sharing.');
  if (room.playback.playing) {
    const now = Date.now();
    room.playback = { ...room.playback, position: positionAt(room.playback, now), playing: false, updatedAt: now };
  }
  for (const member of roomPeople(room)) delete member.screenPermission;
  person.screenId = id;
}

export function relayScreen(io, room, from, data) {
  const { to, screenId, ...signal } = fileSignalSchema.extend({ screenId: z.string().uuid() }).parse(data);
  const owner = screenOwner(room);
  const target = room.people instanceof Map ? room.people.get(to) : room.people[to];
  const source = signal.role === 'source';
  if (!target?.online || from === to || owner?.screenId !== screenId ||
      owner.id !== (source ? from : to) ||
      (signal.description && signal.description.type !== (source ? 'offer' : 'answer')))
    throw new Error('This screen share is no longer available.');
  io.to(target.socketId).emit('screen:signal', { from, screenId, ...signal });
}

/**
 * Whether a person may do something that needs 'host', 'control' (playback and queue order) or 'add'
 * (adding to the queue). The host can do everything; the host can hand out queue access per person,
 * or give everyone the remote with the everyoneControls setting.
 */
export function permitted(room, id, need) {
  if (!need || room.hostId === id) return true;
  if (need === 'host') return false;
  if (room.everyoneControls) return true;
  return need === 'add' && (room.queueAccess ?? []).includes(id);
}
export const deniedMessage = (need) =>
  need === 'add' ? 'Ask the host to let you add to the queue.' : 'Only the host can do that.';
// Chat is kept for the life of the room (up to this many messages); live updates carry only the
// latest ones, and joining sends the whole history.
export const MAX_MESSAGES = 5000;
export const MAX_PARTICIPANTS = 10;
export const STATE_MESSAGES = 100;
// A room is never closed while anyone is in it. Once everyone has gone it closes, unless
// something is still playing: then it is kept this long, so people whose connections dropped
// (locked phones, say) find it again.
export const EMPTY_MS = 6 * 3600_000;
export const isAbandoned = (room, people, emptyMs = EMPTY_MS, now = Date.now()) =>
  !people.length && (!room.playback.playing || now - (room.lastActivity ?? now) >= emptyMs);
export const positionAt = (playback, now = Date.now()) =>
  playback.position +
  (playback.playing ? (Math.max(0, now - playback.updatedAt) / 1000) * playback.rate : 0);
export function attachRooms(
  io,
  {
    graceMs = recovery.graceMs,
    callGraceMs = 15_000,
    emptyMs = EMPTY_MS,
    aiSessions = null,
    // Rooms one address may create in a minute. The browser tests create more than that.
    createLimit = Number(process.env.ROOM_CREATE_LIMIT) || 12,
  } = {},
) {
  const rooms = new Map();
  const timers = new Set();
  const creationLimits = new Map();
  const snapshot = (room, full = false) => ({
    ...room,
    metricId: undefined,
    supportsThemes: true,
    supportsYouTube: true,
    theme: themeInfo(room),
    messages: full ? room.messages : room.messages.slice(-STATE_MESSAGES),
    messageRotation: undefined,
    banned: undefined,
    participants: [...room.people.values()].map(({ token, socketId, timer, ...person }) => person),
    people: undefined,
    serverTime: Date.now(),
  });
  const broadcast = (room) => {
    trackState(room);
    room.lastActivity = Date.now();
    io.to(room.code).emit('room:state', snapshot(room));
  };
  const discard = (room) => {
    rooms.delete(room.code);
    void deleteUploads(droppedUploads(room.playlist, []));
    void cleanupAiRoom(room.code, aiSessions).catch((error) => console.error('Could not clean up room AI data:', error));
  };
  const endRoom = (room, message) => {
    io.to(room.code).emit('room:ended', { message });
    for (const p of room.people.values()) {
      clearTimeout(p.timer);
      timers.delete(p.timer);
      const s = io.sockets.sockets.get(p.socketId);
      if (s) {
        s.leave(room.code);
        s.data = {};
      }
    }
    rooms.delete(room.code);
    void deleteUploads(droppedUploads(room.playlist, []));
    void cleanupAiRoom(room.code, aiSessions).catch((error) => console.error('Could not clean up room AI data:', error));
  };
  const system = (room, text) => {
    room.messages.push({ id: randomUUID(), name: 'inflix', text, at: Date.now(), system: true });
    room.messages = room.messages.slice(-MAX_MESSAGES);
  };
  const remove = (room, id) => {
    const person = room.people.get(id);
    if (!person) return;
    clearTimeout(person.timer);
    timers.delete(person.timer);
    room.people.delete(id);
    room.queueAccess = room.queueAccess.filter((p) => p !== id);
    system(room, memberMessage(room, 'leave', person.name));
    if (!room.people.size) {
      room.lastActivity = Date.now();
      if (isAbandoned(room, [], emptyMs)) discard(room);
      return;
    }
    if (room.hostId === id) {
      room.hostId = (
        [...room.people.values()].find((p) => p.online) || [...room.people.values()][0]
      ).id;
      system(room, `${room.people.get(room.hostId).name} is now the host.`);
    }
    broadcast(room);
  };
  io.on('connection', (socket) => {
    let windowStart = Date.now(),
      count = 0,
      signals = 0;
    const event = (name, handler) =>
      socket.on(name, async (data, ack) => {
        const reply = typeof ack === 'function' ? ack : () => {};
        try {
          if (Date.now() - windowStart > 10_000) {
            windowStart = Date.now();
            count = 0;
            signals = 0;
          }
          // Connection setup sends a burst of ICE candidates per peer, so it gets its own budget.
          if (name.endsWith(':signal') ? ++signals > 800 : ++count > 140)
            throw new Error('A little too fast. Please try again in a moment.');
          const result = await handler(data);
          reply({ ok: true, ...result });
        } catch (error) {
          reply({
            ok: false,
            error:
              error instanceof z.ZodError
                ? 'Please check your details and try again.'
                : error.message || 'Something went wrong.',
          });
        }
      });
    const current = (need) => {
      const room = rooms.get(socket.data.code);
      if (!room || room.people.get(socket.data.personId)?.socketId !== socket.id)
        throw new Error('Join a room to continue.');
      if (!permitted(room, socket.data.personId, need)) throw new Error(deniedMessage(need));
      return room;
    };
    const join = async (room, user, call = offCall, created = false) => {
      if (socket.data.code && socket.data.code !== room.code)
        throw new Error('Leave your current room first.');
      const existing = room.people.get(user.id);
      if (
        existing &&
        (existing.token.length !== user.token.length ||
          !timingSafeEqual(Buffer.from(existing.token), Buffer.from(user.token)))
      )
        throw new Error('This session could not be restored. Please open a new tab.');
      if (room.banned.has(user.id)) throw new Error('You were removed from this room.');
      // Everyone had left a room that was still playing: whoever returns first hosts it.
      const empty = !room.people.size;
      if (room.locked && !existing && !empty)
        throw new Error('This room is locked. Ask the host to unlock it.');
      if (room.people.size >= MAX_PARTICIPANTS && !existing) throw new Error(`This room is full (${MAX_PARTICIPANTS} people).`);
      const commitJoin = async () => {
        await aiSessions?.registerParticipant({
          roomCode: room.code,
          participantId: user.id,
          participantToken: user.token,
          existingParticipant: Boolean(existing),
          lockHeld: true,
        });
        if (empty) room.hostId = user.id;
        if (existing) {
          clearTimeout(existing.timer);
          timers.delete(existing.timer);
          if (existing.socketId && existing.socketId !== socket.id) {
            const old = io.sockets.sockets.get(existing.socketId);
            if (old) {
              old.leave(room.code);
              old.data = {};
              old.emit('room:ended', { message: 'Your session was opened in another tab.' });
            }
          }
        }
        room.people.set(user.id, {
          id: user.id,
          token: user.token,
          name: user.name,
          socketId: socket.id,
          online: true,
          ...call,
        });
      };
      if (aiSessions?.withRoomLock) await aiSessions.withRoomLock(room.code, commitJoin);
      else await commitJoin();
      socket.data = { code: room.code, personId: user.id };
      await socket.join(room.code);
      if (!existing) system(room, memberMessage(room, 'join', user.name));
      broadcast(room);
      visit(socket,room,created);
      return { room: snapshot(room, true), fresh: !existing };
    };
    event('room:create', async (data) => {
      const input = z.object({ identity, name: z.string().trim().min(1).max(48) }).parse(data);
      if (socket.data.code) throw new Error('Leave your current room first.');
      const address = socket.handshake.address;
      const limit = creationLimits.get(address) || { count: 0, at: Date.now() };
      if (Date.now() - limit.at > 60_000) {
        limit.count = 0;
        limit.at = Date.now();
      }
      if (++limit.count > createLimit || rooms.size >= 1000)
        throw new Error('Please wait a minute before creating another room.');
      creationLimits.set(address, limit);
      let code;
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      do {
        code = [...randomBytes(6)].map((n) => alphabet[n % alphabet.length]).join('');
      } while (rooms.has(code));
      const room = {
        code,
          ...(enabled()?{metricId:randomUUID()}:{}),
          name: input.name,
        hostId: input.identity.id,
        locked: false,
        everyoneControls: false,
        screenRequests: false,
        queueAccess: [],
        people: new Map(),
        banned: new Set(),
        playlist: [],
        currentId: null,
        playback: { position: 0, playing: false, rate: 1, updatedAt: Date.now() },
        messages: [],
      };
      rooms.set(code, room);
      return { ...await join(room, input.identity, offCall, true), receipt: partyReceipt(data.account) };
    });
    event('room:resume-check', async (data) => {
      const {code, identity: user} = z.object({code: codeSchema, identity: identity}).parse(data);
      const room = rooms.get(code);
      const person = room?.people.get(user.id);
      if (!room || room.closed || !person || person.online || !sameSecret(person.token, user.token))
        return { available: false };
      return { available: true, name: room.name };
    });
    event('room:join', (data) => {
      const input = z.object({ code: codeSchema, identity, call: callSchema }).parse(data);
      const room = rooms.get(input.code);
      if (!room)
        throw new Error('That room could not be found. Check the code or create a new one.');
      return join(room, input.identity, input.call);
    });
    event('room:leave', async () => {
      const room = current();
      const id = socket.data.personId;
      await socket.leave(room.code);
      socket.data = {};
      remove(room, id);
    });
    event('room:avatar', (data) => {
      const room = current();
      room.people.get(socket.data.personId).avatarUrl = avatarSchema.parse(data?.avatarUrl);
      broadcast(room);
    });

    event('room:rename', (data) => {
      const room = current();
      room.people.get(socket.data.personId).name = identity.shape.name.parse(data?.name);
      broadcast(room);
    });

    event('room:theme-image', async (data) => themeImage(await current(), data?.version));
    event('room:theme', async (data) => {
      const { code } = await current('host');
      const theme = await prepareTheme(data);
      const apply = (room) => {
        if (room.code !== code) throw new Error('Room changed.');
        room.theme = { ...theme, owner: room.hostId };
      };
      const room = current('host');
      apply(room);
      broadcast(room);
    });
    event('room:settings', (data) => {
      const room = current('host');
      const input = z
        .object({
          locked: z.boolean().optional(),
          everyoneControls: z.boolean().optional(),
          screenRequests: z.boolean().optional(),
          name: z.string().trim().min(1).max(48).optional(),
        })
        .parse(data);
      applySettings(room, input);
      broadcast(room);
    });
    event('room:transfer', (data) => {
      const room = current('host');
      const { id } = idSchema.parse(data);
      if (!room.people.get(id)?.online) throw new Error('That person is not connected.');
      room.hostId = id;
      system(room, `${room.people.get(id).name} is now the host.`);
      broadcast(room);
    });
    event('room:queue-access', (data) => {
      const room = current('host');
      const input = z.object({ id: z.string().uuid(), allowed: z.boolean() }).parse(data);
      const person = room.people.get(input.id);
      if (!person) throw new Error('That person has already left.');
      room.queueAccess = room.queueAccess.filter((id) => id !== input.id);
      if (input.allowed) room.queueAccess.push(input.id);
      system(
        room,
        input.allowed
          ? `${person.name} can now add to the queue.`
          : `${person.name} can no longer add to the queue.`,
      );
      broadcast(room);
    });
    event('room:kick', (data) => {
      const room = current('host');
      const { id } = idSchema.parse(data);
      if (id === room.hostId) throw new Error('You cannot remove yourself.');
      const person = room.people.get(id);
      if (!person) throw new Error('That person has already left.');
      room.banned.add(id);
      const target = io.sockets.sockets.get(person.socketId);
      if (target) {
        target.leave(room.code);
        target.data = {};
        target.emit('room:ended', { message: 'The host removed you from this room.' });
      }
      remove(room, id);
    });
    event('room:close', () => {
      endRoom(current('host'), 'The host ended this watch party. See you next time!');
    });
    event('chat:send', (data) => {
      const room = current();
      const input = z.object({
        text: z.string().trim().min(1).max(1500),
        id: z.string().uuid().optional(),
        roomCode: z.string().min(1).max(16).optional(),
        personId: z.string().min(1).max(64).optional(),
      }).parse(data);

      const p = room.people.get(socket.data.personId);

      if (
        (input.roomCode && input.roomCode !== room.code) ||
        (input.personId && input.personId !== p.id)
      ) {
        throw new Error('Your room membership changed.');
      }
      const id = input.id || randomUUID();
      const existing = room.messages.find((message) => message.id === id);

      if (existing) {
        if (
          existing.system ||
          existing.personId !== p.id ||
          existing.text !== input.text
        ) {
          throw new Error('Invalid message identifier.');
        }
        return { message: existing };
      }

      const message = {
        id,
        personId: p.id,
        name: p.name,
        text: input.text,
        at: Date.now(),
      };

      room.messages.push(message);
      room.messages = room.messages.slice(-MAX_MESSAGES);
      broadcast(room);
      queueRoom(room.code, room.people.values(), message);
      return { message };
    });
    event('chat:react', async data => {
      const value = reactToMessage(current(), socket.data.personId, data);
      io.to(value.code).emit('chat:reactions', value);
    });
    event('reaction:send', (data) => {
      const room = current();
      const personId = socket.data.personId;
      const person = room.people.get(personId);
      io.to(room.code).emit('reaction', roomReaction(data, personId, person.name));
    });

    const browseProvider = providerDiscovery();
    event('provider:browse', async data => {
      await current();
      return browseProvider(data);
    });
    event('provider:play', data => {
      const room = current('control');
      playProvider(room, socket.data.personId, data);
      broadcast(room);
    });
    const discover = discovery();
    event('youtube:browse', async data => {
      await current();
      return discover(data);
    });
    event('youtube:play', data => {
      const room = current('control');
      playDiscovery(room, socket.data.personId, data);
      broadcast(room);
    });
    event('media:add', (data) => {
      const room = current('add');
      if (room.playlist.length >= 40) throw new Error('Your queue is full. Remove an item first.');
      const media = roomMedia(room, socket.data.personId, data);
      room.playlist.push(media);
      if (!room.currentId) {
        room.currentId = media.id;
        room.playback = { position: 0, playing: false, rate: 1, updatedAt: Date.now() };
      }
      broadcast(room);
    });
    event('file:ended', (data) => {
      const room = current();
      if (finishFile(room, socket.data.personId, data)) broadcast(room);
    });
    event('media:select', (data) => {
      const room = current('control');
      if (screenOwner(room)) throw new Error('Stop sharing before changing the current video.');
      const { id } = idSchema.parse(data);
      if (!room.playlist.some((m) => m.id === id))
        throw new Error('That item is no longer in the queue.');
      room.currentId = id;
      room.playback = { position: 0, playing: false, rate: 1, updatedAt: Date.now() };
      broadcast(room);
    });
    event('media:remove', (data) => {
      const room = current('control');
      if (screenOwner(room) && room.currentId === data?.id) throw new Error('Stop sharing before changing the current video.');
      const { id } = idSchema.parse(data);
      const before = room.playlist;
      room.playlist = room.playlist.filter((m) => m.id !== id);
      void deleteUploads(droppedUploads(before, room.playlist));
      if (room.currentId === id) {
        room.currentId = room.playlist[0]?.id || null;
        room.playback = { position: 0, playing: false, rate: 1, updatedAt: Date.now() };
      }
      broadcast(room);
    });
    event('playback:update', (data) => {
      const room = current('control');
      if (screenOwner(room)) throw new Error('Stop screen sharing before resuming playback.');
      const input = z
        .object({
          mediaId: z.string().uuid(),
          playing: z.boolean().optional(),
          position: z.number().finite().min(0).max(864000).optional(),
          rate: z.number().min(0.25).max(2).optional(),
        })
        .parse(data);
      if (!room.currentId || input.mediaId !== room.currentId)
        throw new Error('The media has changed. Try again.');
      room.playback = {
        playing: input.playing ?? room.playback.playing,
        position: input.position ?? positionAt(room.playback),
        rate: input.rate ?? room.playback.rate,
        updatedAt: Date.now(),
      };
      const confirmed = {
        playback: room.playback,
        currentId: room.currentId,
        serverTime: Date.now(),
      };

      io.to(room.code).emit('playback:state', confirmed);

      return confirmed;
    });
    event('playback:sync', () => {
      const room = current();
      return { playback: room.playback, currentId: room.currentId, serverTime: Date.now() };
    });
    event('call:status', (data) => {
      const room = current();
      const status = z
        .object({ inCall: z.boolean(), mic: z.boolean(), camera: z.boolean() })
        .parse(data);
      Object.assign(
        room.people.get(socket.data.personId),
        status.inCall ? status : { inCall: false, mic: false, camera: false },
      );
      broadcast(room);
    });
    event('call:signal', (data) => {
      const room = current();
      const input = callSignalSchema.parse(data);
      const target = room.people.get(input.to);
      if (!room.people.get(socket.data.personId).inCall || !target?.online || !target.inCall)
        throw new Error('That person is not in the call.');
      io.to(target.socketId).emit('call:signal', {
        from: socket.data.personId,
        revision: input.revision,
        rebuild: input.rebuild,
        recover: input.recover,
        description: input.description,
        candidate: input.candidate,
      });
    });
    event('screen:permission', (data) => {
      const room = current();
      screenPermission(room, room.people.get(socket.data.personId), data);
      broadcast(room);
    });
    event('screen:set', (data) => {
      const room = current();
      updateScreen(room, room.people.get(socket.data.personId), data);
      broadcast(room);
    });
    attachMediaRelay(io, socket, current);
    event('screen:signal', (data) => {
      relayScreen(io, current(), socket.data.personId, data);
    });
    event('file:signal', (data) => {
      const room = current();
      const { to, ...signal } = fileSignalSchema.parse(data);
      const target = room.people.get(to);
      if (!target?.online || to === socket.data.personId)
        throw new Error('That person isn’t here right now.');
      io.to(target.socketId).emit('file:signal', { from: socket.data.personId, ...signal });
    });
    // Presentation hint only. A missing socket is still unavailable for calls and controls.
    event('room:background', hidden => {
      if (socket.data.code) socket.data.background = hidden === true;
    });
    event('clock:ping', () => ({ serverTime: Date.now() }));
    socket.on('disconnect', () => {
      const room = rooms.get(socket.data.code),
        person = room?.people.get(socket.data.personId);
      if (!person || person.socketId !== socket.id) return;
      // Call status is kept: the call is peer-to-peer and survives a brief reconnect.
      delete person.screenId;
      delete person.screenPermission;
      person.online = false;
      if (socket.data.background) person.watchingUntil = Date.now() + 120_000;
      person.timer = setTimeout(() => remove(room, person.id), graceMs);
      person.timer.unref();
      timers.add(person.timer);
      // If they don't come back quickly (e.g. closed the tab), they're no longer in the call.
      const callTimer = setTimeout(() => {
        timers.delete(callTimer);
        if (room.people.get(person.id) !== person || person.online || !person.inCall) return;
        Object.assign(person, offCall);
        broadcast(room);
      }, callGraceMs);
      callTimer.unref();
      timers.add(callTimer);
      broadcast(room);
    });
  });
  const cleanup = setInterval(() => {
    for (const [key, value] of creationLimits)
      if (Date.now() - value.at > 60_000) creationLimits.delete(key);
  }, 60_000);
  cleanup.unref();
  const emptySweep = setInterval(
    () => {
      for (const room of rooms.values())
        if (isAbandoned(room, [...room.people.values()], emptyMs)) discard(room);
    },
    Math.min(60_000, emptyMs / 2),
  );
  emptySweep.unref();
  return {
    rooms,
    dispose() {
      clearInterval(cleanup);
      clearInterval(emptySweep);
      for (const t of timers) clearTimeout(t);
      timers.clear();
    },
  };
}
