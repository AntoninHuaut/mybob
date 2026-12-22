import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import {
  crc32,
  LINK_PACK_VERSION,
  packShareDocument,
  type ShareDocument,
} from '../src/model/linkPacker';
import {
  decodeShareLinkHash,
  LEGACY_SHARE_LINK_MESSAGE,
  NEWER_SHARE_LINK_MESSAGE,
} from '../src/model/shareLink';

const FOLDER = new URL('./fixtures/share-links/', import.meta.url);
const read = (name: string) =>
  JSON.parse(readFileSync(new URL(name, FOLDER), 'utf8')) as {
    document: ShareDocument;
    hash: string;
  };

/** The link carrying `packed` once `change` is made, with the checksum of the result. */
const linkOf = (packed: Uint8Array, change: (bytes: Uint8Array) => void) => {
  const bytes = Uint8Array.from(packed);
  change(bytes);
  const body = bytes.subarray(0, bytes.length - 4);
  new DataView(bytes.buffer).setUint32(body.length, crc32(body));
  return `#p3:${deflateRawSync(bytes).toString('base64url')}`;
};

test('links already shared still open, and the format has not changed under its version', async () => {
  const files = readdirSync(FOLDER);
  assert.ok(
    files.includes(`v${LINK_PACK_VERSION}.json`),
    'a new pack version needs its reference link: pack a document using every feature',
  );
  for (const file of files) {
    const { document, hash } = read(file);
    const link = await decodeShareLinkHash(hash);
    assert.deepEqual(JSON.parse(JSON.stringify(link.document)), document, file);
  }
  const { document, hash } = read(`v${LINK_PACK_VERSION}.json`);
  assert.deepEqual(
    packShareDocument(document),
    (await decodeShareLinkHash(hash)).packed,
    'the bytes of a link changed: raise LINK_PACK_VERSION and add its reference link',
  );
});

test('a whole link of another version says so instead of « tronqué »', async () => {
  const packed = packShareDocument(read(`v${LINK_PACK_VERSION}.json`).document);
  const refusal = (hash: string) =>
    decodeShareLinkHash(hash).then(
      () => assert.fail('the link must be refused'),
      (error: Error) => error.message,
    );
  const older = linkOf(packed, (bytes) => (bytes[0] = 1));
  assert.equal(await refusal(older), LEGACY_SHARE_LINK_MESSAGE);
  const newer = linkOf(packed, (bytes) => (bytes[0] = LINK_PACK_VERSION + 1));
  assert.equal(await refusal(newer), NEWER_SHARE_LINK_MESSAGE);
  // Version 2 named several formats: read as the last one, or recognised as older.
  const last = linkOf(packed, (bytes) => (bytes[0] = 2));
  await decodeShareLinkHash(last);
  const before = linkOf(packed.subarray(0, packed.length - 9), (bytes) => (bytes[0] = 2));
  assert.equal(await refusal(before), LEGACY_SHARE_LINK_MESSAGE);
});

test('a link that inflates past any house is refused before it fills the memory', async () => {
  const bomb = deflateRawSync(Buffer.alloc(64 * 1024 * 1024), { level: 9 });
  const before = process.memoryUsage().arrayBuffers;
  await assert.rejects(decodeShareLinkHash(`#p3:${bomb.toString('base64url')}`), /illisible/);
  assert.ok(process.memoryUsage().arrayBuffers - before < 32 * 1024 * 1024);
});
