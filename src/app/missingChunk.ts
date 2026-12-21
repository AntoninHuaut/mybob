/** Waits between reloads, in milliseconds: a deployment takes up to a minute to reach every server. */
const RETRY_DELAYS = [2_000, 8_000, 20_000];
const ATTEMPTS = 'maison-atelier:chunk-reloads';

/**
 * A page opened during a deployment may ask for a script its server does not have yet, and the
 * scene then never gets ready. While `starting`, reload after a pause, a few times at most;
 * later on, a reload would drop what the visitor is doing.
 */
export function recoverMissingChunks(
  starting: () => boolean,
  reload: () => void = () => location.reload(),
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
  page: EventTarget = window,
): void {
  let scheduled = false;
  page.addEventListener('vite:preloadError', () => {
    if (scheduled || !starting()) return;
    const attempt = Number(storage.getItem(ATTEMPTS) ?? 0);
    if (attempt >= RETRY_DELAYS.length) return;
    scheduled = true;
    storage.setItem(ATTEMPTS, String(attempt + 1));
    setTimeout(reload, RETRY_DELAYS[attempt]);
  });
}

/** The page started: the next deployment gets its own attempts. */
export function forgetChunkReloads(storage: Pick<Storage, 'removeItem'> = sessionStorage): void {
  storage.removeItem(ATTEMPTS);
}
