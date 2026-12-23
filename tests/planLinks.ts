import { unpackShareDocument, type ShareDocument } from '../src/model/linkPacker';
import { decodeShareLinkHash } from '../src/model/shareLink';
import { isHouseFile, type HouseDocument } from '../src/model/subprojects';

export function planOf(document: HouseDocument): ShareDocument {
  if (isHouseFile(document)) throw new Error('Expected a plan alone, not a house of sub-projects');
  return document;
}

/** Decodes a link holding a plan alone. */
export async function decodePlanLink(hash: string) {
  const { document, packed } = await decodeShareLinkHash(hash);
  return { document: planOf(document), packed };
}

export const unpackPlan = (packed: Uint8Array) => planOf(unpackShareDocument(packed));
