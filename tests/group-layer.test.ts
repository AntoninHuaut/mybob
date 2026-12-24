import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import { PointerEventTypes, PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import { PickingInfo } from '@babylonjs/core/Collisions/pickingInfo';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture, type FurnitureItem } from '../src/furniture/model';
import type { Level } from '../src/model/types';

const level: Level = {
  id: 'test',
  name: 'Test',
  elevation: 0,
  ceilingHeight: 3,
  outline: [
    [0, 0],
    [12, 0],
    [12, 10],
    [0, 10],
  ],
  walls: [],
  rooms: [],
  lights: [],
  spawn: { position: [2, 2], yaw: 0 },
};
const room = (id: string, name: string, x0: number, x1: number): Level['rooms'][number] => ({
  id,
  name,
  kind: 'living',
  polygon: [
    [x0, 0],
    [x1, 0],
    [x1, 10],
    [x0, 10],
  ],
  label: [(x0 + x1) / 2, 5],
  viewpoint: [(x0 + x1) / 2, 5],
});
function setup(items: FurnitureItem[], selectedId: string, withWall = false, withRooms = false) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const building = structuredClone(level);
  if (withWall) building.walls = [{ id: 'partition', start: [6, 0], end: [6, 10], thickness: 0.1 }];
  if (withRooms) building.rooms = [room('ouest', 'Ouest', 0, 5.95), room('est', 'Est', 6.05, 12)];
  const layer = new FurnitureLayer(scene, building);
  layer.setItems(items);
  scene.activeCamera = new UniversalCamera('camera', new Vector3(0, 10, 0), scene);
  const selected = items.find((item) => item.id === selectedId)!;
  let pointer = [...selected.position];
  scene.createPickingRay = () =>
    new Ray(new Vector3(pointer[0], 10, pointer[1]), new Vector3(0, -1, 0));
  const changes: { items: FurnitureItem[]; final: boolean }[] = [];
  const states: boolean[] = [];
  layer.onChange = (items, final) => changes.push({ items, final });
  layer.onDragState = (state) => states.push(state);
  const emit = (type: number, shiftKey = false) => {
    const picked = new PickingInfo();
    picked.hit = true;
    picked.pickedMesh = scene.meshes.find(
      (mesh) => mesh.metadata?.id === selectedId && mesh.metadata.kind === 'furniture',
    )!;
    scene.onPointerObservable.notifyObservers(
      new PointerInfo(type, { button: 0, shiftKey } as PointerEvent, picked),
    );
  };
  return {
    scene,
    layer,
    changes,
    states,
    down: (shiftKey?: boolean) => emit(PointerEventTypes.POINTERDOWN, shiftKey),
    move: (x: number, z: number) => {
      pointer = [x, z];
      emit(PointerEventTypes.POINTERMOVE);
    },
    up: () => emit(PointerEventTypes.POINTERUP),
    cleanup: () => {
      layer.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}
function assembly() {
  return [
    createFurniture({
      id: 'stand',
      kind: 'tv-stand',
      position: [2, 3],
      width: 1.5,
      depth: 0.5,
      groupId: 'tv-set',
    }),
    createFurniture({
      id: 'tv',
      kind: 'tv',
      position: [2, 3],
      width: 1,
      depth: 0.2,
      elevation: 0.6,
      rotation: 0.25,
      groupId: 'tv-set',
    }),
    createFurniture({ id: 'other', kind: 'chair', position: [2, 7] }),
  ];
}

test('dragging either linked member moves the whole assembly with a single final commit', () => {
  for (const selected of ['stand', 'tv']) {
    const initial = assembly();
    const { scene, layer, changes, states, down, move, up, cleanup } = setup(initial, selected);
    layer.select(selected);
    assert.ok(
      scene.getMeshByName(`furniture:group-selection:${selected === 'stand' ? 'tv' : 'stand'}`),
    );
    down();
    move(3, 4);
    move(4, 4);
    up();
    up();
    assert.deepEqual(
      changes.map((change) => change.final),
      [false, false, true],
    );
    assert.deepEqual(states, [true, false]);
    const final = changes.at(-1)!.items;
    for (const id of ['stand', 'tv']) {
      const item = final.find((item) => item.id === id)!;
      assert.deepEqual(item.position, [4, 4]);
      assert.equal(item.rotation, initial.find((member) => member.id === id)!.rotation);
      assert.equal(item.elevation, initial.find((member) => member.id === id)!.elevation);
      assert.equal(scene.getTransformNodeByName(`furniture:${id}`)!.position.x, 4);
    }
    assert.deepEqual(
      final.find((item) => item.id === 'other'),
      initial[2],
    );
    cleanup();
  }
});

test('drag snapping moves a linked assembly atomically and never runs on a selection click', () => {
  const { layer, changes, down, move, up, cleanup } = setup(assembly(), 'stand');
  let snapped = 0;
  layer.snapPlacement = (item) => {
    snapped++;
    return {
      item: {
        ...item,
        position: item.position.map((value) => Math.round(value * 2) / 2) as [number, number],
      },
    };
  };
  down();
  up();
  assert.equal(snapped, 0);
  assert.equal(changes.length, 0);
  down();
  move(3.23, 4.12);
  up();
  assert.equal(snapped, 1);
  assert.equal(changes.filter((change) => change.final).length, 1);
  for (const member of changes.at(-1)!.items.filter((item) => item.groupId === 'tv-set'))
    assert.ok(Math.hypot(member.position[0] - 3, member.position[1] - 4) < 1e-8);
  cleanup();
});

test('a wall hit by the other linked member stops the entire group, including large pointer jumps', () => {
  const items = assembly();
  items[0].position = [2, 3];
  items[1].position = [4, 3];
  items[1].rotation = 0;
  const { changes, down, move, up, cleanup } = setup(items, 'stand', true);
  down();
  move(10, 5);
  up();
  assert.equal(changes.at(-1)?.final, true);
  const final = changes.at(-1)!.items;
  const stand = final.find((item) => item.id === 'stand')!,
    tv = final.find((item) => item.id === 'tv')!;
  assert.ok(tv.position[0] <= 5.452, `TV crossed wall: ${tv.position[0]}`);
  assert.ok(tv.position[0] > 5.4);
  assert.ok(Math.abs(tv.position[0] - stand.position[0] - 2) < 1e-8);
  assert.ok(Math.abs(tv.position[1] - stand.position[1]) < 1e-8);
  assert.ok(Math.abs((stand.position[1] - 3) / 2 - (stand.position[0] - 2) / 8) < 1e-8);
  cleanup();
});

test('any locked member prevents dragging the group and releasing it creates no history entry', () => {
  const items = assembly();
  items[1].locked = true;
  const { changes, states, down, move, up, cleanup } = setup(items, 'stand');
  down();
  move(4, 4);
  up();
  assert.deepEqual(changes, []);
  assert.deepEqual(states, []);
  cleanup();
});

test('locking a linked member during a live drag releases the camera and commits just once', () => {
  const { layer, changes, states, down, move, up, cleanup } = setup(assembly(), 'stand');
  down();
  move(3, 4);
  const current = structuredClone(changes.at(-1)!.items);
  current.find((item) => item.id === 'tv')!.locked = true;
  layer.setItems(current);
  move(4, 4);
  up();
  assert.deepEqual(
    changes.map((change) => change.final),
    [false, true],
  );
  assert.deepEqual(states, [true, false]);
  cleanup();
});

test('a locked group member is named without creating a drag or history entry', () => {
  const items = assembly();
  items[1].name = 'TV du salon';
  items[1].locked = true;
  const { layer, changes, states, down, move, up, cleanup } = setup(items, 'stand');
  const messages: string[] = [];
  layer.onDragBlocked = (reason) => messages.push(reason);
  down();
  move(3, 3);
  move(4, 3);
  up();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /TV du salon.*verrouillé/);
  assert.deepEqual(changes, []);
  assert.deepEqual(states, []);
  cleanup();
});

test('a fully blocked boundary drag reports once per gesture without false history changes', () => {
  const items = assembly();
  items[0].position = [11.25, 3];
  items[1].position = [11.25, 3];
  const { layer, changes, down, move, up, cleanup } = setup(items, 'stand');
  const messages: string[] = [];
  layer.onDragBlocked = (reason) => messages.push(reason);
  down();
  move(12, 3);
  move(13, 3);
  move(14, 3);
  up();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /bâtiment/);
  assert.deepEqual(changes, []);
  down();
  move(15, 3);
  up();
  assert.equal(messages.length, 2);
  assert.deepEqual(changes, []);
  cleanup();
});

test('snapping that holds an intended movement reports once without committing a no-op', () => {
  const { layer, changes, down, move, up, cleanup } = setup(assembly(), 'stand');
  const messages: string[] = [];
  layer.onDragBlocked = (reason) => messages.push(reason);
  layer.snapPlacement = (item) => ({ item: { ...item, position: [2, 3] } });
  down();
  move(2.05, 3);
  move(2.1, 3);
  up();
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Accrochage actif/);
  assert.deepEqual(changes, []);
  cleanup();
});

test('released over the room behind a partition, a piece lands there as one commit', () => {
  const sofa = createFurniture({
    id: 'sofa',
    kind: 'cabinet',
    width: 1,
    depth: 0.5,
    position: [3, 3],
  });
  const { scene, layer, changes, down, move, up, cleanup } = setup([sofa], 'sofa', true, true);
  const dropped: string[] = [];
  const previews: string[] = [];
  layer.onDropPreview = (target) => previews.push(target.name);
  layer.onDroppedInRoom = (target) => dropped.push(target.name);
  down();
  move(4, 3);
  // Pointer behind the partition: the piece waits at the wall, a ghost shows the landing.
  move(8, 3);
  const waiting = changes.at(-1)!.items[0];
  assert.ok(waiting.position[0] < 5.46, `crossed: ${waiting.position}`);
  const ghost = scene.getTransformNodeByName('furniture-ghost:sofa');
  assert.ok(ghost, 'no ghost shown');
  assert.ok(Math.abs(ghost.position.x - 8) < 1e-6);
  assert.ok(ghost.getChildMeshes().every((mesh) => !mesh.isPickable && mesh.visibility < 1));
  up();
  const final = changes.filter((change) => change.final);
  assert.equal(final.length, 1);
  assert.ok(Math.abs(final[0].items[0].position[0] - 8) < 1e-6);
  assert.equal(final[0].items[0].width, 1);
  assert.deepEqual(previews, ['Est']);
  assert.deepEqual(dropped, ['Est']);
  assert.equal(scene.getTransformNodeByName('furniture-ghost:sofa'), null);
  cleanup();
});

test('a pointer back in the reachable room drops the ghost, and an interrupted drag never lands', () => {
  const sofa = createFurniture({
    id: 'sofa',
    kind: 'cabinet',
    width: 1,
    depth: 0.5,
    position: [3, 3],
  });
  const { scene, layer, changes, down, move, up, cleanup } = setup([sofa], 'sofa', true, true);
  down();
  move(8, 3);
  move(4, 3);
  assert.equal(scene.getTransformNodeByName('furniture-ghost:sofa'), null);
  up();
  assert.ok(Math.abs(changes.at(-1)!.items[0].position[0] - 4) < 1e-6);
  down();
  move(8, 4);
  layer.setView({ mode: 'overview', interactive: true }); // an interruption, like a blur or a cancelled pointer
  assert.equal(scene.getTransformNodeByName('furniture-ghost:sofa'), null);
  assert.ok(changes.at(-1)!.items[0].position[0] < 6);
  cleanup();
});

test('Maj + click chooses a piece without dragging it, and chosen pieces are outlined', () => {
  const { scene, layer, changes, down, move, up, cleanup } = setup(assembly(), 'other');
  const asked: unknown[] = [];
  layer.onSelect = (id, more) => asked.push([id, more]);
  down(true);
  move(4, 7);
  up();
  assert.deepEqual(asked, [['other', true]]);
  assert.equal(changes.length, 0);
  layer.choose(['stand', 'other']);
  assert.ok(scene.getMeshByName('furniture:selection'));
  assert.ok(scene.getMeshByName('furniture:group-selection:other'));
  layer.choose([]);
  assert.equal(scene.getMeshByName('furniture:selection'), null);
  cleanup();
});
