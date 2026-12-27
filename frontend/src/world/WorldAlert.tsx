import { useRef, useState, type ComponentProps } from 'react';
import WorldEntry from './WorldEntry';
import { WorldCache } from './WorldCache';
import '../WatchRoom.css';

type Props = Pick<
  ComponentProps<typeof WorldEntry>,
  'accountId' | 'unread' | 'alertTarget' | 'authOpen' | 'signIn' | 'close'
>;

// A push can launch World without creating or joining a watch room.
export default function WorldAlert(props: Props) {
  const [cache] = useState(() => new WorldCache());
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className="watch-app world-alert">
      <button ref={trigger} type="button" onClick={props.close}>
        ← Back to INFLIX
      </button>
      <WorldEntry
        {...props}
        roomCode=""
        open
        trigger={trigger}
        cache={cache}
        onExited={props.close}
      />
    </div>
  );
}
