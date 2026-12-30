import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { FurnitureItem } from '../src/furniture/model';
import { encodeShareLinkHash } from '../src/model/shareLink';
import { splitHouse, type HouseDocument } from '../src/model/subprojects';
import { validateProject } from '../src/model/validate';

test('maison-demo validates with two sub-projects and every electrical control linked on its level', async () => {
  const raw = JSON.parse(
    await readFile(new URL('../public/projects/maison-demo.json', import.meta.url), 'utf8'),
  ) as HouseDocument & {
    subprojects: Array<{
      furnishing?: { levels: Record<string, FurnitureItem[]> };
    }>;
  };
  const { plans } = splitHouse(raw);
  assert.equal(plans.length, 2, 'maison-demo offers two living-room layout variants');

  let switchCount = 0;
  let shutterCount = 0;
  for (const [planIndex, entry] of plans.entries()) {
    const plan = validateProject(entry);
    const furnishing = raw.subprojects[planIndex]?.furnishing;
    assert.equal(plan.levels.length, 2);
    assert.ok(plan.solar, 'solar location and orientation are set');
    assert.ok(plan.site?.shutterColor, 'roller shutters are configured');

    for (const level of plan.levels) {
      const items = furnishing?.levels[level.id] ?? [];
      const lightIds = new Set([
        ...level.lights.map((light) => light.id),
        ...items.filter((piece) => piece.kind === 'wall-light').map((piece) => piece.id),
      ]);
      const shutterOpenings = new Set(
        level.walls.flatMap((wall) =>
          (wall.openings ?? [])
            .filter(
              (opening) =>
                ((opening.kind === 'window' || opening.kind === 'sliding') && !opening.noShutter) ||
                (opening.kind === 'door' && opening.glazed && opening.shutter),
            )
            .map((opening) => opening.id),
        ),
      );

      for (const piece of items) {
        if (piece.kind !== 'wall-plate') continue;
        const { posts, targets } = piece.params;
        assert.ok(posts.length >= 1 && posts.length <= 5, `${piece.id} respects the 5-post limit`);
        posts.forEach((post, index) => {
          const list = targets?.[index] ?? [];
          if (post === 'switch') {
            switchCount++;
            assert.ok(list.length > 0, `${piece.id} switch post ${index} must link to a light`);
            for (const target of list) {
              assert.ok(
                lightIds.has(target),
                `${piece.id} switch target ${target} must exist on ${level.id}`,
              );
            }
          } else if (post === 'shutter') {
            shutterCount++;
            assert.ok(list.length > 0, `${piece.id} shutter post ${index} must link to an opening`);
            for (const target of list) {
              assert.ok(
                shutterOpenings.has(target),
                `${piece.id} shutter target ${target} must exist with a shutter on ${level.id}`,
              );
            }
          }
        });
      }
    }
  }

  assert.ok(switchCount > 0, 'demo includes linked light switches');
  assert.ok(shutterCount > 0, 'demo includes linked roller-shutter controls');

  const hash = await encodeShareLinkHash(raw);
  assert.ok(hash.startsWith('#p4:'));
  assert.ok(hash.length < 8000, `share link stays compact (${hash.length} chars)`);
});
