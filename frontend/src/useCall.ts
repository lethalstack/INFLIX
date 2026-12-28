import { useCallback, useEffect, useRef, useState } from 'react';
import { callState, request, socket } from './lib';
import type { Person } from './types';

import { callPeer, type CallSignal } from './callPeer';
import { mediaConfiguration } from './rtcConfig';

// Silence and a black picture, sent while the microphone or camera is off. Every connection then
// always carries sound and picture, exactly as when both are on: phones are unreliable at
// starting a track that joins a connection later, and at playing one that has never carried
// anything.
type StandIns = { audio?: MediaStreamTrack; video?: MediaStreamTrack; stop(): void };
function createStandIns(): StandIns {
  let audio: MediaStreamTrack | undefined,
    video: MediaStreamTrack | undefined,
    context: AudioContext | undefined,
    timer: ReturnType<typeof setInterval> | undefined;
  try {
    context = new AudioContext();
    const output = context.createMediaStreamDestination(),
      source = context.createOscillator(),
      gain = context.createGain();
    gain.gain.value = 0;
    source.connect(gain).connect(output);
    source.start();
    [audio] = output.stream.getAudioTracks();
  } catch {
    /* nothing is sent while the microphone is off */
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const paint = () => canvas.getContext('2d')?.fillRect(0, 0, canvas.width, canvas.height);
    paint();
    [video] = canvas.captureStream(2).getVideoTracks();
    // A canvas only gives out a frame when it's drawn on.
    timer = setInterval(paint, 1000);
  } catch {
    /* nothing is sent while the camera is off */
  }
  return {
    audio,
    video,
    stop() {
      clearInterval(timer);
      audio?.stop();
      video?.stop();
      void context?.close().catch(() => {});
    },
  };
}
export function useCall(
  myId: string,
  people: Person[],
  notify: (message: string) => void,
  connected: boolean,
) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [inCall, setInCall] = useState(false);
  const [confirmation, setConfirmation] = useState(0);
  const [mic, setMic] = useState(false);
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const toggling = useRef(false);
  const [failedPeers, setFailedPeers] = useState<string[]>([]);
  const active = useRef(false);
  const stream = useRef(new MediaStream());
  const peers = useRef(new Map<string, ReturnType<typeof callPeer>>());
  const generation = useRef(0);
  const standIns = useRef<StandIns | null>(null);
  // What we send for sound or picture: our microphone or camera, else its stand-in.
  const outgoing = useCallback(
    (kind: string) =>
      stream.current.getTracks().find((t) => t.kind === kind && t.readyState === 'live') ||
      standIns.current?.[kind as 'audio' | 'video'] ||
      null,
    [],
  );
  const send = useCallback(() => {
    for (const peer of peers.current.values()) void peer.replace();
  }, []);
  const closePeers = useCallback(() => {
    for (const peer of peers.current.values()) peer.close();
    peers.current.clear();
    setStreams({});
    setFailedPeers([]);
  }, []);
  const registered = useRef(false);
  const ready = useRef(connected);
  const statusVersion = useRef(0);
  const statusErrors = useRef(0);
  const waiting = useRef(new Map<string, CallSignal[]>());
  // A newer toggle, leave, unmount or socket supersedes outstanding acknowledgments.
  const register = useCallback(async (snapshot: typeof callState) => {
    const version = ++statusVersion.current;
    const connection = socket.id;
    const current = () =>
      version === statusVersion.current && socket.connected && socket.id === connection;
    for (const delay of [0, 400, 1000]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (!current()) return;
      try {
        await request('call:status', snapshot, 2500);
        if (current()) return true;
        return;
      } catch {
        statusErrors.current++;
      }
    }
    if (current()) return false;
  }, []);
  const leave = useCallback(() => {
    generation.current++;
    registered.current = false;
    waiting.current.clear();
    statusVersion.current++;
    active.current = false;
    stream.current.getTracks().forEach((t) => t.stop());
    stream.current = new MediaStream();
    standIns.current?.stop();
    standIns.current = null;
    setLocalStream(null);
    setInCall(false);
    setMic(false);
    setCamera(false);
    closePeers();
    Object.assign(callState, { inCall: false, mic: false, camera: false });
    void register({ ...callState }).then((ok) => {
      if (ok === false)
        notify('Your devices are off, but the room could not confirm you left the call.');
    });
  }, [closePeers, register, notify]);
  const dropPeer = useCallback((id: string) => {
    peers.current.get(id)?.close();
    peers.current.delete(id);
    setStreams((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    setFailedPeers((previous) => previous.filter((p) => p !== id));
  }, []);
  const status = useCallback(async () => {
    const snapshot = {
      inCall: active.current,
      mic:
        active.current &&
        stream.current.getAudioTracks().some((t) => t.enabled && t.readyState === 'live'),
      camera:
        active.current &&
        stream.current.getVideoTracks().some((t) => t.enabled && t.readyState === 'live'),
    };
    setMic(snapshot.mic);
    setCamera(snapshot.camera);
    Object.assign(callState, snapshot);
    if (!ready.current) return;
    const ok = await register(snapshot);
    if (ok === undefined) return;
    if (ok) {
      registered.current = snapshot.inCall;
      setInCall(snapshot.inCall);
      setConfirmation((v) => v + 1);
      return;
    }
    if (active.current && !registered.current) {
      leave();
      notify('Could not join the call. Please try again.');
    } else notify('Could not update your call status. Please check your connection.');
  }, [notify, leave, register]);
  useEffect(() => {
    void mediaConfiguration();
    const signal = (data: CallSignal) => {
      if (!active.current || data.from === myId) return;
      const link = peers.current.get(data.from);
      if (link && registered.current && ready.current) return link.receive(data);
      // Membership can arrive after the relay or before our own status ack.
      const backlog = waiting.current.get(data.from) || [];
      if (backlog.length < 128 && (waiting.current.has(data.from) || waiting.current.size < 10)) {
        backlog.push(data);
        waiting.current.set(data.from, backlog);
      }
    };
    const disconnect = () => {
      ready.current = false;
      registered.current = false;
      statusVersion.current++;
      peers.current.forEach((link) => link.setOnline(false));
    };
    const resume = () => {
      if (!document.hidden) peers.current.forEach((link) => link.resume());
    };
    socket.on('call:signal', signal);
    socket.on('disconnect', disconnect);
    const network = (navigator as Navigator & { connection?: EventTarget }).connection;
    const networkChange = () => {
      if (navigator.onLine && !document.hidden)
        peers.current.forEach((link) => link.networkChanged());
    };
    network?.addEventListener('change', networkChange);
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    const diagnostics = async () => ({
      active: active.current,
      registered: registered.current,
      statusErrors: statusErrors.current,
      playback: Array.from(
        document.querySelectorAll<HTMLMediaElement>('.call-audio-anchors :is(audio,video)'),
      )
        .filter((el) => el.srcObject)
        .map((el) => ({
          kind: el.localName,
          state: el.dataset.callPlayback,
          paused: el.paused,
          muted: el.muted,
          ready: el.readyState,
        })),
      peers: await Promise.all([...peers.current.values()].map((link) => link.stats())),
    });
    Object.assign(window, { inflixCallStats: diagnostics });
    return () => {
      Reflect.deleteProperty(window, 'inflixCallStats');
      socket.off('call:signal', signal);
      socket.off('disconnect', disconnect);
      network?.removeEventListener('change', networkChange);
      window.removeEventListener('online', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [myId]);
  useEffect(() => {
    // Only trust the participant state in the acknowledged rejoin. A device
    // may have ended or been granted while room:join was in flight.
    if (!connected) {
      ready.current = false;
      return;
    }
    if (ready.current) return;
    ready.current = true;
    const me = people.find((person) => person.id === myId);
    registered.current = !!me?.inCall && active.current;
    if (registered.current) setInCall(true);
    if (
      me &&
      (me.inCall !== active.current || me.mic !== callState.mic || me.camera !== callState.camera)
    )
      void status();
  }, [connected, status, people, myId]);
  useEffect(() => {
    if (!connected || !inCall || !registered.current) return;
    const present = new Set<string>();
    for (const person of people) {
      const id = person.id;
      if (id === myId || !person.inCall) continue;
      present.add(id);
      let link = peers.current.get(id);
      if (!link && person.online) {
        link = callPeer({
          to: id,
          offerer: myId < id,
          outgoing,
          show: (value) => setStreams((previous) => ({ ...previous, [id]: value })),
          failed: (value) => {
            setFailedPeers((previous) =>
              value
                ? [...new Set([...previous, id])]
                : previous.includes(id)
                  ? previous.filter((p) => p !== id)
                  : previous,
            );
            if (value) {
              setStreams((previous) => {
                const next = { ...previous };
                delete next[id];
                return next;
              });
              notify('A call connection failed. Try another network or rejoin the call.');
            }
          },
        });
        peers.current.set(id, link);
      }
      link?.setOnline(person.online);
      link?.expectMedia(person.mic, person.camera);
      if (link && person.online) {
        waiting.current.get(id)?.forEach(link.receive);
        waiting.current.delete(id);
      }
    }
    for (const id of peers.current.keys())
      if (!present.has(id)) {
        waiting.current.delete(id);
        dropPeer(id);
      }
  }, [connected, confirmation, inCall, people, myId, outgoing, dropPeer, notify]);
  useEffect(() => {
    // Calls are peer-to-peer, so they keep going; App re-sends our call status when it rejoins.
    const hide = (event: PageTransitionEvent) => {
      if (!event.persisted && active.current && socket.connected)
        socket.emit('call:status', { inCall: false, mic: false, camera: false });
    };
    window.addEventListener('pagehide', hide);
    return () => window.removeEventListener('pagehide', hide);
  }, []);
  useEffect(
    () => () => {
      generation.current++;
      registered.current = false;
      waiting.current.clear();
      statusVersion.current++;
      active.current = false;
      Object.assign(callState, { inCall: false, mic: false, camera: false });
      stream.current.getTracks().forEach((t) => t.stop());
      standIns.current?.stop();
      for (const peer of peers.current.values()) peer.close();
      peers.current.clear();
    },
    [],
  );
  async function addTrack(kind: 'audio' | 'video') {
    if (!navigator.mediaDevices?.getUserMedia)
      throw new Error(
        'Voice and video need HTTPS or localhost. Open a secure link to use your devices.',
      );
    const currentGeneration = generation.current;
    const granted = await navigator.mediaDevices.getUserMedia(
      kind === 'audio'
        ? { audio: { echoCancellation: true, noiseSuppression: true }, video: false }
        : {
            video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
            audio: false,
          },
    );
    if (currentGeneration !== generation.current) {
      granted.getTracks().forEach((t) => t.stop());
      return;
    }
    for (const track of granted.getTracks()) {
      stream.current.addTrack(track);
      track.onended = () => {
        if (generation.current !== currentGeneration) return;
        stream.current.removeTrack(track);
        send();
        void status();
        setLocalStream(new MediaStream(stream.current.getTracks()));
      };
    }
    send();
    setLocalStream(new MediaStream(stream.current.getTracks()));
  }
  async function toggle(kind: 'audio' | 'video') {
    if (toggling.current) return;
    toggling.current = true;
    const epoch = generation.current;
    setBusy(true);
    try {
      // Made here, in the tap itself: phones only let sound start from one.
      standIns.current ??= createStandIns();
      const track = stream.current
        .getTracks()
        .find((t) => t.kind === kind && t.readyState === 'live');
      if (track && kind === 'video') {
        track.stop();
        stream.current.removeTrack(track);
        send();
        setLocalStream(new MediaStream(stream.current.getTracks()));
      } else if (track) track.enabled = !track.enabled;
      else await addTrack(kind);
      if (epoch !== generation.current) return;
      if (!stream.current.getTracks().some((t) => t.readyState === 'live')) {
        await status();
        return;
      }
      active.current = true;
      await status();
    } catch (e) {
      const err = e as Error;
      notify(
        err.name === 'NotAllowedError'
          ? 'Device access was declined. Allow your microphone or camera in browser settings, then try again.'
          : err.name === 'NotFoundError'
            ? 'No microphone or camera was found. Connect a device and try again.'
            : err.message || 'Couldn’t connect your device. Please try again.',
      );
    } finally {
      if (!active.current) {
        standIns.current?.stop();
        standIns.current = null;
      }
      toggling.current = false;
      setBusy(false);
    }
  }
  return {
    localStream,
    streams,
    inCall,
    mic,
    camera,
    busy,
    failedPeers,
    toggleMic: () => toggle('audio'),
    toggleCamera: () => toggle('video'),
    leave,
  };
}
