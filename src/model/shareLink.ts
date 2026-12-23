import {
  LINK_PACK_VERSION,
  LinkPackError,
  LinkVersionError,
  packVersion,
  packShareDocument,
  unpackShareDocument,
} from './linkPacker';
import type { HouseDocument } from './subprojects';

/**
 * Share link: `#p4:<base64url(deflate-raw(semantic pack))>`. The prefix isolates the
 * format for a future migration without reading ambiguity. The fragment is never
 * sent to the hosting server.
 */
export const LINK_PREFIX = 'p4';
const LINK_MARKER = `#${LINK_PREFIX}:`;
// Earlier wire formats are rejected, never read (ADR-0001).
const LEGACY_LINK_MARKERS = ['#p1:', '#p2:', '#p3:'];
export const LEGACY_SHARE_LINK_MESSAGE =
  'Ce lien de partage provient d’une ancienne version et ne peut plus être ouvert.';
export const NEWER_SHARE_LINK_MESSAGE =
  'Ce lien de partage provient d’une version plus récente. Rechargez la page, puis ouvrez-le de nouveau.';
/** The heaviest real house unpacks to a few tens of kilobytes. */
const MAX_PACKED_BYTES = 8 * 1024 * 1024;
/** Strict base64url: `-` and `_`, no `=` padding. */
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export class ShareLinkError extends Error {}

export interface DecodedShareLink {
  document: HouseDocument;
  /** Canonical packed representation, uncompressed: basis of the silent comparison. */
  packed: Uint8Array;
}

export const isShareLink = (hash: string) => hash.startsWith(LINK_MARKER);
export const isLegacyShareLink = (hash: string) =>
  LEGACY_LINK_MARKERS.some((marker) => hash.startsWith(marker));

export async function encodeShareLinkHash(document: HouseDocument): Promise<string> {
  return LINK_MARKER + toBase64Url(await deflate(packShareDocument(document)));
}

export async function decodeShareLinkHash(hash: string): Promise<DecodedShareLink> {
  if (isLegacyShareLink(hash)) throw new ShareLinkError(LEGACY_SHARE_LINK_MESSAGE);
  if (!isShareLink(hash)) throw new ShareLinkError('Ce lien n’est pas un projet partageable.');
  const encoded = hash.slice(LINK_MARKER.length);
  if (!BASE64URL.test(encoded)) throw new ShareLinkError('Ce lien est invalide.');
  let packed: Uint8Array;
  try {
    packed = await inflate(fromBase64Url(encoded));
  } catch {
    throw new ShareLinkError('Ce lien est tronqué ou illisible.');
  }
  try {
    const document = unpackShareDocument(packed);
    return { document, packed: packShareDocument(document) };
  } catch (error) {
    if (error instanceof LinkVersionError)
      throw new ShareLinkError(
        packVersion(packed) > LINK_PACK_VERSION
          ? NEWER_SHARE_LINK_MESSAGE
          : LEGACY_SHARE_LINK_MESSAGE,
      );
    if (error instanceof LinkPackError)
      throw new ShareLinkError('Ce lien est tronqué ou illisible.');
    throw error;
  }
}

/** Canonical comparison of two states: same packed bytes, same data up to quantisation. */
export function samePackedState(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/* ---------------------------------------------------------------------------------------------- */
/* Native deflate-raw — no uncompressed fallback, CompressionStream exists everywhere since 2023  */
/* ---------------------------------------------------------------------------------------------- */

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') throw new Error('Compression indisponible.');
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new Error('Compression indisponible.');
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  // Read by chunks: a few hundred kilobytes of link can inflate to hundreds of megabytes.
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_PACKED_BYTES) {
      await reader.cancel();
      throw new Error('Lien trop volumineux.');
    }
    chunks.push(value);
  }
  const packed = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    packed.set(chunk, offset);
    offset += chunk.length;
  }
  return packed;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk)
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

function fromBase64Url(encoded: string): Uint8Array {
  const binary = atob(encoded.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** How many hashes published by a tab are remembered to recognise its own stale URL. */
export const OWN_HASH_MEMORY_SIZE = 8;

/**
 * Whether the hash a tab loads with is one of its own stale snapshots rather than a link.
 * `published` lists the hashes this tab put in the URL, oldest first; `exitHash` is the hash
 * the page showed when it was left (null if unknown).
 *
 * - The last published hash is always the tab's own: reloading it must stay silent.
 * - An older published hash is the tab's own only if the page was not showing it when left.
 *   A reload can start with the URL of the moment it was requested while a debounced write
 *   publishes a newer hash before the page goes away; the deliberate return to an older link
 *   instead leaves that link displayed, and must still ask what to do.
 */
export function isOwnStaleHash(
  hash: string,
  published: readonly string[],
  exitHash: string | null,
): boolean {
  if (published.length === 0) return false;
  if (published[published.length - 1] === hash) return true;
  return exitHash !== hash && published.includes(hash);
}
