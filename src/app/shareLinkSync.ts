import { appHooks } from './hooks';
import {
  decodeShareLinkHash,
  encodeShareLinkHash,
  isLegacyShareLink,
  isOwnStaleHash,
  isShareLink,
  OWN_HASH_MEMORY_SIZE,
  samePackedState,
  ShareLinkError,
  type DecodedShareLink,
} from '../model/shareLink';
import {
  entryId,
  houseId,
  isHouseFile,
  plansOf,
  subprojectId,
  type HouseDocument,
} from '../model/subprojects';
import { packShareDocument } from '../model/linkPacker';
import { trackEvent } from '../stats';
import { confirmLinkDivergence } from '../ui/confirmLinkDivergence';
import { modalDialog } from '../ui/modalDialog';
import { el, openDialog, pauseForDialog, toast } from './dom';
import { app } from './state';
import {
  currentHouse,
  downloadProject,
  installFurnishing,
  installHouse,
  readHouse,
  storedHouse,
  withFurniture,
} from './projectLibrary';
import { houseProjects, importedProjects, lastShownProject } from './projectStore';

/*
 * The #p4: hash. For an owned project it is rewritten (debounced) after every change, so the
 * URL is always a snapshot of the state; a received project's link stays the one that was
 * shared.
 */

let linkHashTimer: ReturnType<typeof setTimeout>;
let desiredLinkHash: string | undefined;
let linkHashPending = false;
let linkHashWriteScheduled = false;
// Set when the page is being left: a write finishing then would move the memory past the URL
// the reload was started with.
let leavingPage = false;
const LINK_HASH_DEBOUNCE = 500;
const LINK_HASH_MEMORY = 'maison-atelier:last-link-hash';
const LINK_HASH_EXIT = 'maison-atelier:exit-link-hash';

/** Hashes this tab published, oldest first (the memory once held a single hash). */
function publishedLinkHashes(): string[] {
  const raw = sessionStorage.getItem(LINK_HASH_MEMORY);
  if (raw === null) return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (Array.isArray(list)) return list.filter((item) => typeof item === 'string');
  } catch {
    /* A bare hash from the single-hash memory. */
  }
  return [raw];
}

/* ---------------------------------------------------------------------------------------------- */
/* Writing the hash: the URL is a snapshot of the state, updated after every change               */
/* ---------------------------------------------------------------------------------------------- */

export function scheduleLinkHashUpdate() {
  clearTimeout(linkHashTimer);
  linkHashWriteScheduled = true;
  linkHashTimer = setTimeout(() => void writeLinkHash(), LINK_HASH_DEBOUNCE);
}

/**
 * Writes the current state into the hash via `history.replaceState` — never `location.hash`,
 * which would stack navigation history on every furniture move. A silent
 * replaceState failure (quota, sandbox) is retried on the next pointerup.
 */
async function writeLinkHash() {
  clearTimeout(linkHashTimer);
  linkHashWriteScheduled = false;
  if (app.readOnlyLink || !app.current) return;
  let hash: string;
  try {
    hash = await encodeShareLinkHash(currentHouse());
  } catch {
    return; // Incorruptible state: the JSON export stays the way out.
  }
  if (leavingPage) return;
  desiredLinkHash = hash;
  try {
    history.replaceState(null, '', hash);
  } catch {
    linkHashPending = true;
    return;
  }
  linkHashPending = false;
  // Memory written only once the URL is published: if replaceState fails or if the tab
  // disappears in between, the URL keeps an old hash and the memory must not run ahead of it,
  // otherwise a reload would take its own stale hash for a foreign link.
  try {
    const published = publishedLinkHashes().filter((item) => item !== hash);
    published.push(hash);
    sessionStorage.setItem(
      LINK_HASH_MEMORY,
      JSON.stringify(published.slice(-OWN_HASH_MEMORY_SIZE)),
    );
  } catch {
    /* Without this memory, a stale hash could be taken for an old link. */
  }
}

/**
 * When leaving the page, a pending hash write will never go out (deflate is
 * asynchronous): the URL left in place would describe a stale state, and a reload would
 * take it for an old link. The hash is removed synchronously — an owned project's state
 * lives in local storage, and the next change will rewrite the hash.
 */
export function wireLinkHashFlush() {
  const dropStaleHash = () => {
    if (app.readOnlyLink || !app.current || !linkHashWriteScheduled) return;
    linkHashWriteScheduled = false;
    desiredLinkHash = undefined;
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch {
      /* The stale hash stays: with no follow-up, it is only ever read back on load. */
    }
  };
  window.addEventListener('pagehide', () => {
    dropStaleHash();
    leavingPage = true;
    // The hash shown when leaving tells a reload overtaken by a write from a deliberate
    // return to an older link (see `isOwnStaleHash`).
    try {
      sessionStorage.setItem(LINK_HASH_EXIT, location.hash);
    } catch {
      /* Without it, an older own hash counts as the tab's own. */
    }
  });
  window.addEventListener('pageshow', () => {
    leavingPage = false;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') dropStaleHash();
  });
  window.addEventListener('pointerup', () => {
    if (!app.current || app.readOnlyLink) return;
    if (!linkHashPending && desiredLinkHash === location.hash) return;
    void writeLinkHash();
  });
}

async function writeClipboard(url: string) {
  try {
    await navigator.clipboard.writeText(url);
    return true;
  } catch {
    const area = document.createElement('textarea');
    try {
      area.value = url;
      area.readOnly = true;
      area.style.cssText = 'position:fixed;opacity:0';
      document.body.append(area);
      area.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      area.remove();
      el('#copy-link').focus();
    }
  }
}

/** The received document, opening on the sub-project on screen. */
function receivedDocument(): HouseDocument {
  const { document } = app.receivedShare!;
  return isHouseFile(document)
    ? { ...document, activeId: entryId(document.id, app.current.id) }
    : document;
}

export async function copyShareLink(openImage: () => void) {
  const received = app.readOnlyLink;
  const url = new URL(location.href);
  try {
    const snapshot = received ? receivedDocument() : withFurniture(structuredClone(currentHouse()));
    if (plansOf(snapshot).some((plan) => plan.solar)) {
      const action = await modalDialog({
        labelledBy: 'share-title',
        onDialogState: pauseForDialog,
        html: '<h2 id="share-title">Copier le projet</h2><p>Le lien inclut tous les sous-projets, tous leurs niveaux et la localisation solaire.</p><form method="dialog" class="flex flex-wrap justify-end gap-2"><button class="btn" data-variant="outline" value="cancel" autofocus>Annuler</button><button class="btn" data-variant="outline" value="image">Image</button><button class="btn primary-button" value="copy">Copier le lien</button></form>',
        onClose: (dialog) => dialog.returnValue,
      });
      if (action === 'image') return openImage();
      if (action !== 'copy') return;
    }
    // A plan alone received by link keeps its address as it came.
    if (!received || isHouseFile(snapshot)) {
      readHouse(snapshot);
      url.hash = await encodeShareLinkHash(snapshot);
      // Rounded to the millimetre, a limit case may no longer pass the checks of its reader.
      readHouse((await decodeShareLinkHash(url.hash)).document);
    }
  } catch {
    if (received) return toast('Lien reçu indisponible.');
    openDialog(
      'PARTAGE',
      '<h2>Lien indisponible</h2><p>Conservez une copie du projet sur cet ordinateur.</p><button class="btn" id="share-json">Exporter le projet (JSON)</button>',
    );
    el('#share-json').addEventListener('click', downloadProject);
    return;
  }
  if (await writeClipboard(url.href)) {
    trackEvent('link-copied');
    toast('Lien copié. Il contient l’état du projet au moment du partage.');
    return;
  }
  trackEvent('link-copied');
  openDialog(
    'PARTAGE',
    '<h2>Copie automatique impossible</h2><label>Lien à copier<textarea class="input w-full" id="share-url" readonly></textarea></label>',
  );
  const field = el<HTMLTextAreaElement>('#share-url');
  field.value = url.href;
  field.focus();
  field.select();
}

/* ---------------------------------------------------------------------------------------------- */
/* Reading a share link: owner (comparison) or recipient (read-only)                              */
/* ---------------------------------------------------------------------------------------------- */

/**
 * A #p4: link opened at start-up. For the project's owner: identical = silence,
 * different = three outcomes (replace, keep both, ignore) — never a silent
 * loss. For a visitor: the project lives in memory only, read-only,
 * until « Ajouter à mes projets ».
 */
export async function openSharedLink(fallbackId: string) {
  if (forgetOwnStaleHash()) {
    appHooks.loadProject(fallbackId);
    return;
  }
  await openLink(location.hash, () => appHooks.loadProject(fallbackId));
}

/** A link pasted into the address bar of a tab where the application already runs. */
export function wireLinkNavigation() {
  window.addEventListener('hashchange', (event) => {
    const { hash } = location;
    if (!isShareLink(hash) && !isLegacyShareLink(hash)) return;
    const keepAddress = () =>
      history.replaceState(null, '', new URL(event.oldURL).hash || location.pathname);
    // The window's draft belongs to the project on screen: it must not outlive it.
    if (document.querySelector('dialog[open]')) {
      keepAddress();
      toast('Fermez d’abord la fenêtre ouverte, puis collez le lien à nouveau.', 8000);
      return;
    }
    // The project on screen may not write its own hash over the link being read.
    clearTimeout(linkHashTimer);
    linkHashWriteScheduled = false;
    desiredLinkHash = hash;
    void openLink(hash, () => {
      keepAddress();
      scheduleLinkHashUpdate();
    });
  });
}

/** Whether the page loads with a hash of its own, removed: the local state is more recent. */
function forgetOwnStaleHash() {
  // Tab resume: a hash write interrupted or overtaken by a reload leaves a stale hash in
  // the URL. If this tab published it, it is not a shareable link: the (more recent)
  // local state is loaded without a dialog.
  let ownStale = false;
  try {
    const exitHash = sessionStorage.getItem(LINK_HASH_EXIT);
    sessionStorage.removeItem(LINK_HASH_EXIT);
    ownStale = isOwnStaleHash(location.hash, publishedLinkHashes(), exitHash);
  } catch {
    /* Without memory, the dialog will judge normally. */
  }
  if (!ownStale) return false;
  try {
    history.replaceState(null, '', location.pathname + location.search);
  } catch {
    /* No consequence: once reloaded, the hash will be recognised again. */
  }
  return true;
}

/** Opens the link, or shows what `fallback` leaves on screen when it cannot be. */
async function openLink(hash: string, fallback: () => void) {
  let link: DecodedShareLink;
  try {
    link = await decodeShareLinkHash(hash);
  } catch (error) {
    fallback();
    toast(
      `${error instanceof ShareLinkError ? error.message : 'Ce lien est illisible.'} Votre projet est affiché à la place.`,
      8000,
    );
    return;
  }
  const { id } = link.document;
  const existing = lastShownProject(id);
  if (!existing) {
    const copy = adoptedCopy(link);
    if (!copy) {
      openReceivedShare(link, fallback);
      return;
    }
    appHooks.loadProject(shownByLink(copy, link).id);
    toast('Ce projet reçu est déjà dans vos projets.');
    return;
  }
  const identical = holds(id, link);
  const shown = identical ? shownByLink(id, link) : existing;
  const onScreen = !app.readOnlyLink && app.current;
  if (!onScreen || houseId(onScreen) !== id || (identical && onScreen.id !== shown.id))
    appHooks.loadProject(shown.id);
  else scheduleLinkHashUpdate();
  if (identical) return;
  const choice = await confirmLinkDivergence(existing.name, pauseForDialog);
  if (choice === 'replace') {
    if (await installHouse(readHouse(link.document), { confirmed: true }))
      toast('Projet remplacé par la version du lien.');
  } else if (choice === 'copy') {
    await adoptReceived(link.document);
  }
  // 'ignore': the local project stays displayed; the hash will catch up with the current state.
}

/** The sub-project of the owned `house` that the link opens on. */
function shownByLink(house: string, { document }: DecodedShareLink) {
  const id = isHouseFile(document) ? subprojectId(house, document.activeId) : undefined;
  return houseProjects(house).find((project) => project.id === id) ?? lastShownProject(house)!;
}

/** Whether the owned `house` is what the link holds, whichever sub-project each opens on. */
function holds(house: string, link: DecodedShareLink) {
  const stored = { ...storedHouse(house), id: link.document.id };
  if ('activeId' in stored && 'activeId' in link.document) stored.activeId = link.document.activeId;
  try {
    return samePackedState(packShareDocument(stored), link.packed);
  } catch {
    return false; // The link opens on a sub-project this house does not have.
  }
}

/** The house « Ajouter à mes projets » made of this very link, unchanged since. */
function adoptedCopy(link: DecodedShareLink): string | undefined {
  const { id } = link.document;
  return [...new Set(importedProjects().map(houseId))].find(
    (house) =>
      house.startsWith(`${id}-`) &&
      /^[0-9a-f]{8}$/.test(house.slice(id.length + 1)) &&
      holds(house, link),
  );
}

/** The link's project does not exist here: opened in memory only, without touching localStorage. */
function openReceivedShare(link: DecodedShareLink, fallback: () => void) {
  try {
    const { activeId, projects } = readHouse(link.document);
    projects.forEach(installFurnishing);
    app.receivedShare = link;
    app.receivedProjects = projects.map(({ project }) => project);
    appHooks.loadProject(
      activeId,
      undefined,
      app.receivedProjects.find((project) => project.id === activeId),
    );
  } catch (error) {
    fallback();
    toast(
      error instanceof Error
        ? error.message
        : 'Lien illisible : le projet enregistré sur cet ordinateur est chargé.',
    );
  }
}

/** « Ajouter à mes projets »: copy of the received project under a new identifier, then normal installation. */
export async function adoptReceived(source: HouseDocument) {
  const fork: HouseDocument = {
    ...source,
    id: `${source.id}-${crypto.randomUUID().slice(0, 8)}`,
  };
  if (await installHouse(readHouse(fork))) {
    // The shared link must no longer survive a reload: it is removed right
    // away, the deferred write will re-record the owned project's state.
    history.replaceState(null, '', location.pathname + location.search);
    toast('Projet ajouté à vos projets : il est maintenant modifiable.');
  }
}
