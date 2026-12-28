import { recoverSlowStream } from './fileShare';
import { useEffect, useState, type RefObject } from 'react';
import { socket } from './lib';
import type { Playback, Room } from './types';

export type BufferStatus = { label: string; percent?: number };
type Report = { id: string; revision: number; person: string; percent: number };

// Count only the contiguous range at the playhead, never an MP4 footer or seek probe.
export function reserve(video: HTMLVideoElement) {
  const ranges = video.buffered;
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= video.currentTime + 0.05 && ranges.end(i) > video.currentTime)
      return ranges.end(i) - video.currentTime;
  }
  return 0;
}

export function usePreparation(
  video: RefObject<HTMLVideoElement | null>,
  room: Room,
  playback: Playback,
  enabled: boolean,
  localCopy: boolean,
  loading: boolean,
  onBuffer: (status: BufferStatus | null) => void,
) {
  const [summary, setSummary] = useState<{ key: string; ready: boolean; label: string }>();
  const { playing, updatedAt, position, rate } = playback;
  const id = room.currentId;
  const online = room.participants
    .filter((p) => p.online)
    .map((p) => p.id)
    .sort();
  const members = JSON.stringify(online);
  // Keep the start request if the last guest leaves, but invalidate their reports.
  const startKey = enabled && !playing && position === 0
    ? JSON.stringify([room.code, id, updatedAt, socket.id]) : '';
  const key = startKey && online.length > 1 ? JSON.stringify([startKey, members]) : '';

  useEffect(() => {
    if (!key || !id) return;
    const people: string[] = JSON.parse(members);
    const reports = new Map<string, number>();
    const receive = (report: Report) => {
      if (report.id !== id || report.revision !== updatedAt || !people.includes(report.person))
        return;
      reports.set(report.person, report.percent);
      const values = people.map((person) => reports.get(person) ?? 0);
      const ready = values.filter((p) => p === 100).length;
      const percent = Math.min(...values);
      const label =
        ready === people.length
          ? 'Ready · ' + ready + '/' + people.length
          : 'Preparing ' + percent + '% · ' + ready + '/' + people.length + ' ready';
      setSummary({ key, ready: ready === people.length, label });
      onBuffer({ label, percent });
    };
    socket.on('media:buffer', receive);
    let last = -1,
      sent = 0,
      first = 0,
      initial = 0,
      previous = 0,
      progressed = 0,
      target = 10,
      measured = false;
    const sample = () => {
      const el = video.current;
      if (!el || !socket.connected) return;
      const now = performance.now();
      const ahead = reserve(el) / rate;
      // A paused player never fires the playing-state stall watchdog.
      // Only abandon a channel with outstanding reads and no incoming bytes.
      if (!localCopy && ahead < target && el.currentTime < 0.2) recoverSlowStream(id, 2200);
      if (!first && ahead > 0) {
        first = now;
        initial = ahead;
      }
      // Choose a bounded reserve once per start. Faster links need less headroom.
      if (!measured && first && now - first >= 1500 && ahead > initial && ahead < target) {
        const speed = ((ahead - initial) * 1000) / (now - first);
        target = speed >= 1.6 ? 10 : speed >= 1.1 ? 15 : 22;
        measured = true;
      }
      // Some browsers cap paused downloads. Once at least ten seconds are
      // playable, accept that reserve if the browser stops fetching.
      if (ahead > previous + 0.05) {
        previous = ahead;
        progressed = now;
      } else if (ahead >= 10 && now - progressed >= 3000) {
        target = Math.min(target, ahead);
      }
      const goal = Math.min(target, (el.duration - el.currentTime) / rate);
      const usable = !el.seeking && el.readyState >= 2 && el.currentTime < 0.2;
      const percent =
        !usable || !(goal > 0)
          ? 0
          : localCopy || ahead >= goal - 0.05
            ? 100
            : Math.min(99, Math.floor((100 * ahead) / goal));
      // Refresh on membership changes and occasionally for tabs returning from sleep.
      if (last === percent && now - sent < 8000) return;
      last = percent;
      sent = now;
      socket.emit('media:buffer', { id, revision: updatedAt, percent });
    };
    sample();
    const timer = window.setInterval(sample, 500);
    return () => {
      clearInterval(timer);
      socket.off('media:buffer', receive);
      setSummary(undefined);
      onBuffer(null);
    };
  }, [key, id, members, updatedAt, rate, localCopy, video, onBuffer]);

  useEffect(() => {
    if (!enabled || key || localCopy || (!loading && playing)) return;
    const sample = () => {
      if (!video.current) return;
      const seconds = Math.floor(reserve(video.current) / rate);
      onBuffer(
        seconds ? { label: seconds + 's buffered' } : loading ? { label: 'Buffering…' } : null,
      );
    };
    sample();
    const timer = window.setInterval(sample, 500);
    return () => {
      clearInterval(timer);
      onBuffer(null);
    };
  }, [enabled, key, localCopy, loading, playing, video, rate, onBuffer]);
  return {
    key: startKey,
    ready: !key || (summary?.key === key && summary.ready),
    label: summary?.key === key ? summary.label : 'Preparing playback…',
  };
}
