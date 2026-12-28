
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './components';
import { Download, X } from 'lucide-react';
import {
  getInstallSnapshot,
  installApp,
  subscribeInstall,
} from './install';

type Props = {
  placement: 'floating' | 'navbar' | 'menu';
  dismissible?: boolean;
  animated?: boolean;
};

export default function InstallPill({
  placement,
  dismissible = false,
  animated = false,
}: Props) {
  const snapshot = useSyncExternalStore(
    subscribeInstall,
    getInstallSnapshot,
    getInstallSnapshot,
  );

  const [guide, setGuide] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!guide) return;
    if (snapshot.available) setGuide(false);
    if (snapshot.manual !== 'android') return;
    const timer = window.setTimeout(() => setGuide(false), 4500);
    return () => clearTimeout(timer);
  }, [guide, snapshot.available, snapshot.manual]);

  if (snapshot.installed || dismissed) return null;
  if (!snapshot.available && !snapshot.manual) return null;

  if (guide && snapshot.manual === 'android') return createPortal(
    <div className="toast direct-notice" role="status">
      <Download size={15} /> Chrome ⋮ → Add to Home screen, if available
    </div>, document.body,
  );
  if (guide) return createPortal(
    <Modal title="Install INFLIX" onClose={() => setGuide(false)} className="install-guide" showSymbol={false}>
      {snapshot.manual === 'ios' ? (
        <ol>
          <li>Open this page in Safari and tap <strong>Share</strong> in the toolbar or page menu.</li>
          <li>Choose <strong>Add to Home Screen</strong>. If missing, check Edit Actions.</li>
          <li>Enable <strong>Open as Web App</strong> if shown, then tap <strong>Add</strong>.</li>
        </ol>
      ) : snapshot.manual === 'mac-safari' ? (
        <p>In Safari, choose File → Add to Dock, then click Add.</p>
      ) : (
        <p>Open your browser menu and choose Install app or Add to Home screen if available.</p>
      )}
    </Modal>, document.body,
  );

  const handleInstall = async () => {
    if (!snapshot.available) return setGuide(true);
    if (snapshot.available) {
      try {
        await installApp();
      } catch (error) {
        console.error('INFLIX installation failed:', error);
      }
      return;
    }
  };

  if (placement === 'menu') {
    return (
      <>
        <button type="button" className="room-install" role="menuitem" onClick={handleInstall}>
          <Download size={16} />
          Install INFLIX
        </button>
      </>
    );
  }

  if (placement === 'navbar') {
    return (
      <div className="inflix-install-wrap inflix-install-navbar">
        <div className="inflix-install-content">
          <button
            className="inflix-install-icon-button"
            type="button"
            onClick={handleInstall}
            aria-label="Install INFLIX"
            title="Install INFLIX"
          >
            <img src="/inflix-mark.svg" alt="" />
          </button>
          <button
            className="inflix-install-label-button"
            type="button"
            onClick={handleInstall}
          >
            Install INFLIX
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={[
        'inflix-install-wrap',
        'inflix-install-floating',
        animated ? 'inflix-install-animated' : '',
      ].filter(Boolean).join(' ')}
    >
      <div className="inflix-install-content">
        <div className="inflix-install-banner-logo">
          <img src="/inflix-mark.svg" alt="" />
        </div>

        <div className="inflix-install-banner-copy">
          <h3>Bring movie night closer.</h3>
          <p>
            <span className="install-summary">Feel every moment together.</span> <span className="install-detail">Install INFLIX for a more immersive experience.</span>
          </p>
        </div>

        <button
          className="inflix-install-banner-action"
          type="button"
          onClick={handleInstall}
          aria-label="Install INFLIX"
        >
          <Download size={21} strokeWidth={2} />
          <span>Install INFLIX</span>
        </button>

        {dismissible && (
          <button
            className="inflix-install-dismiss"
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss install prompt"
            title="Dismiss"
          >
            <X size={15} />
          </button>
        )}
      </div>

    </div>
  );
}
