import * as React from 'react';

export function SiteFooter({
  mobile,
  home = false,
}: {
  mobile?: boolean;
  home?: boolean;
}): React.ReactElement {
  React.useEffect(() => {
    if (!home || !location.hash) return;
    const id = location.hash.slice(1);
    const target =
      mobile && id === 'features' ? 'made-for-you' : mobile && id === 'about' ? 'community' : id;
    const frame = requestAnimationFrame(() => document.getElementById(target)?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [home, mobile]);

  const sources = home ? (mobile ? '#how-it-works' : '#supported-sites') : '/about.html#sources';
  return (
    <footer className="l-finale-footer">
      <div className="l-finale-footer-inner">
        <div className="l-finale-footer-main">
          <div className="l-footer-brand">
            <a className="footer-home" href="/">
              <img width="27" height="27" src="/favicon.svg" alt="" />
              INFLIX
            </a>

            <p className="l-footer-tagline">
              Good times. Great company. <span>Still Evolving.</span>
            </p>

            <div className="l-finale-stores">
              <a className="l-store-badge" id="app-store" href="/#app-store">
                <img src="https://cdn.simpleicons.org/apple/FFFFFF" alt="" aria-hidden="true" />
                <span className="l-store-copy">
                  <small>Coming soon to the</small>
                  <strong>App Store</strong>
                </span>
              </a>

              <a className="l-store-badge" id="google-play" href="/#google-play">
                <img
                  src="https://cdn.simpleicons.org/googleplay/FFFFFF"
                  alt=""
                  aria-hidden="true"
                />
                <span className="l-store-copy">
                  <small>Coming soon to</small>
                  <strong>Google Play</strong>
                </span>
              </a>
            </div>
          </div>

          <div className="l-finale-links">
            <div className="l-footer-column">
              <h3>Product</h3>
              <a href="/about.html">About INFLIX</a>
              <a href="/blog.html">Blog</a>
              <a href="/alternatives.html">Alternatives</a>
              <a href="/faq.html">FAQ</a>
            </div>

            <div className="l-footer-column">
              <h3>Watch together</h3>
              <a href={sources}>YouTube</a>
              <a href={sources}>Twitch</a>
              <a href={sources}>Facebook</a>
              <a href={sources}>Your own files</a>
              <a href={sources}>All platforms</a>
            </div>

            <div className="l-footer-column">
              <h3>Community</h3>
              <a href="/#inflix-world">INFLIX World</a>
              <a href="/contact.html">Contact</a>
              <a href={mobile ? '/#community' : '/#about'}>Join the community</a>
              <a
                href="https://www.instagram.com/inflixclub/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Instagram
              </a>
            </div>

            <div className="l-footer-column">
              <h3>Legal</h3>
              <a href="/terms">Terms of Service</a>
              <a href="/privacy">Privacy Policy</a>
              <a href="/cookies">Cookie Policy</a>
              <a href="/child-safety.html">Child Safety</a>
              <a href="/copyright">Report copyright</a>
              <a href="/licenses">Open-source licenses</a>
            </div>
          </div>
        </div>

        <div className="l-finale-footer-bottom">
          <span>© 2026 INFLIX. All rights reserved.</span>
        </div>
      </div>
    </footer>
  );
}
