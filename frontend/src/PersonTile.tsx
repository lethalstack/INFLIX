import { useEffect, useRef, useState } from 'react';
import { Crown, Mic, MicOff } from 'lucide-react';
import { colorFor, initials } from './lib';
import type { Person } from './types';
export function ProfilePhoto({ name, url }: { name: string; url?: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  if (!url || url === failedUrl) return <>{initials(name)}</>;
  return <img className="room-profile-photo" src={url} alt="" referrerPolicy="no-referrer"
    onError={() => setFailedUrl(url)} />;
}

export default function PersonTile({
  person,
  stream,
  me,
  host,
  speakers,
  failed,
  silent = false,
  focused,
  onFocusTile,
  onAudioBlocked,
}: {
  person: Person;
  stream?: MediaStream | null;
  me: boolean;
  host: boolean;
  speakers: boolean;
  failed?: boolean;
  // A second view of someone (e.g. the Video tab) plays no sound, so nobody is heard twice.
  silent?: boolean;
  focused?: boolean;
  onFocusTile?: () => void;
  onAudioBlocked?: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [speaking, setSpeaking] = useState(false);
  // Keep audio attached when only the camera changes. Retrying on a gesture
  // matters for the hidden audio anchors, which cannot be tapped directly.
  const audioTrack = !me && !silent ? stream?.getAudioTracks()[0] : undefined;
  const videoTrack = stream?.getVideoTracks()[0];
  const needsAudio = useTilePlayback(audio, audioTrack, speakers);
  useTilePlayback(video, videoTrack, true);
  useEffect(() => {
    if (!needsAudio || !speakers || !audioTrack || !onAudioBlocked) return;
    const timer = window.setTimeout(onAudioBlocked, 800);
    return () => window.clearTimeout(timer);
  }, [needsAudio, speakers, audioTrack, onAudioBlocked]);
  useEffect(() => {
    if (!stream?.getAudioTracks().length || !person.mic) {
      setSpeaking(false);
      return;
    }
    // A speaking indicator must never take down the call on devices with
    // limited Web Audio contexts.
    let context: AudioContext;
    try { context = new AudioContext(); } catch { return; }
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);
    const interval = setInterval(() => {
      analyser.getByteFrequencyData(data);
      setSpeaking(data.reduce((a, b) => a + b, 0) / data.length > 12);
    }, 180);
    return () => {
      clearInterval(interval);
      source.disconnect();
      void context.close();
    };
  }, [stream, person.mic]);
  return (
    <div
      className={`person-tile ${focused ? 'focused' : ''} ${colorFor(person.name)} ${speaking ? 'speaking' : ''} ${!person.online ? 'offline' : ''}`}
    >
      <video
        ref={video}
        autoPlay
        playsInline
        muted
        className={`${person.camera && stream ? 'has-camera' : ''} ${me ? 'mirrored' : ''}`}
      />
      {!silent && <audio ref={audio} autoPlay muted={!speakers} />}
      {silent && (!person.camera || !stream) && (
        <span className="tile-avatar"><ProfilePhoto name={person.name} url={person.avatarUrl} /></span>
      )}
      {onFocusTile && (
        <button
          type="button"
          className="tile-focus"
          aria-label={focused ? 'Show all videos' : `Enlarge ${person.name}`}
          aria-pressed={focused}
          onClick={onFocusTile}
        />
      )}
      <span className="tile-top">
        {host && <Crown size={13} />}
        {!person.online
          ? 'Reconnecting…'
          : failed
            ? 'Call unavailable'
            : person.inCall
              ? silent && person.camera
                ? <><span className="tile-live-dot" aria-hidden="true" />Live</>
                : 'In the call'
              : 'Watching'}
      </span>
      <div className="tile-bottom">
        <span>
          {person.name}
          {me && <small> (you)</small>}
          {speaking && <span className="equalizer" aria-label="Speaking"><i /><i /><i /></span>}
        </span>
        {person.mic ? <Mic size={13} /> : <MicOff size={13} />}
      </div>
      {needsAudio && !me && stream && (
        <button
          className="enable-audio"
          onClick={() => audio.current?.dispatchEvent(new Event('retryplay'))}
        >
          Tap to hear
        </button>
      )}
    </div>
  );
}


function useTilePlayback(
  ref: React.RefObject<HTMLMediaElement | null>,
  track: MediaStreamTrack | undefined,
  enabled: boolean,
) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const el = ref.current;
    setBlocked(false);
    if (!el || !track) return;
    let disposed = false;
    let attempt = 0;
    const retry = () => {
      if (disposed || !el.paused || track.readyState !== 'live') return;
      const token = ++attempt;
      void el.play().catch((error) => {
        if (disposed || token !== attempt || !el.paused) return;
        el.dataset.callPlayback = error.name === 'NotAllowedError' ? 'blocked' : 'interrupted';
        setBlocked(true);
      });
    };
    const playing = () => {
      el.dataset.callPlayback = 'playing';
      setBlocked(false);
    };
    const resume = () => { if (!document.hidden) retry(); };
    el.addEventListener('playing', playing);
    el.addEventListener('retryplay', retry);
    track.addEventListener('unmute', retry);
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('click', retry);
    document.addEventListener('keydown', retry);
    document.addEventListener('pointerdown', retry);
    el.srcObject = new MediaStream([track]);
    retry();
    return () => {
      disposed = true;
      el.removeEventListener('playing', playing);
      el.removeEventListener('retryplay', retry);
      track.removeEventListener('unmute', retry);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('click', retry);
      document.removeEventListener('keydown', retry);
      document.removeEventListener('pointerdown', retry);
      el.srcObject = null;
      delete el.dataset.callPlayback;
    };
  }, [ref, track]);
  useEffect(() => {
    if (enabled) ref.current?.dispatchEvent(new Event('retryplay'));
  }, [ref, enabled]);
  return blocked;
}
