import './Skeleton.css';

type Shape =
  | 'post'
  | 'mine'
  | 'request'
  | 'connection'
  | 'profile'
  | 'chat'
  | 'reply'
  | 'action'
  | 'media'
  | 'poster';

export function Skeleton({ shape = 'action', message }: { shape?: Shape; message: string }) {
  const post = shape === 'post' || shape === 'mine';
  const count = shape === 'connection' ? 5 : shape === 'request' ? 4 : post ? 3 : 1;
  return (
    <span role="status" aria-label={message} className={'placeholder-set ph-' + shape}>
      {shape === 'chat' ? (
        <>
          <i />
          <i />
          <i />
          <i />
        </>
      ) : shape === 'action' || shape === 'reply' || shape === 'media' || shape === 'poster' ? (
        <i />
      ) : (
        Array.from({ length: count }, (_, row) => (
          <span className="ph-row" key={row} aria-hidden="true">
            <i className="ph-art" />
            <span className="ph-copy">
              <i />
              <i />
              {(post || shape === 'profile') && (
                <>
                  <i />
                  <i />
                </>
              )}
            </span>
            {shape !== 'connection' && <i className="ph-button" />}
          </span>
        ))
      )}
    </span>
  );
}
