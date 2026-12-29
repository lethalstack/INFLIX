import './SiteHeader.css';

export function trackHeader(bar: HTMLElement) {
  const update = () => bar.classList.toggle('is-scrolled', window.scrollY > 36);
  const link = bar.querySelector<HTMLAnchorElement>('.site-account');
  let pending: AbortController | undefined;
  async function restore() {
    if (!link || document.hidden) return;
    pending?.abort();
    const controller = pending = new AbortController();
    try {
      const response = await fetch('/api/auth/me', { cache: 'no-store', signal: controller.signal });
      if (!response.ok) return;
      const { user, ok } = await response.json();
      if (controller.signal.aborted || !ok) return;
      link.classList.toggle('signed-in', !!user);
      link.href = user ? '/' : '/#signup';
      link.removeAttribute('aria-label');
      if (!user) {
        link.textContent = 'Sign up';
        return;
      }
      const name = user.displayName || user.email || 'Member';
      link.setAttribute('aria-label', 'Signed in as ' + name);
      const initial = Array.from(String(name).trim())[0]?.toUpperCase() || 'I';
      link.textContent = initial;
      if (user.avatarUrl?.startsWith('https://lh3.googleusercontent.com/')) {
        const photo = new Image(34, 34);
        photo.alt = '';
        photo.referrerPolicy = 'no-referrer';
        photo.onerror = () => { if (link.contains(photo)) link.textContent = initial };
        photo.src = user.avatarUrl;
        link.replaceChildren(photo);
      }
    } catch { /* Leave Home available when the session cannot be checked. */ }
  }
  update();
  void restore();
  const resume = (event: PageTransitionEvent) => { if (event.persisted) void restore() };
  window.addEventListener('pageshow', resume);
  window.addEventListener('inflix-session', restore);
  document.addEventListener('visibilitychange', restore);
  window.addEventListener('scroll', update, { passive: true });
  return () => {
    pending?.abort();
    window.removeEventListener('pageshow', resume);
    window.removeEventListener('inflix-session', restore);
    document.removeEventListener('visibilitychange', restore);
    window.removeEventListener('scroll', update);
  };
}
