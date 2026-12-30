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

export const UMAMI_DISABLED_KEY = 'umami.disabled';
export const UMAMI_DOMAINS = 'mybob.antoninhuaut.fr';
const ALLOWED_UTM = new Set(['utm_source', 'utm_medium', 'utm_campaign']);
const SHARE_FRAGMENT = /#p\d*:/i;

export function isStatsDisabled(
  storage: Pick<Storage, 'getItem'> | undefined = safeStorage(),
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(UMAMI_DISABLED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setStatsDisabled(
  disabled: boolean,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeStorage(),
): void {
  if (!storage) return;
  try {
    if (disabled) storage.setItem(UMAMI_DISABLED_KEY, '1');
    else storage.removeItem(UMAMI_DISABLED_KEY);
  } catch {
    /* optional persistence */
  }
}

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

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
 * Last line of defence registered via `data-before-send`: aborts if opted out or if a share
 * fragment (`#p4:`, `#p1:`…) ever leaks into the URL, and reduces the URL to its clean path.
 */
export function beforeSend(
  _type: string,
  payload: UmamiPayload,
  storage: Pick<Storage, 'getItem'> | undefined = safeStorage(),
): UmamiPayload | false {
  if (isStatsDisabled(storage)) return false;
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
  storage?: Pick<Storage, 'getItem'>;
  onLoad?: () => void;
}

const pendingEvents: StatsEvent[] = [];

/** Appends the Umami tracker script after page display when configured and not opted out. */
export function initStats(config: StatsConfig = {}): HTMLScriptElement | undefined {
  const env = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
  const scriptUrl = (config.scriptUrl ?? env?.VITE_UMAMI_URL ?? '').trim();
  const websiteId = (config.websiteId ?? env?.VITE_UMAMI_SITE_ID ?? '').trim();
  const doc = config.doc ?? globalThis.document;
  const win = config.win ?? globalThis.window;
  const storage = config.storage ?? safeStorage();

  if (!doc || !win || !scriptUrl || !websiteId || isStatsDisabled(storage)) return undefined;
  if (doc.querySelector('script[data-mybob-stats]')) return undefined;

  win.mybobBeforeSend = (type, payload) => beforeSend(type, payload, storage);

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
  if (isStatsDisabled()) return;
  try {
    globalThis.window?.umami?.track((props) => ({ ...props, url: sanitizeUrl(pathname) }));
  } catch {
    /* blocked or unavailable tracker must never disrupt the app */
  }
}

export function trackEvent(name: StatsEvent): void {
  if (isStatsDisabled()) return;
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
