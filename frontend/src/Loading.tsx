import { memo, useEffect, useState, type CSSProperties } from 'react';
import { Minimize2, Sparkles, ScanSearch, Clapperboard, BrainCircuit, Orbit, AudioLines, Telescope, MessagesSquare } from 'lucide-react';
import { sequences } from './loadingIcons';

const izoIcons = [Sparkles, ScanSearch, Clapperboard, BrainCircuit, Orbit, AudioLines, Telescope, MessagesSquare];

const Reel = memo(function Reel({ icons }: { icons?: typeof izoIcons }) {
  const [first] = useState(() => Math.floor(Math.random() * sequences.length));
  const frames = icons ?? sequences.flatMap((_, i) => sequences[(first + i) % sequences.length]);
  return (
    <span className="load-window" aria-hidden="true">
      <span className="load-strip" style={{ '--frame-count': frames.length } as CSSProperties}>
        {frames.map(Icon => <Icon key={Icon.displayName} />)}
      </span>
    </span>
  );
});

export function IzoThinking() {
  return (
    <span className="inflix-load load-izo" role="status" aria-label="IZO is thinking">
      <Reel icons={izoIcons} />
    </span>
  );
}

export function ButtonLoading({ message }: { message: string }) {
  return (
    <span className="inflix-load load-button" role="status" aria-label={message}>
      <Reel />
    </span>
  );
}

export function Loading({
  message,
  mode = 'screen',
  network = false,
}: {
  message: string;
  mode?: 'screen' | 'compact';
  network?: boolean;
}) {
  const [slow, setSlow] = useState(false);
  const [weak, setWeak] = useState(false);
  useEffect(() => {
    if (!network) return;
    // Network Information is optional. A long request alone doesn't prove a weak connection.
    const link = (
      navigator as Navigator & {
        connection?: EventTarget & { effectiveType?: string; rtt?: number };
      }
    ).connection;
    const check = () =>
      setWeak(
        !!link &&
          (link.effectiveType === 'slow-2g' ||
            link.effectiveType === '2g' ||
            (link.rtt ?? 0) >= 1000),
      );
    check();
    link?.addEventListener('change', check);
    const timeout = window.setTimeout(() => setSlow(true), 4000);
    return () => {
      link?.removeEventListener('change', check);
      clearTimeout(timeout);
    };
  }, [network]);
  return (
    <span role="status" className={'inflix-load load-' + mode}
      aria-label={network && weak ? 'Connection is slow…' : network && slow ? 'Taking longer than usual…' : message}>
      <Reel />
    </span>
  );
}

// The room remains mounted and keeps its existing recovery listeners.
export function ConnectionScreen({ message }: { message: string }) {
  const [compact, minimize] = useState(false);
  if (compact)
    return (
      <button className="inflix-load load-compact" onClick={() => minimize(false)}>
        <Reel /> Reconnecting…
      </button>
    );
  return (
    <dialog
      className="load-dialog"
      aria-label={message}
      ref={(node) => {
        if (node && !node.open) node.showModal();
      }}
      onCancel={() => minimize(true)}
    >
      <Loading mode="screen" message={message} />
      <button aria-label="Minimize" onClick={() => minimize(true)}>
        <Minimize2 size={17} strokeWidth={1.6} aria-hidden="true" />
      </button>
    </dialog>
  );
}

export function MediaLoading({ message }: { message: string }) {
  return (
    <span className="inflix-load load-button load-media" role="status" aria-label={message}>
      <Reel />
    </span>
  );
}
