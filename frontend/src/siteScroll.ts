import './SiteHeader.css';

export function trackHeader(bar: HTMLElement) {
  const update = () => bar.classList.toggle('is-scrolled', window.scrollY > 36);
  update();
  window.addEventListener('scroll', update, { passive: true });
  return () => window.removeEventListener('scroll', update);
}
