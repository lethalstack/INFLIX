import { z } from 'zod/v3';

const pull = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(['screen', 'file', 'poster']),
  key: z.string().length(88),
  start: z.number().int().nonnegative().safe(),
  length: z.number().int().positive().max(65536),
});

// Pull only from the current presenter/file owner. Do not persist payloads in
// the playlist, room history or database. Limit independently of room controls.
export function attachMediaRelay(io, socket, current, event) {
  // Ephemeral preparation reports. Only the server identifies the viewer.
  event('media:buffer', async data => {
    const report = z.object({
      id: z.string().uuid(), revision: z.number().finite(), percent: z.number().int().min(0).max(100),
    }).parse(data);
    const room = await current();
    if (room.currentId !== report.id || room.playback.playing || room.playback.position !== 0 ||
        room.playback.updatedAt !== report.revision ||
        !room.playlist.some(item => item.id === report.id && item.url.startsWith('local:'))) return;
    io.to(room.code).emit('media:buffer', { ...report, person: socket.data.personId });
  });
  let active = 0, availableAt = 0;
  socket.on('media:pull', async (data, reply) => {
    if (typeof reply !== 'function') return;
    if (active >= 24) return reply({ ok: false });
    active++;
    try {
      const input = pull.parse(data);
      // Pace requests instead of dropping whole blocks when a burst reaches
      // the limit. Cap each viewer at 32 x 64 KiB/s, with bounded outstanding work.
      const now = Date.now();
      const at = Math.max(now, availableAt);
      availableAt = at + 32;
      if (at > now) await new Promise(resolve => setTimeout(resolve, at - now));
      if (!socket.connected) return;
      const room = await current();
      const people = room.people instanceof Map ? [...room.people.values()] : Object.values(room.people);
      const presenter = people.find(p => p.online && p.screenId);
      const poster = input.kind === 'poster';
      const item = room.playlist.find(m => m.id === (poster ? input.id : room.currentId));
      const source = input.kind === 'screen'
        ? presenter?.screenId === input.id && presenter
        : (poster ? !item?.adult && item?.kind === 'video' : !presenter) && item?.id === input.id && item.url.startsWith('local:') && people.find(p => p.id === item.by);
      if (!source?.online || !source.socketId || source.socketId === socket.id) throw Error();
      const local = io.sockets.sockets.get(source.socketId);
      const packet = local
        ? await local.timeout(4500).emitWithAck('media:read', input)
        : (await io.to(source.socketId).timeout(4500).emitWithAck('media:read', input))[0];
      if (!Buffer.isBuffer(packet) || packet.length > input.length + 93 || packet.length <= 93)
        throw Error();
      reply({ ok: true, packet, ...(input.kind === 'file' && {fileWindow: 24}) });
    } catch {
      reply({ ok: false });
    } finally {
      active--;
    }
  });
}
