/**
 * Privacy-first Umami audience measurement (v2.18+ required).
 *
 * House share links live in `#p4:` and are rewritten via `history.replaceState` on every edit,
 * so auto-tracking is disabled and `beforeSend` strips query/hash and aborts if `#p` ever appears.
 */

export type StatsEvent =
  | 'demo-open'
  | 'draw-start'
  | 'app-ready'
  | 'app-failed'
  | 'shared-open'
  | 'link-copied'
  | 'walk-start'
  | 'pro-contact';

export interface UmamiPayload {
  url?: string;
  referrer?: string;
  [key: string]: unknown;
}

interface UmamiApi {
  track: {
    (): void;
    (eventName: string): void;
    (mapper: (props: Record<string, unknown>) => Record<string, unknown>): void;
  };
}

declare global {
  interface Window {
    umami?: UmamiApi;
    mybobBeforeSend?: typeof beforeSend;
  }
}

export const UMAMI_DOMAINS = 'mybob.antoninhuaut.fr';
const ALLOWED_UTM = new Set(['utm_source', 'utm_medium', 'utm_campaign']);
const SHARE_FRAGMENT = /#p\d*:/i;

/** Keeps only the pathname and allowlisted `utm_*` query parameters; drops hash and all else. */
export function sanitizeUrl(raw: string): string {
  const parsed = new URL(raw, 'https://mybob.antoninhuaut.fr');
  const kept = new URLSearchParams();
  for (const [key, value] of parsed.searchParams) {
    if (ALLOWED_UTM.has(key)) kept.set(key, value);
  }
  const search = kept.toString();
  return search ? `${parsed.pathname}?${search}` : parsed.pathname;
}

/**
 * Last line of defence registered via `data-before-send`: aborts if a share fragment
 * (`#p4:`, `#p1:`…) ever leaks into the URL, and reduces the URL to its clean path.
 */
export function beforeSend(_type: string, payload: UmamiPayload): UmamiPayload | false {
  if (typeof payload.url === 'string') {
    if (SHARE_FRAGMENT.test(payload.url)) return false;
    payload.url = sanitizeUrl(payload.url);
  }
  if (typeof payload.referrer === 'string' && SHARE_FRAGMENT.test(payload.referrer)) {
    payload.referrer = '';
  }
  return payload;
}

export interface StatsConfig {
  scriptUrl?: string;
  websiteId?: string;
  doc?: Pick<Document, 'querySelector' | 'createElement' | 'head'>;
  win?: Pick<Window, 'mybobBeforeSend' | 'umami'>;
  onLoad?: () => void;
}

const pendingEvents: StatsEvent[] = [];

/** Appends the Umami tracker script after page display when configured. */
export function initStats(config: StatsConfig = {}): HTMLScriptElement | undefined {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const scriptUrl = (config.scriptUrl ?? env?.VITE_UMAMI_URL ?? '').trim();
  const websiteId = (config.websiteId ?? env?.VITE_UMAMI_SITE_ID ?? '').trim();
  const doc = config.doc ?? globalThis.document;
  const win = config.win ?? globalThis.window;

  if (!doc || !win || !scriptUrl || !websiteId) return undefined;
  if (doc.querySelector('script[data-mybob-stats]')) return undefined;

  win.mybobBeforeSend = (type, payload) => beforeSend(type, payload);

  const script = doc.createElement('script');
  script.defer = true;
  script.src = scriptUrl;
  script.dataset.mybobStats = 'true';
  script.setAttribute('data-website-id', websiteId);
  script.setAttribute('data-auto-track', 'false');
  script.setAttribute('data-exclude-hash', 'true');
  script.setAttribute('data-domains', UMAMI_DOMAINS);
  script.setAttribute('data-before-send', 'mybobBeforeSend');
  script.addEventListener(
    'load',
    () => {
      config.onLoad?.();
      while (pendingEvents.length > 0) {
        const next = pendingEvents.shift()!;
        trackEvent(next);
      }
    },
    { once: true },
  );
  doc.head.append(script);
  return script;
}

export function trackPageView(pathname = globalThis.location?.pathname ?? '/'): void {
  try {
    globalThis.window?.umami?.track((props) => ({ ...props, url: sanitizeUrl(pathname) }));
  } catch {
    /* blocked or unavailable tracker must never disrupt the app */
  }
}

export function trackEvent(name: StatsEvent): void {
  const umami = globalThis.window?.umami;
  if (!umami) {
    if (pendingEvents.length < 20) pendingEvents.push(name);
    return;
  }
  try {
    umami.track(name);
  } catch {
    /* blocked or unavailable tracker must never disrupt the app */
  }
}
