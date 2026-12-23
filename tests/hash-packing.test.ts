import assert from 'node:assert/strict';
import { paramsFor } from '../src/furniture/model';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  createFurniture,
  MAX_FURNITURE,
  validateFurnitureList,
  type FurnitureItem,
} from '../src/furniture/model';
import {
  validateVariantBook,
  type LayoutVariant,
  type VariantBook,
} from '../src/furniture/variants';
import { validateProject } from '../src/model/validate';
import { placeFlue } from '../src/model/flue';
import { addWallChain, emptyHouse } from '../src/model/wallDraft';
import type { HouseProject, Point2 } from '../src/model/types';
import {
  crc32,
  LINK_PACK_VERSION,
  LinkPackError,
  packShareDocument,
  unpackShareDocument,
  type ShareDocument,
} from '../src/model/linkPacker';
import {
  decodeShareLinkHash,
  encodeShareLinkHash,
  LEGACY_SHARE_LINK_MESSAGE,
  samePackedState,
  ShareLinkError,
} from '../src/model/shareLink';

/**
 * The repository's two test plans: the maison-atelier template and a synthetic reference plan.
 * The share link is a transport projection: pack → deflate-raw → base64url.
 */
const PLANS = [
  'public/projects/maison-atelier.json',
  'public/projects/studio-demo.json',
  'tests/fixtures/plan-reference/project.json',
] as const;

const readPlan = (path: string): HouseProject =>
  validateProject(JSON.parse(readFileSync(path, 'utf8')));

/** Varied furniture family: L sofa, cornered wardrobe, shower panel, television, link. */
function planFurnishing(project: HouseProject): VariantBook {
  const levelIds = project.levels.map((level) => level.id);
  const sections = [
    { id: 'sec-salon', name: 'Salon' },
    { id: 'sec-repas', name: 'Salle à manger' },
  ];
  const groups = validateFurnitureList(
    [
      createFurniture({ kind: 'sofa', params: { shape: 'corner' }, sectionId: 'sec-salon' }),
      createFurniture({ kind: 'table', sectionId: 'sec-repas' }),
      createFurniture({ kind: 'dressing' }),
      createFurniture({ kind: 'shower' }),
      createFurniture({ kind: 'tv', sectionId: 'sec-salon' }),
      createFurniture({ kind: 'chair', elevation: 0.45 }),
    ],
    sections,
  );
  const linked = groups.slice(0, 2).map((item) => ({ ...item, groupId: 'groupe-lien' }));
  const items = [...linked, ...groups.slice(2)];
  const shifted = items.map((item, index): FurnitureItem => ({
    ...structuredClone(item),
    position: [item.position[0] + 0.31, item.position[1] + 0.17 + index * 0.01],
    rotation: item.rotation + Math.PI / 12,
  }));
  const variant = (list: FurnitureItem[]): LayoutVariant => ({
    id: 'initial',
    name: 'Aménagement initial',
    levels: Object.fromEntries(
      levelIds.map((id, index): [string, FurnitureItem[]] => [id, index % 2 === 0 ? list : []]),
    ),
    sections: Object.fromEntries(
      levelIds.filter((_, index) => index % 2 === 0).map((id) => [id, structuredClone(sections)]),
    ),
  });
  const option: LayoutVariant = {
    id: 'option',
    name: 'Option décalée',
    levels: Object.fromEntries(
      levelIds.map((id, index): [string, FurnitureItem[]] => [
        id,
        index % 2 === 1 ? shifted : shifted.slice(0, 3),
      ]),
    ),
    sections: Object.fromEntries(levelIds.map((id) => [id, structuredClone(sections)])),
  };
  return validateVariantBook(
    { version: 1, activeId: 'initial', variants: [variant(items), option] },
    levelIds,
  );
}

function shareDocument(project: HouseProject, book: VariantBook): ShareDocument {
  return {
    ...project,
    furnishing: {
      version: 2,
      variants: book,
    },
  };
}

/** Applies to the original document the identifier renumbering performed by the pack. */
function renumberLikePack(doc: ShareDocument): ShareDocument {
  const clone = structuredClone(doc) as ShareDocument & { levels: HouseProject['levels'] };
  const levelIdMap = new Map<string, string>();
  clone.levels.forEach((level, l) => {
    levelIdMap.set(level.id, `niveau-${l}`);
    level.id = `niveau-${l}`;
    const wallIdMap = new Map<string, string>();
    level.walls.forEach((wall, w) => {
      wallIdMap.set(wall.id, `mur-${l}-${w}`);
      wall.id = `mur-${l}-${w}`;
      (wall.openings ?? []).forEach((opening, i) => {
        opening.id = `ouverture-${l}-${w}-${i}`;
      });
    });
    level.rooms.forEach((room, r) => {
      room.id = `piece-${l}-${r}`;
      room.wallFaces?.forEach((face) => {
        face.wallId = wallIdMap.get(face.wallId) ?? face.wallId;
      });
    });
    (level.stairs ?? []).forEach((stair, s) => {
      stair.id = `escalier-${l}-${s}`;
    });
    (level.ceilingSlopes ?? []).forEach((slope, s) => {
      slope.id = `rampant-${l}-${s}`;
    });
    level.lights.forEach((light, li) => {
      light.id = `luminaire-${l}-${li}`;
    });
  });
  clone.site?.surfaces?.forEach((surface, s) => {
    surface.id = `surface-${s}`;
  });
  clone.site?.boundaries?.forEach((line, b) => {
    line.id = `cloture-${b}`;
  });
  clone.site?.roofs?.forEach((roof, r) => {
    roof.id = `toit-${r}`;
    roof.windows?.forEach((win, w) => {
      win.id = `fenetre-toit-${r}-${w}`;
    });
  });
  clone.flues?.forEach((flue, f) => {
    flue.id = `conduit-${f}`;
    flue.levelId = levelIdMap.get(flue.levelId) ?? flue.levelId;
  });
  if (clone.furnishing) {
    const rename = (items: FurnitureItem[], sectionIdMap: Map<string, string>) => {
      const groups = new Map<string, number>();
      items.forEach((item, index) => {
        if (item.groupId !== undefined && !groups.has(item.groupId))
          groups.set(item.groupId, index);
      });
      items.forEach((item, index) => {
        item.id = `meuble-${index}`;
        item.groupId =
          item.groupId === undefined ? undefined : `groupe-${groups.get(item.groupId)}`;
        if (item.sectionId !== undefined)
          item.sectionId = sectionIdMap.get(item.sectionId) ?? item.sectionId;
      });
    };
    const book = clone.furnishing.variants;
    book.variants.forEach((variant) => {
      const nextSections: NonNullable<LayoutVariant['sections']> = {};
      const perLevelMap = new Map<string, Map<string, string>>();
      for (const [oldLevelId, list] of Object.entries(variant.sections ?? {})) {
        const mappedLevelId = levelIdMap.get(oldLevelId) ?? oldLevelId;
        const map = new Map<string, string>();
        perLevelMap.set(mappedLevelId, map);
        if (list.length) {
          nextSections[mappedLevelId] = list.map((section, s) => {
            const nextId = `section-${s}`;
            map.set(section.id, nextId);
            return { ...section, id: nextId };
          });
        }
      }
      if (Object.keys(nextSections).length) variant.sections = nextSections;
      else delete variant.sections;
      variant.levels = Object.fromEntries(
        Object.entries(variant.levels).map(([id, items]) => {
          const mappedLevelId = levelIdMap.get(id) ?? id;
          rename(items, perLevelMap.get(mappedLevelId) ?? new Map());
          return [mappedLevelId, items];
        }),
      );
    });
  }
  return clone;
}

/**
 * Deep comparison, up to millimetre quantisation: colours become
 * lowercase (the pack normalises), absent booleans count as false or `undefined`.
 */
const NUMERIC_TOLERANCE = 0.006; // > the maximum quantisation error: 0.005 degree of angle
function canonical(value: unknown): unknown {
  if (typeof value === 'string')
    return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : value;
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === undefined) continue;
      if (entry === false && key === 'provisional') continue;
      out[key] = canonical(entry);
    }
    return out;
  }
  return value;
}
function expectDeepEqual(actual: unknown, expected: unknown, path = 'document'): void {
  const a = canonical(actual);
  const b = canonical(expected);
  if (typeof a === 'number' && typeof b === 'number') {
    if (Math.abs(a - b) > NUMERIC_TOLERANCE)
      assert.fail(`${path} : ${a} contre ${b} attendu (quantification près)`);
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    assert.equal(a.length, b.length, `${path} : longueur`);
    a.forEach((entry, index) => expectDeepEqual(entry, b[index], `${path}[${index}]`));
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keysA = Object.keys(a as object).sort();
    const keysB = Object.keys(b as object).sort();
    assert.deepEqual(keysA, keysB, `${path} : clés`);
    for (const key of keysA)
      expectDeepEqual(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
    return;
  }
  assert.deepEqual(a, b, path);
}

test('pack / unpack round trip on both plans: identical project, up to quantisation', async () => {
  for (const plan of PLANS) {
    const project = readPlan(plan);
    const doc = shareDocument(project, planFurnishing(project));
    const hash = await encodeShareLinkHash(doc);
    assert.ok(hash.startsWith('#p3:'));
    const decoded = await decodeShareLinkHash(hash);
    assert.equal('levels' in decoded.document.furnishing!, false);
    // The import pipeline applies to the unpacked document, never short-circuited.
    const validated = validateProject(decoded.document);
    const levelIds = validated.levels.map((level) => level.id);
    const outputBook = validateVariantBook(decoded.document.furnishing?.variants, levelIds);
    for (const variant of outputBook.variants)
      for (const id of levelIds) validateFurnitureList(variant.levels[id]);
    // The link is a projection: generated identifiers become positional.
    expectDeepEqual(decoded.document, renumberLikePack(doc), plan);
    // The same state, repacked, gives back exactly the same canonical bytes.
    const repacked = packShareDocument(decoded.document);
    assert.ok(samePackedState(repacked, decoded.packed), `${plan} : le repack n'est pas stable`);
  }
});

test('a surface vertex lying on the plot edge survives the link', async () => {
  const project = readPlan(PLANS[0]);
  // Slanted plot edge: the vertex is exactly on it, millimetre quantisation
  // rounds it outwards (0.375 mm) and the unpacked project must stay valid.
  project.site!.boundary = [
    [-9, -3],
    [15, -3],
    [15, 15],
    [-9, 13.5],
  ];
  const onEdge: Point2 = [-3.71, 13.830625];
  project.site!.surfaces = [
    {
      id: 'surface-bord',
      kind: 'gravel',
      polygon: [onEdge, [-2, 13.830625], [-2, 12.5], [-3.71, 12.5]],
    },
  ];
  validateProject(project);
  const hash = await encodeShareLinkHash(shareDocument(project, planFurnishing(project)));
  const decoded = await decodeShareLinkHash(hash);
  const unpacked = decoded.document.site!.surfaces![0].polygon[0];
  assert.ok(unpacked[1] > onEdge[1], 'la quantification doit pousser le sommet vers l’extérieur');
  assert.ok(unpacked[1] - onEdge[1] < 0.001, 'l’écart doit rester sous le millimètre');
  validateProject(decoded.document);
});

test('the pack is deterministic: two packs of the same state give the same bytes', () => {
  const project = readPlan(PLANS[0]);
  const doc = shareDocument(project, planFurnishing(project));
  assert.ok(samePackedState(packShareDocument(doc), packShareDocument(doc)));
  const other = shareDocument(readPlan(PLANS[0]), planFurnishing(project));
  other.levels[0].walls[0].thickness += 0.01;
  assert.ok(!samePackedState(packShareDocument(doc), packShareDocument(other)));
});

test('unknown prefix, legacy #p1:, truncated hash or invalid base64url: readable error, never a blank screen', async () => {
  const project = readPlan(PLANS[0]);
  const hash = await encodeShareLinkHash(shareDocument(project, planFurnishing(project)));
  await assert.rejects(
    () => decodeShareLinkHash(`#p1:${hash.slice(4)}`),
    new ShareLinkError(LEGACY_SHARE_LINK_MESSAGE),
  );
  await assert.rejects(
    () => decodeShareLinkHash(`#p2:${hash.slice(4)}`),
    new ShareLinkError(LEGACY_SHARE_LINK_MESSAGE),
  );
  for (const bad of [
    `#p4:${hash.slice(4)}`,
    '#p3:abc',
    hash.slice(0, Math.max(8, Math.floor(hash.length / 2))),
    '#p3::AAA',
    '#p3:AAAA==',
  ]) {
    await assert.rejects(() => decodeShareLinkHash(bad), ShareLinkError, bad);
  }
  assert.throws(() => unpackShareDocument(new Uint8Array([9, 0])), LinkPackError);
  // ... but a valid hash from another state can still be read:
  await decodeShareLinkHash(hash);
});

test('a truncated or unknown-version pack is rejected on reading', () => {
  const project = readPlan(PLANS[1]);
  const packed = packShareDocument(shareDocument(project, planFurnishing(project)));
  assert.throws(() => unpackShareDocument(new Uint8Array([9, 0])), LinkPackError);
  assert.throws(
    () => unpackShareDocument(packed.subarray(0, packed.length - 7)),
    LinkPackError,
    'la lecture doit consommer exactement tout le fichier',
  );
  const wrongVersion = Uint8Array.from(packed);
  wrongVersion[0] = LINK_PACK_VERSION + 1;
  new DataView(wrongVersion.buffer).setUint32(
    wrongVersion.length - 4,
    crc32(wrongVersion.subarray(0, wrongVersion.length - 4)),
  );
  assert.throws(() => unpackShareDocument(wrongVersion), /Version du pack inconnue/);
});

test('maison-atelier with two levels and 60 pieces: the heaviest link fits under 3 KB', async () => {
  const project = readPlan(PLANS[0]);
  const twoLevels = structuredClone(project);
  const upper = structuredClone(project.levels[0]);
  upper.id = 'atelier-etage';
  upper.name = 'Premier étage';
  upper.elevation = 2.8;
  // Identifiers are unique across all levels: the duplicate renames everything.
  upper.walls.forEach((wall) => {
    wall.id = `${wall.id}-etage`;
    (wall.openings ?? []).forEach((opening) => {
      opening.id = `${opening.id}-etage`;
    });
  });
  upper.rooms.forEach((room) => {
    room.id = `${room.id}-etage`;
  });
  upper.lights.forEach((light) => {
    light.id = `${light.id}-etage`;
  });
  twoLevels.levels.push(upper);
  const kinds: FurnitureItem['kind'][] = [
    'sofa',
    'table',
    'chair',
    'bed',
    'wardrobe',
    'desk',
    'tv',
    'shower',
    'bookcase',
    'cabinet',
  ];
  const make = (n: number) =>
    validateFurnitureList(
      Array.from({ length: n }, (_, i) =>
        createFurniture({
          kind: kinds[i % kinds.length],
          position: [4.2 + (i % 10) * 0.75, 5.1 + Math.floor(i / 10) * 1.1],
          rotation: ((i % 4) * Math.PI) / 6,
        }),
      ),
    );
  const levelIds = twoLevels.levels.map((level) => level.id);
  const initial = make(60);
  const reformatted = initial.map((item, i) => ({
    ...structuredClone(item),
    position: [item.position[0], item.position[1] - 0.3 - (i % 3) * 0.05],
  }));
  const book = validateVariantBook(
    {
      version: 2,
      activeId: 'initial',
      variants: [
        {
          id: 'initial',
          name: 'Aménagement initial',
          levels: { [levelIds[0]]: initial, [levelIds[1]]: [] },
        },
        {
          id: 'option',
          name: 'Option remaniée',
          levels: { [levelIds[0]]: reformatted, [levelIds[1]]: reformatted.slice(0, 30) },
        },
      ],
    },
    levelIds,
  );
  const doc = shareDocument(twoLevels, book);
  const hash = await encodeShareLinkHash(doc);
  assert.ok(hash.length < 3000, `le lien fait ${hash.length} caractères, la cible est 3 Ko`);
  const decoded = await decodeShareLinkHash(hash);
  const validated = validateProject(decoded.document);
  assert.equal(validated.levels.length, twoLevels.levels.length);
  const active = decoded.document.furnishing!.variants.variants.find(
    (v) => v.id === decoded.document.furnishing!.variants.activeId,
  )!;
  assert.equal(
    Object.values(active.levels)
      .flat()
      .filter((item) => item.kind === 'sofa').length,
    initial.filter((item) => item.kind === 'sofa').length,
  );
});

test('#116: glazing, leaves, dormers and roof windows survive the round trip', async () => {
  const project = readPlan(PLANS[0]);
  const wall = project.levels[0].walls.find((candidate) => (candidate.openings ?? []).length)!;
  const door = wall.openings!.find((opening) => opening.kind === 'door') ?? wall.openings![0];
  door.kind = 'door';
  door.glazed = true;
  door.leaves = 2;
  const wallIndex = project.levels[0].walls.indexOf(wall);
  project.site = {
    boundary: [
      [0, 0],
      [10, 0],
      [10, 10],
    ],
    elevation: 0,
    notes: [],
    roofs: [
      {
        id: 'toit-x',
        vertices: [
          [0, 0, 0],
          [4, 0, 0],
          [4, 2, 3],
        ],
        faces: [[0, 1, 2]],
        dormers: [
          { id: 'l-a', start: [1, 1], end: [2.5, 1.8], wallId: wall.id, slope: 0.35 },
          { id: 'l-b', start: [3, 1], end: [3.5, 1.8], wallId: wall.id },
        ],
        windows: [{ id: 'f-a', center: [1.5, 2.25], width: 0.78, height: 1.18 }],
      },
    ],
  } as HouseProject['site'];
  const decoded = unpackShareDocument(packShareDocument(project as ShareDocument));
  const openings = decoded.levels[0].walls[wallIndex].openings!;
  const back = openings[wall.openings!.indexOf(door)];
  assert.equal(back.glazed, true);
  assert.equal(back.leaves, 2);
  const roof = decoded.site!.roofs![0];
  const newWallId = `mur-0-${wallIndex}`;
  assert.deepEqual(
    roof.dormers!.map(({ start, end, wallId, slope }) => ({ start, end, wallId, slope })),
    [
      { start: [1, 1], end: [2.5, 1.8], wallId: newWallId, slope: 0.35 },
      { start: [3, 1], end: [3.5, 1.8], wallId: newWallId, slope: undefined },
    ],
  );
  assert.deepEqual(
    roof.windows!.map(({ center, width, height }) => ({ center, width, height })),
    [{ center: [1.5, 2.25], width: 0.78, height: 1.18 }],
  );
  // A link differing only by a dormer is not judged identical.
  const other = structuredClone(project);
  other.site!.roofs![0].dormers!.pop();
  assert.ok(
    !samePackedState(
      packShareDocument(project as ShareDocument),
      packShareDocument(other as ShareDocument),
    ),
  );
});

test('a quarter-turn stair keeps its shape through a share link, a straight one stays straight', () => {
  const project = readPlan(PLANS[0]);
  const flight = { width: 0.9, steps: 15, rise: 2.7 };
  project.levels[0].stairs = [
    { id: 'droit', ...flight, start: [1, 1], end: [1, 4] },
    {
      id: 'tournant',
      ...flight,
      start: [1, 1],
      end: [1, 4],
      quarterTurn: { kind: 'landing', side: 'right', at: 'bottom' },
    },
    {
      id: 'double',
      ...flight,
      start: [1, 1],
      end: [1, 4],
      quarterTurn: { kind: 'landing', side: 'left', at: 'both' },
      open: true,
    },
  ];
  const [straight, turned, twice] = unpackShareDocument(packShareDocument(project as ShareDocument))
    .levels[0].stairs!;
  assert.equal('quarterTurn' in straight, false);
  assert.deepEqual([straight.open, turned.open, twice.open], [undefined, undefined, true]);
  assert.deepEqual(turned.quarterTurn, { kind: 'landing', side: 'right', at: 'bottom' });
  assert.deepEqual(twice.quarterTurn, { kind: 'landing', side: 'left', at: 'both' });
});

test('shower panel lengths survive the link', async () => {
  const project = readPlan(PLANS[0]);
  const levelId = project.levels[0].id;
  const items = validateFurnitureList([
    createFurniture({
      kind: 'shower',
      width: 1.2,
      params: {
        panels: ['left', 'front'],
        panelSpans: { left: { length: 0.55 }, front: { length: 0.8, from: 'right' } },
      },
    }),
    createFurniture({ kind: 'shower', params: { panels: ['back'] } }),
  ]);
  const book = validateVariantBook(
    {
      version: 2,
      activeId: 'initial',
      variants: [{ id: 'initial', name: 'Initial', levels: { [levelId]: items } }],
    },
    project.levels.map((level) => level.id),
  );
  const decoded = await decodeShareLinkHash(
    await encodeShareLinkHash(shareDocument(project, book)),
  );
  const [partial, whole] = validateFurnitureList(
    Object.values(decoded.document.furnishing!.variants.variants[0].levels)[0],
  );
  assert.deepEqual(paramsFor(partial, 'shower')?.panelSpans, {
    left: { length: 0.55 },
    front: { length: 0.8, from: 'right' },
  });
  assert.equal(paramsFor(whole, 'shower')?.panelSpans, undefined);
});

test('#125: a link altered by one character never decodes into another project', async () => {
  const project = readPlan(PLANS[0]);
  const doc = shareDocument(project, planFurnishing(project));
  const hash = await encodeShareLinkHash(doc);
  const original = (await decodeShareLinkHash(hash)).packed;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const start = '#p3:'.length;
  // Deterministic generator: the run is reproducible.
  let seed = 12345;
  const next = (bound: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed % bound;
  };
  let refused = 0;
  for (let i = 0; i < 1500; i++) {
    const at = start + next(hash.length - start);
    const replacement = alphabet[next(alphabet.length)];
    if (replacement === hash[at]) continue;
    const altered = hash.slice(0, at) + replacement + hash.slice(at + 1);
    try {
      const decoded = await decodeShareLinkHash(altered);
      // Same bytes (an unused trailing bit) is the same project: harmless.
      assert.ok(samePackedState(decoded.packed, original), `altered link ${at} decoded elsewhere`);
    } catch (error) {
      if (!(error instanceof ShareLinkError)) throw error;
      refused++;
    }
  }
  assert.ok(refused > 1400, `only ${refused} refused`);
});

test('the pack closes with a CRC-32 that detects any flipped byte', () => {
  const project = readPlan(PLANS[1]);
  const packed = packShareDocument(shareDocument(project, planFurnishing(project)));
  assert.equal(crc32(new Uint8Array([49, 50, 51, 52, 53, 54, 55, 56, 57])), 0xcbf43926);
  assert.doesNotThrow(() => unpackShareDocument(packed));
  for (const index of [1, Math.floor(packed.length / 2), packed.length - 5, packed.length - 1]) {
    const damaged = Uint8Array.from(packed);
    damaged[index] ^= 0x01;
    assert.throws(() => unpackShareDocument(damaged), LinkPackError, `byte ${index}`);
  }
});

test('kitchen runs, finishes, wall units and equipment survive a share link', async () => {
  const project = readPlan('public/projects/studio-demo.json');
  const kitchen = createFurniture({
    kind: 'kitchen',
    params: {
      runDepth: 0.65,
      runs: [{ length: 3.2, turn: 'right' }, { length: 2.1 }],
      worktopColor: '#987654',
      worktopHeight: 0.92,
      wallUnits: { bottom: 1.4, height: 0.7, depth: 0.35 },
      slots: [{ run: 1, offset: 0.8, width: 0.6, kind: 'sink' }],
    },
  });
  const variants: VariantBook = {
    version: 2,
    activeId: 'k',
    variants: [
      {
        id: 'k',
        name: 'Cuisine',
        levels: Object.fromEntries(project.levels.map((l) => [l.id, [kitchen]])),
      },
    ],
  };
  const exported = JSON.parse(JSON.stringify(shareDocument(project, variants)));
  validateProject(exported);
  const imported = validateVariantBook(
    exported.furnishing.variants,
    project.levels.map((l) => l.id),
  );
  assert.deepEqual(
    imported.variants[0].levels[project.levels[0].id][0].params,
    paramsFor(kitchen, 'kitchen'),
  );
  const hash = await encodeShareLinkHash(shareDocument(project, variants));
  const restored = await decodeShareLinkHash(hash);
  assert.deepEqual(
    validateVariantBook(
      restored.document.furnishing!.variants,
      restored.document.levels.map((l) => l.id),
    ).variants[0].levels[restored.document.levels[0].id][0].params,
    paramsFor(kitchen, 'kitchen'),
  );
});

test('microwave choices survive kitchen export and share links', async () => {
  const project = readPlan('public/projects/studio-demo.json');
  for (const microwave of [undefined, false, true]) {
    const kitchen = createFurniture({
      kind: 'kitchen',
      params: {
        slots: [
          {
            kind: 'oven',
            run: 0,
            offset: 0,
            width: 0.6,
            ...(microwave === undefined ? {} : { microwave }),
          },
        ],
      },
    });
    const book: VariantBook = {
      version: 2,
      activeId: 'initial',
      variants: [
        {
          id: 'initial',
          name: 'Cuisine',
          levels: Object.fromEntries(project.levels.map((l) => [l.id, [kitchen]])),
        },
      ],
    };
    const imported = JSON.parse(JSON.stringify(shareDocument(project, book)));
    assert.deepEqual(
      validateFurnitureList(
        imported.furnishing.variants.variants[0].levels[project.levels[0].id],
      )[0].params,
      paramsFor(kitchen, 'kitchen'),
    );
    const restored = await decodeShareLinkHash(await encodeShareLinkHash(imported));
    const outputBook = validateVariantBook(
      restored.document.furnishing!.variants,
      restored.document.levels.map((l) => l.id),
    );
    assert.deepEqual(
      outputBook.variants[0].levels[restored.document.levels[0].id][0].params,
      paramsFor(kitchen, 'kitchen'),
    );
  }
});

test('furniture surfaces and the worktop surface survive export and share links', async () => {
  const project = readPlan('public/projects/studio-demo.json');
  const kitchen = createFurniture({ kind: 'kitchen', surface: 'stone' });
  paramsFor(kitchen, 'kitchen')!.worktopSurface = 'wood';
  const items = [
    kitchen,
    createFurniture({ kind: 'custom', surface: 'gloss' }),
    createFurniture({ kind: 'custom' }),
  ];
  const book: VariantBook = {
    version: 2,
    activeId: 'initial',
    variants: [
      {
        id: 'initial',
        name: 'Matières',
        levels: Object.fromEntries(project.levels.map((l) => [l.id, items])),
      },
    ],
  };
  const surfaces = (list: FurnitureItem[]) =>
    list.map((item) => [item.surface, paramsFor(item, 'kitchen')?.worktopSurface]);
  const expected = [
    ['stone', 'wood'],
    ['gloss', undefined],
    [undefined, undefined],
  ];
  const imported = JSON.parse(JSON.stringify(shareDocument(project, book)));
  assert.deepEqual(
    surfaces(
      validateFurnitureList(imported.furnishing.variants.variants[0].levels[project.levels[0].id]),
    ),
    expected,
  );
  const restored = await decodeShareLinkHash(await encodeShareLinkHash(imported));
  const outputBook = validateVariantBook(
    restored.document.furnishing!.variants,
    restored.document.levels.map((l) => l.id),
  );
  assert.deepEqual(
    surfaces(outputBook.variants[0].levels[restored.document.levels[0].id]),
    expected,
  );
});

test('a bar stool keeps its kind through a share link', async () => {
  const project = readPlan('public/projects/studio-demo.json');
  const stool = createFurniture({ kind: 'stool', color: '#36403d' });
  const book: VariantBook = {
    version: 2,
    activeId: 'initial',
    variants: [
      {
        id: 'initial',
        name: 'Îlot',
        levels: Object.fromEntries(project.levels.map((l) => [l.id, [stool]])),
      },
    ],
  };
  const restored = await decodeShareLinkHash(
    await encodeShareLinkHash(shareDocument(project, book)),
  );
  const item = validateVariantBook(
    restored.document.furnishing!.variants,
    restored.document.levels.map((l) => l.id),
  ).variants[0].levels[restored.document.levels[0].id][0];
  assert.equal(item.kind, 'stool');
  assert.equal(item.height, stool.height);
});

test('#259: terraces, lawn, garden walls, fences and hedges survive a share link', async () => {
  const project = readPlan(PLANS[0]);
  project.site!.surfaces = [
    ...project.site!.surfaces!,
    {
      id: 'terrasse',
      kind: 'terrace',
      finish: 'wood',
      height: 0.15,
      polygon: [
        [0.5, 12],
        [5.5, 12],
        [5.5, 14],
        [0.5, 14],
      ],
    },
    {
      id: 'pelouse',
      kind: 'lawn',
      polygon: [
        [-8, -2],
        [-2, -2],
        [-2, 3],
        [-8, 3],
      ],
    },
  ];
  project.site!.boundaries = [
    {
      id: 'mur',
      kind: 'wall',
      height: 1.8,
      points: [
        [-9, 14.9],
        [15, 14.9],
      ],
    },
    {
      id: 'cloture',
      kind: 'fence',
      height: 1.2,
      points: [
        [14.98, -3],
        [14.98, 14.8],
      ],
    },
    {
      id: 'portillon',
      kind: 'gate',
      height: 1.4,
      infill: 'slats',
      points: [
        [-9, 4],
        [-9, 5],
      ],
    },
    {
      id: 'haie',
      kind: 'hedge',
      height: 1.5,
      thickness: 0.8,
      points: [
        [-9, -2.6],
        [5, -2.6],
        [5, -1],
      ],
    },
  ];
  validateProject(project);
  const doc = shareDocument(project, planFurnishing(project));
  const decoded = await decodeShareLinkHash(await encodeShareLinkHash(doc));
  validateProject(decoded.document);
  expectDeepEqual(decoded.document, renumberLikePack(doc), 'garden');
  assert.equal(decoded.document.site!.surfaces![2].height, 0.15);
  assert.equal(decoded.document.site!.boundaries![3].thickness, 0.8);
  assert.equal(decoded.document.site!.boundaries![2].kind, 'gate');
  assert.equal(decoded.document.site!.boundaries![2].infill, 'slats');
  assert.equal(decoded.document.site!.boundaries![1].thickness, undefined);
});

test('exterior colours travel in the link, and a plan without them keeps its bytes', () => {
  const project = readPlan('public/projects/studio-demo.json');
  const plain = packShareDocument(project);
  Object.assign(project.site!, {
    gutterColor: '#d2c4a4',
    surroundColor: '#eae2d0',
    shutterColor: '#ffffff',
  });
  const fence = project.site!.boundaries!.findIndex((line) => line.kind === 'fence');
  Object.assign(project.site!.boundaries![fence], { infill: 'chain-link', color: '#2f4a34' });
  const [roof] = project.site!.roofs!;
  const face = roof.faces[0].map((index) => roof.vertices[index]);
  const middle = [0, 2].map((axis) => face.reduce((sum, p) => sum + p[axis], 0) / face.length);
  roof.vents = [{ id: 'vmc', kind: 'outlet', center: middle as [number, number] }];
  const linked = validateProject(unpackShareDocument(packShareDocument(project)));
  const [vent] = linked.site!.roofs![0].vents!;
  assert.equal(vent.kind, 'outlet');
  assert.ok(Math.hypot(vent.center[0] - middle[0], vent.center[1] - middle[1]) < 0.002);
  assert.equal(linked.site!.gutterColor, '#d2c4a4');
  assert.equal(linked.site!.surroundColor, '#eae2d0');
  assert.equal(linked.site!.shutterColor, '#ffffff');
  assert.equal(linked.site!.boundaries![fence].infill, 'chain-link');
  assert.equal(linked.site!.boundaries![fence].color, '#2f4a34');
  assert.equal(linked.flues![0].stackColor, project.flues![0].stackColor);
  assert.equal(unpackShareDocument(plain).site!.gutterColor, undefined);
  assert.ok(plain.length < packShareDocument(project).length);
});

test('room boundaries travel in the link', () => {
  const project = readPlan('public/projects/studio-demo.json');
  const [x, z] = project.levels[0].rooms[0].label!;
  project.levels[0].roomBoundaries = [{ id: 'b', start: [x, z], end: [x + 0.5, z] }];
  const linked = validateProject(unpackShareDocument(packShareDocument(project)));
  assert.equal(linked.levels[0].roomBoundaries?.length, 1);
  const [boundary] = linked.levels[0].roomBoundaries!;
  assert.ok(Math.abs(boundary.start[0] - x) < 1e-3 && Math.abs(boundary.end[0] - x - 0.5) < 1e-3);
});

test('flues survive share links on multi-level projects with custom level ids', async () => {
  const base = emptyHouse('two-level-flue');
  const ground = {
    ...addWallChain(
      base.levels[0],
      [
        [0, 0],
        [10, 0],
        [10, 8],
        [0, 8],
      ],
      true,
      0.2,
    ),
    id: 'rdc',
    name: 'Rez-de-chaussée',
    elevation: 0,
  };
  const upper = {
    ...addWallChain(
      base.levels[0],
      [
        [0, 0],
        [10, 0],
        [10, 8],
        [0, 8],
      ],
      true,
      0.2,
    ),
    id: 'etage',
    name: 'Étage',
    elevation: 2.8,
  };
  upper.walls = upper.walls.map((wall, index) => ({ ...wall, id: `etage-w-${index}` }));
  upper.rooms = upper.rooms.map((room, index) => ({ ...room, id: `etage-r-${index}` }));
  let project: HouseProject = { ...base, levels: [ground, upper] };
  project = placeFlue(project, 'rdc', [3, 4], 'flue-rdc');
  project = placeFlue(project, 'etage', [7, 4], 'flue-etage');
  validateProject(project);

  const hash = await encodeShareLinkHash(project as ShareDocument);
  const decoded = await decodeShareLinkHash(hash);
  const validated = validateProject(decoded.document);
  assert.deepEqual(
    validated.flues?.map(({ id, levelId, position }) => ({ id, levelId, position })),
    [
      { id: 'conduit-0', levelId: 'niveau-0', position: [3, 4] },
      { id: 'conduit-1', levelId: 'niveau-1', position: [7, 4] },
    ],
  );
  // Owner opening their own link sees no false divergence despite custom local ids.
  assert.ok(samePackedState(packShareDocument(project as ShareDocument), decoded.packed));
});

test('ordered furniture sections and item sectionId round-trip cleanly with identical bytes', async () => {
  const project = readPlan('public/projects/studio-demo.json');
  const levelId = project.levels[0].id;
  const sections = [
    { id: 'uuid-sec-b', name: 'Coin nuit' },
    { id: 'uuid-sec-a', name: 'Salon' },
    { id: 'uuid-sec-empty', name: 'À prévoir' },
  ];
  const items = validateFurnitureList(
    [
      createFurniture({ id: 'a', kind: 'sofa', sectionId: 'uuid-sec-a' }),
      createFurniture({ id: 'b', kind: 'bed', sectionId: 'uuid-sec-b' }),
      createFurniture({ id: 'c', kind: 'table' }),
    ],
    sections,
  );
  const book = validateVariantBook(
    {
      version: 2,
      activeId: 'initial',
      variants: [
        {
          id: 'initial',
          name: 'Aménagement initial',
          levels: Object.fromEntries(
            project.levels.map((l) => [l.id, l.id === levelId ? items : []]),
          ),
          sections: { [levelId]: sections },
        },
      ],
    },
    project.levels.map((l) => l.id),
  );
  const doc = shareDocument(project, book);
  const hash = await encodeShareLinkHash(doc);
  const decoded = await decodeShareLinkHash(hash);
  const outBook = validateVariantBook(
    decoded.document.furnishing?.variants,
    decoded.document.levels.map((l) => l.id),
  );
  const unpackedLevelId = decoded.document.levels[0].id;
  assert.deepEqual(outBook.variants[0].sections?.[unpackedLevelId], [
    { id: 'section-0', name: 'Coin nuit' },
    { id: 'section-1', name: 'Salon' },
    { id: 'section-2', name: 'À prévoir' },
  ]);
  assert.deepEqual(
    outBook.variants[0].levels[unpackedLevelId].map((item) => item.sectionId),
    ['section-1', 'section-0', undefined],
  );
  assert.ok(samePackedState(packShareDocument(doc), decoded.packed));
  assert.ok(samePackedState(packShareDocument(decoded.document), decoded.packed));

  const badDoc = structuredClone(doc);
  badDoc.furnishing!.variants.variants[0].levels[levelId][0].sectionId = 'dangling';
  assert.throws(() => packShareDocument(badDoc), LinkPackError);
});

test('every parametric category round-trips its params through #p3:, on a full level', async () => {
  const project = readPlan(PLANS[0]);
  const levelId = project.levels[0].id;
  const items = validateFurnitureList([
    createFurniture({ kind: 'sofa' }),
    createFurniture({
      kind: 'sofa',
      width: 3,
      depth: 3,
      params: { shape: 'chaise', side: 'right', seatDepth: 0.7, returnWidth: 0.8 },
    }),
    createFurniture({ kind: 'dressing' }),
    createFurniture({
      kind: 'dressing',
      params: {
        runDepth: 0.5,
        runs: [{ length: 2.1, turn: 'right' }, { length: 1.7 }],
        bays: [
          {
            run: 0,
            offset: 0.8,
            width: 0.6,
            open: true,
            shelfDepth: 0.3,
            shelves: [0.4, 0.7],
            rails: [],
            drawers: [],
          },
          {
            run: 1,
            offset: 0.6,
            width: 0.9,
            shelves: [2.1],
            rails: [2, 1.05],
            drawers: [{ bottom: 0.1, height: 0.2 }],
          },
        ],
      },
    }),
    createFurniture({ kind: 'kitchen' }),
    createFurniture({ kind: 'shower' }),
    createFurniture({ kind: 'tv', params: { diagonalInches: 65 } }),
    createFurniture({ kind: 'wall-plate', params: { posts: ['socket', 'rj45', 'shutter'] } }),
    ...Array.from({ length: MAX_FURNITURE - 8 }, () => createFurniture({ kind: 'table' })),
  ]);
  assert.equal(items.length, MAX_FURNITURE);
  const book = validateVariantBook(
    {
      version: 2,
      activeId: 'initial',
      variants: [{ id: 'initial', name: 'Initial', levels: { [levelId]: items } }],
    },
    project.levels.map((level) => level.id),
  );
  const decoded = await decodeShareLinkHash(
    await encodeShareLinkHash(shareDocument(project, book)),
  );
  const back = validateFurnitureList(
    Object.values(decoded.document.furnishing!.variants.variants[0].levels)[0],
  );
  assert.deepEqual(
    back.map((item) => item.params),
    items.map((item) => item.params),
  );
});

test('a share link keeps what each post operates, and drops links to deleted targets', async () => {
  const project = readPlan(PLANS[0]);
  const level = project.levels[0];
  const wall = level.walls.find((candidate) => candidate.openings?.length)!;
  const plate = (targets?: string[][]) =>
    createFurniture({ kind: 'wall-plate', params: { posts: ['shutter', 'shutter'], targets } });
  const book = (...items: ReturnType<typeof plate>[]) =>
    validateVariantBook(
      {
        version: 2,
        activeId: 'initial',
        variants: [{ id: 'initial', name: 'Initial', levels: { [level.id]: items } }],
      },
      project.levels.map(({ id }) => id),
    );
  const pack = (...items: ReturnType<typeof plate>[]) =>
    packShareDocument(shareDocument(project, book(...items)));
  const document = unpackShareDocument(
    pack(plate(), plate([['gone'], [wall.openings![0].id, 'gone']])),
  );
  const back = document.furnishing!.variants.variants[0].levels[document.levels[0].id];
  const opening = document.levels[0].walls[level.walls.indexOf(wall)].openings![0];
  assert.deepEqual(back[0].params, { posts: ['shutter', 'shutter'] });
  assert.deepEqual(back[1].params, {
    posts: ['shutter', 'shutter'],
    targets: [[], [opening.id]],
  });
  assert.deepEqual(packShareDocument(document), pack(plate(), plate([[], [wall.openings![0].id]])));
  const lamp = level.lights.at(-1)!;
  const lit = unpackShareDocument(
    pack(
      createFurniture({
        kind: 'wall-plate',
        params: { posts: ['switch'], targets: [['gone', lamp.id, 'applique']] },
      }),
      createFurniture({ kind: 'wall-light', id: 'applique' }),
    ),
  );
  const pieces = lit.furnishing!.variants.variants[0].levels[lit.levels[0].id];
  assert.deepEqual(pieces[0].params, {
    posts: ['switch'],
    targets: [[lit.levels[0].lights.at(-1)!.id, pieces[1].id]],
  });
  assert.deepEqual(pack(plate([['gone'], []])), pack(plate()), 'no link left: the same bytes');
});
