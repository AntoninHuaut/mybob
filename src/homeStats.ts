import { initStats, trackEvent, trackPageView } from './stats';

initStats({ onLoad: () => trackPageView('/') });

document.addEventListener('click', (event) => {
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
  if (!link) return;
  const href = link.getAttribute('href') ?? '';
  if (href === '/app') trackEvent('demo-open');
  else if (href === '/app?nouveau') trackEvent('draw-start');
  else if (href.startsWith('mailto:')) trackEvent('pro-contact');
});
