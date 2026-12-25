import assert from 'node:assert/strict';
import { paramsFor } from '../src/furniture/model';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fabricMapData } from '../src/scene/surfaceMaps';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Ray } from '@babylonjs/core/Culling/ray';
import { PointerEventTypes, PointerInfo } from '@babylonjs/core/Events/pointerEvents';
import { PickingInfo } from '@babylonjs/core/Collisions/pickingInfo';
import {
  FurnitureLayer,
  furnitureRevision,
  furnitureObstaclesRevision,
} from '../src/furniture/layer';
import { CONTACT_ALPHA_WITHOUT_AO, CONTACT_ALPHA_WITH_AO } from '../src/furniture/contactShadow';
import { furnitureViewState } from '../src/furniture/viewState';
import { createFurniture, validateFurnitureList, type FurnitureItem } from '../src/furniture/model';
import { placementLevel } from '../src/furniture/placement';
import type { HouseProject, Level } from '../src/model/types';

const level: Level = {
  id: 'test',
  name: 'Test',
  elevation: 2,
  ceilingHeight: 2.5,
  outline: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
  walls: [{ id: 'wall', start: [0, 0], end: [10, 0], thickness: 0.2 }],
  rooms: [
    {
      id: 'lower',
      name: 'Lower',
      kind: 'garage',
      polygon: [
        [0, 0],
        [5, 0],
        [5, 5],
        [0, 5],
      ],
      label: [2, 2],
      viewpoint: [2, 2],
      floorOffset: -0.12,
    },
  ],
  lights: [],
  spawn: { position: [6, 6], yaw: 0 },
};
const item = (kind: FurnitureItem['kind'] = 'sofa'): FurnitureItem =>
  ({
    id: 'f',
    name: 'Furniture',
    kind,
    width: 2,
    depth: 1,
    height: 0.9,
    position: [2, 2],
    rotation: 0,
    locked: false,
    color: '#aabbcc',
    ...(kind === 'shower' ? { params: { tray: 0.06, panels: ['left'] } } : {}),
  }) as FurnitureItem;
function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  const layer = new FurnitureLayer(scene, level);
  return {
    engine,
    scene,
    layer,
    cleanup: () => {
      layer.dispose();
      scene.dispose();
      engine.dispose();
    },
  };
}

test('parts merge by material and shared materials survive until their last owner is removed', () => {
  const { scene, layer, cleanup } = setup();
  const a = item('table'),
    b = { ...item('table'), id: 'second', position: [7, 7] as [number, number] };
  layer.setItems([a, b]);
  const parts = scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture');
  assert.equal(parts.length, 4);
  assert.equal(scene.materials.length, 3);
  const shared = parts[0].material!;
  layer.setItems([b]);
  assert.ok(scene.materials.includes(shared));
  assert.equal(scene.meshes.length, 3);
  layer.setItems([]);
  assert.equal(scene.materials.length, 0);
  cleanup();
});

test('all parametric furniture stays inside its real dimensions and follows finished floor', () => {
  const { scene, layer, cleanup } = setup();
  const kinds: FurnitureItem['kind'][] = [
    'sofa',
    'table',
    'chair',
    'bed',
    'wardrobe',
    'desk',
    'cabinet',
    'custom',
    'tv-stand',
    'tv',
    'coffee-table',
    'bookcase',
    'ottoman',
    'side-table',
  ];
  for (const kind of kinds) {
    layer.setItems([item(kind)]);
    const parts = scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture');
    assert.ok(parts.length > 0);
    for (const part of parts) {
      part.computeWorldMatrix(true);
      const box = part.getBoundingInfo().boundingBox;
      assert.ok(box.minimumWorld.x >= 1 - 1e-6 && box.maximumWorld.x <= 3 + 1e-6, kind);
      assert.ok(box.minimumWorld.z >= 1.5 - 1e-6 && box.maximumWorld.z <= 2.5 + 1e-6, kind);
      assert.ok(box.minimumWorld.y >= 1.88 - 1e-6 && box.maximumWorld.y <= 2.78 + 1e-6, kind);
      assert.equal(part.checkCollisions, true);
      assert.equal(part.metadata.id, 'f');
    }
  }
  layer.setItems([{ ...item(), position: [6, 6], rotation: Math.PI / 2 }]);
  const root = scene.getTransformNodeByName('furniture:f')!;
  assert.equal(root.position.y, 2);
  assert.equal(root.rotation.y, Math.PI / 2);
  cleanup();
});

test('overlays are non-pickable, do not allocate a canvas headlessly, and dispose fully', () => {
  const { scene, layer, cleanup } = setup();
  layer.setItems([
    {
      ...item(),
      clearances: { front: 0.8, back: 0.1, left: 0.2, right: 0.2 },
      opening: { kind: 'hinged', reach: 0.6 },
    },
  ]);
  layer.select('f');
  layer.setOverlays({ distances: true, clearances: true, openings: true });
  assert.ok(scene.getMeshByName('furniture:clearance'));
  assert.ok(scene.getMeshByName('furniture:opening'));
  assert.ok(scene.meshes.some((mesh) => mesh.metadata?.measurementKind === 'gap'));
  assert.equal(scene.getMeshByName('furniture:width'), null);
  assert.ok(
    scene.meshes
      .filter((mesh) => mesh.metadata?.kind === 'furniture-overlay')
      .every((mesh) => !mesh.isPickable),
  );
  const count = scene.materials.length;
  for (let i = 0; i < 5; i++) layer.setItems([item()]);
  assert.ok(scene.materials.length <= count);
  layer.setView({ mode: 'walk', interactive: false });
  assert.equal(scene.getMeshByName('furniture:selection'), null);
  layer.dispose();
  assert.equal(scene.meshes.length, 0);
  assert.equal(scene.transformNodes.length, 0);
  assert.equal(scene.materials.length, 0);
  cleanup();
});

test('a layer at rest hides its pieces and answers nothing, then wakes without building them again', () => {
  const { scene, layer, cleanup } = setup();
  const lamps: number[] = [];
  const selected: (string | undefined)[] = [];
  layer.onLamps = (now) => lamps.push(now.length);
  layer.onSelect = (id) => selected.push(id);
  layer.setItems([item()]);
  layer.setOverlays({ distances: true, clearances: true, openings: true });
  layer.select('f');
  const pieces = scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture');
  const press = () =>
    scene.onPointerObservable.notifyObservers(
      new PointerInfo(
        PointerEventTypes.POINTERDOWN,
        { button: 0, shiftKey: false } as PointerEvent,
        new PickingInfo(),
      ),
    );
  layer.setWaiting({ ...item(), id: 'waiting' });
  const ghosts = () =>
    scene.transformNodes.filter((node) => node.name.startsWith('furniture-ghost'));
  assert.ok(ghosts().length);
  layer.rest();
  assert.equal(ghosts().length, 0, 'a piece being placed does not stay behind');
  press();
  assert.deepEqual(selected, []);
  assert.equal(lamps.at(-1), 0);
  assert.ok(pieces.every((mesh) => !mesh.isEnabled()));
  assert.ok(!scene.meshes.some((mesh) => mesh.metadata?.kind === 'furniture-overlay'));

  layer.wake(level);
  layer.setItems([item()]);
  press();
  assert.deepEqual(selected, [undefined]);
  assert.ok(pieces.every((mesh) => mesh.isEnabled() && !mesh.isDisposed()));
  assert.equal(
    scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture').length,
    pieces.length,
  );
  cleanup();
});

test('Vue 3D draws still pieces of one material together and takes them apart for an edit', (t) => {
  const { scene, layer, cleanup } = setup();
  // The null engine never links a PBR shader.
  let linked = false;
  t.mock.method(Mesh.prototype, 'isReady', () => linked);
  let later = 0;
  const clock = performance.now.bind(performance);
  t.mock.method(performance, 'now', () => clock() + later);
  try {
    new UniversalCamera('camera', new Vector3(0, 5, 0), scene);
    const twin = { ...item(), id: 'g', position: [6, 7] as [number, number] };
    const batches = () =>
      scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture-batch' && mesh.isEnabled());
    const undrawn = () =>
      scene.meshes.filter(
        (mesh) => mesh.metadata?.kind.startsWith('furniture') && mesh.layerMask === 0,
      );
    const draw = () => scene.onBeforeRenderObservable.notifyObservers(scene);
    layer.setItems([item(), twin]);
    draw();
    assert.deepEqual(
      [batches().length, undrawn().length],
      [0, 0],
      'no piece leaves before its batch',
    );
    linked = true;
    draw();
    assert.ok(batches().length > 1);
    assert.ok(batches().every((mesh) => !mesh.isPickable && !mesh.checkCollisions));
    assert.ok(
      undrawn().every((mesh) => mesh.visibility === 1),
      'the shadow map leaves out see-through pieces',
    );
    assert.ok(undrawn().some((mesh) => mesh.isPickable && mesh.metadata.id === 'g'));

    layer.setItems([item(), { ...twin, position: [6, 6] }]);
    draw();
    assert.deepEqual(
      [batches().length, undrawn().length],
      [0, 0],
      'an edit may be followed by more',
    );
    later = 400;
    draw();
    assert.ok(batches().length > 1);

    layer.setView({ mode: 'walk', interactive: false });
    draw();
    assert.deepEqual([batches().length, undrawn().length], [0, 0]);
  } finally {
    cleanup();
  }
});

test('clicking outside furniture clears the selected footprint without changing furniture', () => {
  const { scene, layer, cleanup } = setup();
  layer.setItems([item()]);
  layer.select('f');
  assert.ok(scene.getMeshByName('furniture:selection'));
  const selected: (string | undefined)[] = [];
  layer.onSelect = (id) => selected.push(id);
  const pick = new PickingInfo();
  scene.onPointerObservable.notifyObservers(
    new PointerInfo(PointerEventTypes.POINTERDOWN, { button: 0 } as PointerEvent, pick),
  );
  assert.equal(scene.getMeshByName('furniture:selection'), null);
  assert.deepEqual(selected, [undefined]);
  assert.ok(scene.meshes.some((mesh) => mesh.metadata?.kind === 'furniture'));
  cleanup();
});

test('drag emits live positions and exactly one final commit, respecting lock and walk mode', () => {
  const { scene, layer, cleanup } = setup();
  scene.activeCamera = new UniversalCamera('test', new Vector3(0, 10, 0), scene);
  let x = 2,
    z = 2;
  scene.createPickingRay = () => new Ray(new Vector3(x, 10, z), new Vector3(0, -1, 0));
  layer.setItems([item()]);
  const pick = new PickingInfo();
  pick.pickedMesh = scene.meshes.find((mesh) => mesh.metadata?.kind === 'furniture')!;
  pick.hit = true;
  const emit = (type: number) =>
    scene.onPointerObservable.notifyObservers(
      new PointerInfo(type, { button: 0 } as PointerEvent, pick),
    );
  const changes: { position: number[]; final: boolean }[] = [];
  const states: boolean[] = [];
  layer.onChange = (items, final) => changes.push({ position: items[0].position, final });
  layer.onDragState = (state) => states.push(state);
  let lampUpdates = 0;
  layer.onLamps = () => lampUpdates++;
  emit(PointerEventTypes.POINTERDOWN);
  const geometryBeforeMove = furnitureRevision(scene);
  const obstaclesBeforeMove = furnitureObstaclesRevision(scene);
  x = 3;
  z = 4;
  emit(PointerEventTypes.POINTERMOVE);
  assert.ok(furnitureRevision(scene) > geometryBeforeMove);
  assert.ok(furnitureObstaclesRevision(scene) > obstaclesBeforeMove);
  const afterMove = furnitureObstaclesRevision(scene);
  scene.onBeforeRenderObservable.notifyObservers(scene);
  assert.equal(
    furnitureObstaclesRevision(scene),
    afterMove,
    'an idle overview frame does not invalidate label obstacles',
  );
  x = 4;
  emit(PointerEventTypes.POINTERMOVE);
  emit(PointerEventTypes.POINTERUP);
  emit(PointerEventTypes.POINTERUP);
  assert.deepEqual(
    changes.map((change) => change.final),
    [false, false, true],
  );
  assert.deepEqual(changes[2].position, [4, 4]);
  assert.deepEqual(states, [true, false]);
  assert.equal(lampUpdates, 0, 'a piece without a lamp leaves the lighting alone');
  layer.setItems([{ ...item(), locked: true }]);
  emit(PointerEventTypes.POINTERDOWN);
  emit(PointerEventTypes.POINTERMOVE);
  emit(PointerEventTypes.POINTERUP);
  layer.setItems([item()]);
  layer.setView({ mode: 'walk', interactive: false });
  emit(PointerEventTypes.POINTERDOWN);
  emit(PointerEventTypes.POINTERMOVE);
  emit(PointerEventTypes.POINTERUP);
  assert.equal(changes.length, 3);
  cleanup();
});

test('drag stops a sofa at a thin wall in plan and overview even after a large pointer jump', () => {
  for (const mode of ['plan', 'overview'] as const) {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    scene.useRightHandedSystem = true;
    const divided: Level = {
      ...level,
      walls: [...level.walls, { id: 'partition', start: [5, 0], end: [5, 10], thickness: 0.07 }],
    };
    const layer = new FurnitureLayer(scene, divided);
    scene.activeCamera = new UniversalCamera('test', new Vector3(0, 10, 0), scene);
    let x = 2;
    scene.createPickingRay = () => new Ray(new Vector3(x, 10, 5), new Vector3(0, -1, 0));
    layer.setItems([{ ...item(), position: [2, 5] }]);
    layer.setView({ mode, interactive: true });
    const pick = new PickingInfo();
    pick.pickedMesh = scene.meshes.find((mesh) => mesh.metadata?.kind === 'furniture')!;
    pick.hit = true;
    const emit = (type: number) =>
      scene.onPointerObservable.notifyObservers(
        new PointerInfo(type, { button: 0 } as PointerEvent, pick),
      );
    const changes: { position: number[]; final: boolean }[] = [];
    layer.onChange = (items, final) => changes.push({ position: items[0].position, final });
    emit(PointerEventTypes.POINTERDOWN);
    x = 8;
    emit(PointerEventTypes.POINTERMOVE);
    assert.ok(changes.length > 0);
    const stopped = changes.at(-1)!.position;
    assert.ok(
      stopped[0] > 3.9 && stopped[0] <= 3.968,
      `${mode}: sofa must touch the partition without crossing it: ${stopped[0]}`,
    );
    for (const mesh of scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture')) {
      mesh.computeWorldMatrix(true);
      assert.ok(mesh.getBoundingInfo().boundingBox.maximumWorld.x <= 4.968);
    }
    emit(PointerEventTypes.POINTERUP);
    assert.equal(changes.filter((change) => change.final).length, 1);
    assert.deepEqual(changes.at(-1)!.position, stopped);
    layer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('double-click on a furniture item requests its editor in plan and overview', () => {
  const { scene, layer, cleanup } = setup();
  layer.setItems([item()]);
  const pick = new PickingInfo();
  pick.pickedMesh = scene.meshes.find((mesh) => mesh.metadata?.kind === 'furniture')!;
  const edited: string[] = [];
  layer.onEdit = (id) => edited.push(id);
  for (const mode of ['plan', 'overview', 'walk'] as const) {
    layer.setView({ mode, interactive: mode !== 'walk' });
    scene.onPointerObservable.notifyObservers(
      new PointerInfo(PointerEventTypes.POINTERDOUBLETAP, { button: 0 } as PointerEvent, pick),
    );
  }
  assert.deepEqual(edited, ['f', 'f']);
  cleanup();
});

test('plan wall cut keeps the tops of tall furniture visible and restores section clipping in 3D', () => {
  const { scene, layer, cleanup } = setup();
  layer.setItems([{ ...item('wardrobe'), height: 2 }]);
  layer.setView({ mode: 'plan', interactive: true });
  for (const mesh of scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture')) {
    const mat = mesh.material!;
    assert.ok(mat.clipPlane);
    assert.ok(mat.clipPlane.signedDistanceTo(new Vector3(2, 4, 2)) < 0);
  }
  layer.setView({ mode: 'overview', interactive: true });
  assert.ok(
    scene.meshes
      .filter((mesh) => mesh.metadata?.kind === 'furniture')
      .every((mesh) => mesh.material!.clipPlane === null),
  );
  cleanup();
});

test('editing restrictions block pointer actions while preserving the actual view clipping', () => {
  const enabled = {
    exterior: false,
    readOnly: false,
    measuring: false,
    pickingDestination: false,
  };
  for (const mode of ['plan', 'overview'] as const) {
    for (const restriction of Object.keys(enabled) as (keyof typeof enabled)[]) {
      const { scene, layer, cleanup } = setup();
      try {
        scene.activeCamera = new UniversalCamera('test', new Vector3(0, 10, 0), scene);
        let x = 2;
        scene.createPickingRay = () => new Ray(new Vector3(x, 10, 2), new Vector3(0, -1, 0));
        layer.setItems([item()]);
        layer.select('f');
        layer.setCirculation(true);
        const pick = new PickingInfo();
        pick.pickedMesh = scene.meshes.find((mesh) => mesh.metadata?.kind === 'furniture')!;
        const actions: string[] = [];
        layer.onSelect = () => actions.push('select');
        layer.onEdit = () => actions.push('edit');
        layer.onChange = () => actions.push('change');
        const emit = (type: number) =>
          scene.onPointerObservable.notifyObservers(
            new PointerInfo(type, { button: 0 } as PointerEvent, pick),
          );
        layer.setView(furnitureViewState({ mode, ...enabled, [restriction]: true }));
        emit(PointerEventTypes.POINTERDOWN);
        x = 3;
        emit(PointerEventTypes.POINTERMOVE);
        emit(PointerEventTypes.POINTERUP);
        emit(PointerEventTypes.POINTERDOUBLETAP);
        assert.deepEqual(actions, [], `${mode}/${restriction}: editing stays disabled`);
        assert.equal(scene.getMeshByName('furniture:selection'), null);
        assert.equal(scene.getTransformNodeByName('furniture:circulation'), null);
        for (const mesh of scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture'))
          assert.equal(Boolean(mesh.material!.clipPlane), mode === 'plan');
        // Rebuilding a mesh must also keep the real mode, independent of permission.
        layer.setItems([{ ...item(), width: 2.1 }]);
        for (const mesh of scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture'))
          assert.equal(Boolean(mesh.material!.clipPlane), mode === 'plan');
        pick.pickedMesh = scene.meshes.find((mesh) => mesh.metadata?.kind === 'furniture')!;
        layer.setView(furnitureViewState({ mode, ...enabled }));
        assert.ok(scene.getMeshByName('furniture:selection'));
        emit(PointerEventTypes.POINTERDOUBLETAP);
        assert.deepEqual(actions, ['edit']);
      } finally {
        cleanup();
      }
    }
  }
});

test('locked furniture ignores the pointer in Vue 3D only, and can still be shown selected', () => {
  for (const mode of ['overview', 'plan'] as const) {
    const { scene, layer, cleanup } = setup();
    try {
      layer.setItems([item()]);
      const pick = new PickingInfo();
      pick.pickedMesh = scene.meshes.find((mesh) => mesh.metadata?.kind === 'furniture')!;
      const actions: string[] = [];
      layer.onSelect = () => actions.push('select');
      layer.onEdit = () => actions.push('edit');
      layer.onDragState = () => actions.push('drag');
      layer.setView(
        furnitureViewState({
          mode,
          exterior: false,
          readOnly: false,
          measuring: false,
          pickingDestination: false,
          pointerLocked: true,
        }),
      );
      for (const type of [PointerEventTypes.POINTERDOWN, PointerEventTypes.POINTERDOUBLETAP])
        scene.onPointerObservable.notifyObservers(
          new PointerInfo(type, { button: 0 } as PointerEvent, pick),
        );
      if (mode === 'overview') assert.deepEqual(actions, []);
      else assert.ok(actions.includes('select') && actions.includes('edit'));
      actions.length = 0;
      layer.choosing = true;
      scene.onPointerObservable.notifyObservers(
        new PointerInfo(PointerEventTypes.POINTERDOWN, { button: 0 } as PointerEvent, pick),
      );
      assert.deepEqual(actions, ['select'], 'choosing several still answers, without a drag');
      layer.select('f');
      assert.ok(scene.getMeshByName('furniture:selection'));
    } finally {
      cleanup();
    }
  }
});

test('contact darkening follows the finished floor and disappears in Plan', () => {
  const { scene, layer, cleanup } = setup();
  const furniture = { ...item(), elevation: 0 };
  layer.setItems([furniture]);
  const contact = scene.getMeshByName('furniture-contact:f')!;
  assert.ok(contact);
  assert.equal(contact.parent?.name, 'furniture:f');
  assert.equal(contact.isPickable, false);
  assert.equal(contact.checkCollisions, false);
  contact.computeWorldMatrix(true);
  assert.ok(Math.abs(contact.getAbsolutePosition().y - 1.882) < 1e-6);
  layer.setView({ mode: 'plan', interactive: true });
  assert.equal(contact.isEnabled(), false);
  layer.setView({ mode: 'walk', interactive: false });
  assert.equal(contact.isEnabled(), true);
  layer.setItems([{ ...furniture, position: [7, 7], rotation: Math.PI / 3 }]);
  assert.equal(scene.getMeshByName('furniture-contact:f'), contact);
  contact.computeWorldMatrix(true);
  assert.ok(Math.abs(contact.getAbsolutePosition().y - 2.002) < 1e-6);
  assert.equal(contact.getAbsolutePosition().x, 7);
  cleanup();
});

test('contact darkening in the garden lies over the terrace, not under its boards', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const square = (from: number, to: number): [number, number][] => [
    [from, from],
    [to, from],
    [to, to],
    [from, to],
  ];
  const ground = { ...level, elevation: 0, outline: square(0, 10) };
  const site: NonNullable<HouseProject['site']> = {
    boundary: square(-20, 30),
    elevation: 0,
    notes: [],
    roofs: [],
    surfaces: [
      { id: 'flat', kind: 'terrace', polygon: square(12, 16) },
      { id: 'raised', kind: 'terrace', polygon: square(18, 22), height: 0.04 },
    ],
  };
  const layer = new FurnitureLayer(scene, placementLevel({ levels: [ground], site }, ground), site);
  const heightAt = (at: number, elevation = 0) => {
    layer.setItems([{ ...item(), elevation, position: [at, at] }]);
    const contact = scene.getMeshByName('furniture-contact:f')!;
    contact.computeWorldMatrix(true);
    return contact.getAbsolutePosition().y;
  };
  try {
    assert.ok(heightAt(14) > 0.012, 'over a terrace level with the ground');
    assert.ok(heightAt(20, 0.04) > 0.04, 'over a raised terrace');
    assert.ok(Math.abs(heightAt(8) - 0.002) < 1e-6, 'indoors, on the floor');
  } finally {
    layer.dispose();
    scene.dispose();
    engine.dispose();
  }
});

test('elevated furniture omits floor contact shadows and toggles cleanly with elevation changes', () => {
  const { scene, layer, cleanup } = setup();
  try {
    const elevated = { ...item('tv'), id: 'mounted-tv', elevation: 0.6 };
    layer.setItems([elevated]);
    assert.equal(scene.getMeshByName('furniture-contact:mounted-tv'), null);
    assert.equal(scene.getMaterialByName('furniture-contact'), null);

    layer.setItems([{ ...elevated, elevation: 0 }]);
    const contact = scene.getMeshByName('furniture-contact:mounted-tv');
    assert.ok(contact);
    assert.ok(scene.getMaterialByName('furniture-contact'));

    layer.setItems([{ ...elevated, elevation: 0.6 }]);
    assert.ok(contact.isDisposed());
    assert.equal(scene.getMeshByName('furniture-contact:mounted-tv'), null);
    assert.equal(scene.getMaterialByName('furniture-contact'), null);

    const shower = {
      ...item('shower'),
      id: 'flush-shower',
      elevation: 0,
      params: {
        tray: 0.005,
        panels: ['right' as const],
        floorFinish: { color: '#e2dccf', length: 0.05, width: 0.05, surface: 'mineral' as const },
      },
    } as FurnitureItem;
    layer.setItems([shower]);
    assert.equal(scene.getMeshByName('furniture-contact:flush-shower'), null);
    const showerFloor = scene.getMeshByName('furniture:flush-shower:shower-floor');
    assert.ok(showerFloor?.material);
    assert.ok(showerFloor.material.zOffsetUnits < 0);
  } finally {
    cleanup();
  }
});

test('contact shadow opacity strengthens when ambient occlusion is disabled and softens when active', () => {
  const { scene, layer, cleanup } = setup();
  try {
    layer.setItems([{ ...item(), elevation: 0 }]);
    const material = scene.getMaterialByName('furniture-contact') as StandardMaterial;
    assert.ok(material);
    assert.equal(material.alpha, CONTACT_ALPHA_WITH_AO);

    layer.setView({ mode: 'overview', interactive: true, occlusionActive: false });
    assert.equal(material.alpha, CONTACT_ALPHA_WITHOUT_AO);
    assert.ok(CONTACT_ALPHA_WITHOUT_AO > CONTACT_ALPHA_WITH_AO);

    layer.setView({ mode: 'overview', interactive: true, occlusionActive: true });
    assert.equal(material.alpha, CONTACT_ALPHA_WITH_AO);
  } finally {
    cleanup();
  }
});

test('Plan draws the pieces as two meshes of symbols, which follow a move and leave with the view', () => {
  const { scene, layer, cleanup } = setup();
  const symbols = () =>
    scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture-plan-symbol');
  const centre = () => {
    const at = symbols()[0].getVerticesData('position')!;
    return (Math.min(at[0], at[3], at[6], at[9]) + Math.max(at[0], at[3], at[6], at[9])) / 2;
  };
  const pieces = () => scene.meshes.filter((mesh) => mesh.metadata?.kind === 'furniture');
  try {
    const bed = item('bed');
    const other = { ...item('sofa'), id: 'g', position: [6, 7] as [number, number] };
    layer.setItems([bed, other]);
    assert.equal(symbols().length, 0);

    layer.setView({ mode: 'plan', interactive: true });
    assert.equal(symbols().length, 2);
    assert.ok(symbols().every((mesh) => !mesh.isPickable && !mesh.checkCollisions));
    assert.ok(pieces().every((mesh) => mesh.layerMask === 0 && mesh.isPickable));

    const kept = symbols();
    layer.setItems([{ ...bed, position: [5, 4], rotation: Math.PI / 2 }, other]);
    assert.deepEqual(symbols(), kept);
    assert.ok(Math.abs(centre() - 5) < 1e-5);
    layer.setItems([other]);
    assert.ok(Math.abs(centre() - 6) < 1e-5);
    assert.equal(symbols().length, 2);

    for (const view of [
      { mode: 'plan', interactive: true, planColors: true },
      { mode: 'overview', interactive: true },
    ] as const) {
      layer.setView({ mode: 'plan', interactive: true });
      layer.setView(view);
      assert.equal(symbols().length, 0);
      assert.equal(scene.getMaterialByName('furniture-plan-symbol-fill'), null);
      assert.ok(pieces().every((mesh) => mesh.layerMask !== 0));
    }
  } finally {
    cleanup();
  }
});

test('furniture has PBR finishes and nondegenerate chamfer triangles inside exact bounds', () => {
  const { scene, layer, cleanup } = setup();
  layer.setItems([item('custom')]);
  const mesh = scene.meshes.find((mesh) => mesh.metadata?.kind === 'furniture')!;
  assert.ok(mesh.material instanceof PBRMaterial);
  assert.equal(mesh.material.roughness, 0.6);
  const normals = mesh.getVerticesData('normal')!;
  assert.ok(normals.some((n) => Math.abs(n) > 0.1 && Math.abs(n) < 0.9));
  const positions = mesh.getVerticesData('position')!,
    indices = mesh.getIndices()!;
  assert.equal(mesh.getTotalVertices(), 96);
  for (let i = 0; i < indices.length; i += 3) {
    const points = Array.from(indices.slice(i, i + 3)).map((index) =>
      Vector3.FromArray(positions, index * 3),
    );
    const cross = Vector3.Cross(points[1].subtract(points[0]), points[2].subtract(points[0]));
    assert.ok(cross.lengthSquared() > 1e-15);
  }
  cleanup();
});

test('straight cushion stays in the seat envelope with a rounded front and bounded triangles', () => {
  const { scene, layer, cleanup } = setup();
  try {
    layer.setItems([{ ...item(), position: [6, 6] }]);
    const seat = scene.meshes.find(
      (m) => m.metadata?.id === 'f' && m.material?.name.endsWith(':fabric'),
    )!;
    seat.computeWorldMatrix(true);
    const bounds = seat.getBoundingInfo().boundingBox;
    assert.ok(bounds.maximumWorld.y - level.elevation <= 0.9 + 1e-6);
    assert.ok(Math.abs(bounds.maximumWorld.z - 6.5) < 0.001);
    assert.ok(bounds.maximumWorld.x - bounds.minimumWorld.x < 1.8, 'cushions sit between the arms');
    assert.ok(seat.getTotalIndices() / 3 <= 1800);
    const ray = new Ray(new Vector3(6.4, level.elevation + 0.5, 8), new Vector3(0, 0, -1));
    const hit = scene.pickWithRay(ray, (m) => m === seat);
    assert.ok(hit?.hit && hit.pickedPoint!.z < 6.49);
  } finally {
    cleanup();
  }
});

test('bright fabric colours retain distinct exact channels and independent ownership', () => {
  const { scene, layer, cleanup } = setup();
  const gain = fabricMapData().albedo.gain!;
  const a = { ...item(), id: 'bright-a', color: '#fefefe' };
  const b = { ...item(), id: 'bright-b', color: '#ffffff' };
  layer.setItems([a, b]);
  const fabric = (id: string) =>
    scene.meshes.find(
      (mesh) => mesh.metadata?.id === id && mesh.material?.name.endsWith(':fabric'),
    )!.material as PBRMaterial;
  const first = fabric(a.id),
    second = fabric(b.id);
  assert.notEqual(first, second);
  assert.deepEqual(
    first.albedoColor.asArray(),
    Color3.FromHexString(a.color).scale(1.13).toLinearSpace(true).scale(gain).asArray(),
  );
  assert.deepEqual(
    second.albedoColor.asArray(),
    Color3.FromHexString(b.color).scale(1.13).toLinearSpace(true).scale(gain).asArray(),
  );
  layer.setItems([b]);
  assert.equal(fabric(b.id), second);
  assert.ok(scene.materials.includes(second));
  assert.deepEqual(
    second.albedoColor.asArray(),
    Color3.FromHexString(b.color).scale(1.13).toLinearSpace(true).scale(gain).asArray(),
  );
  cleanup();
});

test('fabric and wood finishes of different colours share one texture per map until the layer goes', () => {
  const { scene, layer, cleanup } = setup();
  try {
    const a = { ...item(), id: 'sofa-a', color: '#aa0000', surface: 'wood' as const };
    const b = {
      ...item(),
      id: 'sofa-b',
      color: '#00aa00',
      surface: 'wood' as const,
      position: [7, 7] as [number, number],
    };
    layer.setItems([a, b]);
    const material = (id: string, role: string) =>
      scene.meshes.find(
        (mesh) => mesh.metadata?.id === id && mesh.material?.name.endsWith(`:${role}`),
      )!.material as PBRMaterial;
    for (const role of ['fabric', 'finish']) {
      // Identity checks: a failing deep diff of two Babylon objects never finishes printing.
      assert.ok(material(a.id, role) !== material(b.id, role), `${role} materials differ`);
      assert.ok(material(a.id, role).bumpTexture === material(b.id, role).bumpTexture, role);
    }
    assert.ok(material(a.id, 'finish').albedoTexture === material(b.id, 'finish').albedoTexture);
    assert.equal(material(a.id, 'finish').bumpTexture!.level, 0.35);
    const fabric = material(b.id, 'fabric').bumpTexture!;
    assert.equal(fabric.getSize().width, 512);
    assert.ok(fabric.level < 1);
    layer.setItems([b]);
    assert.ok(scene.textures.includes(fabric));
    layer.dispose();
    assert.ok(!scene.textures.includes(fabric));
  } finally {
    cleanup();
  }
});

test('placed furniture keeps frozen world matrices that follow each move', () => {
  const { scene, layer, cleanup } = setup();
  try {
    const parts = () =>
      scene.meshes.filter((mesh) => mesh.parent && mesh.metadata?.kind === 'furniture');
    layer.setItems([item('table')]);
    assert.ok(parts().length > 0);
    for (const mesh of scene.meshes) assert.ok(mesh.isWorldMatrixFrozen, mesh.name);
    const before = parts().map((mesh) => mesh.getAbsolutePosition().x);
    layer.setItems([{ ...item('table'), position: [3, 2] }]);
    for (const mesh of scene.meshes) assert.ok(mesh.isWorldMatrixFrozen, mesh.name);
    parts().forEach((mesh, index) =>
      assert.ok(Math.abs(mesh.getAbsolutePosition().x - before[index] - 1) < 1e-9, mesh.name),
    );
  } finally {
    cleanup();
  }
});

test('Plan glass preserves two-sided rendering, alpha and exact diffuse channels', () => {
  const { scene, layer, cleanup } = setup();
  layer.setItems([item('shower')]);
  const glass = scene.meshes.find((mesh) => mesh.material?.name.endsWith(':glass'))!;
  const physical = glass.material as PBRMaterial;
  layer.setView({ mode: 'plan', interactive: true });
  assert.ok(glass.material instanceof StandardMaterial);
  assert.equal(glass.material.backFaceCulling, false);
  assert.equal(glass.material.alpha, physical.alpha);
  assert.notEqual(glass.material.diffuseColor, physical.albedoColor);
  assert.deepEqual(
    glass.material.diffuseColor.asArray(),
    physical.albedoColor.toGammaSpace(true).asArray(),
  );
  layer.setView({ mode: 'overview', interactive: true });
  assert.equal(glass.material, physical);
  cleanup();
});

test('kitchen renders the two runs, tall column and separate worktop finish within its footprint', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    const kitchen = createFurniture({
      id: 'k',
      kind: 'kitchen',
      position: [5, 5],
      params: {
        runDepth: 0.6,
        runs: [{ length: 3.2, turn: 'right' }, { length: 2.1 }],
        worktopHeight: 0.9,
        worktopColor: '#123456',
        slots: [
          { kind: 'fridge', run: 0, offset: 0, width: 0.6 },
          { kind: 'sink', run: 1, offset: 0.8, width: 0.6 },
        ],
      },
    });
    layer.setItems([kitchen]);
    const meshes = scene.meshes.filter(
      (m) => m.name.startsWith('furniture:k:') && m.getTotalVertices() > 0 && m.isPickable,
    );
    assert.ok(
      meshes.some(
        (m) =>
          m.material instanceof PBRMaterial &&
          m.material.albedoColor.toGammaSpace(true).toHexString() === '#123456',
      ),
    );
    const maxY = Math.max(
      ...meshes.map((m) => {
        m.computeWorldMatrix(true);
        return m.getBoundingInfo().boundingBox.maximumWorld.y;
      }),
    );
    assert.ok(Math.abs(maxY - (level.elevation + 2.2)) < 0.001);
    for (const mesh of meshes) {
      const bounds = mesh.getBoundingInfo().boundingBox;
      assert.ok(bounds.minimumWorld.x >= 5 - 1.6 - 0.001);
      assert.ok(bounds.maximumWorld.x <= 5 + 1.6 + 0.001);
      assert.ok(bounds.minimumWorld.z >= 5 - 1.05 - 0.001);
      assert.ok(bounds.maximumWorld.z <= 5 + 1.05 + 0.001);
    }
  } finally {
    cleanup();
  }
});

test('a continuous recessed kitchen plinth reaches the floor under base units and both columns', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    const kitchen = createFurniture({
      id: 'plinth',
      kind: 'kitchen',
      position: [7, 7],
      params: {
        runDepth: 0.6,
        runs: [{ length: 2.4 }],
        slots: [
          { kind: 'fridge', run: 0, offset: 0, width: 0.6 },
          { kind: 'oven', run: 0, offset: 0.6, width: 0.6 },
        ],
      },
    });
    layer.setItems([kitchen]);
    scene.meshes.forEach((m) => m.computeWorldMatrix(true));
    const frontAt = (x: number, y: number) =>
      scene.pickWithRay(
        new Ray(new Vector3(x, level.elevation + y, 8), new Vector3(0, 0, -1)),
        (m) => m.metadata?.id === 'plinth' && m.isPickable,
      )?.pickedPoint;
    // Probe the fridge, oven and base units, including their boundaries: no gaps
    // or individual feet underneath, and the same straight recess all along.
    for (const x of [6.1, 6.4, 6.7, 7, 7.6, 8.1]) {
      const low = frontAt(x, 0.05),
        body = frontAt(x, 0.2);
      assert.ok(low && body);
      assert.ok(Math.abs(low.z - 7.26) < 0.001);
      // The central 2.5 mm joint exposes the recessed carcass, not the plinth.
      if (x === 7.6) {
        assert.ok(Math.abs(body.z - low.z - 0.028) < 0.001);
        continue;
      }
      assert.ok(body.z - low.z > 0.035 && body.z - low.z < 0.041);
    }
    assert.ok(frontAt(7.6, 0.005), 'plinth must reach the finished floor');
    // The exposed island back is recessed too, rather than flush with its carcass.
    const back = scene.pickWithRay(
      new Ray(new Vector3(7.6, level.elevation + 0.05, 6), new Vector3(0, 0, 1)),
      (m) => m.metadata?.id === 'plinth' && m.isPickable,
    )?.pickedPoint;
    assert.ok(back && Math.abs(back.z - 6.74) < 0.001);
  } finally {
    cleanup();
  }
});

test('the oven front has no cabinet surface at the same depth', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    layer.setItems([
      createFurniture({
        id: 'oven',
        kind: 'kitchen',
        position: [6, 6],
        params: {
          runs: [{ length: 1.8 }],
          slots: [{ kind: 'oven', run: 0, offset: 0.6, width: 0.6 }],
        },
      }),
    ]);
    for (const mesh of scene.meshes) mesh.computeWorldMatrix(true);
    const hits = scene.multiPickWithRay(
      new Ray(new Vector3(6, level.elevation + 1.05, 8), new Vector3(0, 0, -1)),
      (mesh) => mesh.metadata?.id === 'oven' && mesh.isPickable,
    )!;
    const frontHits = hits.filter((hit) => hit.hit).sort((a, b) => a.distance - b.distance);
    assert.ok(frontHits.length >= 2);
    assert.ok(
      frontHits[1].distance - frontHits[0].distance > 0.005,
      `competing front surfaces are ${frontHits[1].distance - frontHits[0].distance} m apart`,
    );
  } finally {
    cleanup();
  }
});

test('sink edges recess a base front and the countertop stays continuous', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    layer.setItems([
      createFurniture({
        id: 'sink',
        kind: 'kitchen',
        position: [5, 5],
        params: {
          runDepth: 0.6,
          worktopHeight: 0.9,
          runs: [{ length: 2 }],
          slots: [{ kind: 'sink', run: 0, offset: 0.6, width: 0.8 }],
        },
      }),
    ]);
    for (const mesh of scene.meshes) mesh.computeWorldMatrix(true);
    const depth = (x: number, y: number) =>
      scene.pickWithRay(
        new Ray(new Vector3(x, level.elevation + y, 8), new Vector3(0, 0, -1)),
        (m) => m.metadata?.id === 'sink' && m.isPickable,
      )!.distance;
    assert.ok(depth(4.6, 0.5) - depth(5, 0.5) > 0.008);
    assert.ok(Math.abs(depth(4.6, 0.88) - depth(5, 0.88)) < 0.001);
  } finally {
    cleanup();
  }
});

test('an optional microwave is visible above the oven without competing cabinet faces', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    for (const microwave of [true, false]) {
      const kitchen = createFurniture({
        id: 'stack',
        kind: 'kitchen',
        position: [6, 6],
        params: {
          runs: [{ length: 1.8 }],
          slots: [{ kind: 'oven', run: 0, offset: 0.6, width: 0.6, microwave }],
        },
      });
      layer.setItems([kitchen]);
      for (const mesh of scene.meshes) mesh.computeWorldMatrix(true);
      const hits = scene
        .multiPickWithRay(
          new Ray(new Vector3(6, level.elevation + 1.55, 8), new Vector3(0, 0, -1)),
          (mesh) => mesh.metadata?.id === 'stack' && mesh.isPickable,
        )!
        .filter((hit) => hit.hit)
        .sort((a, b) => a.distance - b.distance);
      const finish = hits[0].pickedMesh!.material as PBRMaterial;
      assert.equal(
        finish.albedoColor.toGammaSpace(true).toHexString() !== kitchen.color.toUpperCase(),
        microwave,
      );
      if (microwave) assert.ok(hits[1].distance - hits[0].distance > 0.005);
    }
  } finally {
    cleanup();
  }
});

test('identical pieces side by side take different, stable spots on the surface maps', () => {
  const { scene, layer, cleanup } = setup();
  try {
    const panel = (id: string, x: number): FurnitureItem => ({
      ...item('custom'),
      id,
      width: 0.9,
      depth: 0.05,
      height: 0.7,
      position: [x, 2],
      surface: 'wood',
    });
    const uvs = (id: string) =>
      Array.from(scene.meshes.find((mesh) => mesh.metadata?.id === id)!.getVerticesData('uv')!);
    layer.setItems([panel('left', 2), panel('right', 2.9)]);
    const left = uvs('left');
    assert.notDeepEqual(left, uvs('right'), 'neighbours do not repeat the same metre of grain');
    layer.setItems([panel('left', 6)]);
    assert.deepEqual(uvs('left'), left, 'a piece keeps its grain when it moves or is rebuilt');
  } finally {
    cleanup();
  }
});

test('a furniture surface gives its finish grain, relief or gloss, and the worktop its own', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    const finishOf = (id: string) =>
      scene.meshes.find((mesh) => mesh.metadata?.id === id)!.material as PBRMaterial;
    const kitchen = createFurniture({
      id: 'k',
      kind: 'kitchen',
      position: [6, 6],
      surface: 'stone',
      color: '#c6bcb2',
    });
    paramsFor(kitchen, 'kitchen')!.worktopColor = '#8a6a59';
    paramsFor(kitchen, 'kitchen')!.worktopSurface = 'wood';
    layer.setItems([
      createFurniture({ id: 'plain', position: [2, 2] }),
      createFurniture({ id: 'wood', position: [4, 2], surface: 'wood' }),
      createFurniture({ id: 'stone', position: [6, 2], surface: 'stone' }),
      createFurniture({ id: 'gloss', position: [8, 2], surface: 'gloss' }),
      createFurniture({ id: 'mirror', position: [9, 2], surface: 'mirror', color: '#202020' }),
      kitchen,
    ]);
    const plain = finishOf('plain');
    assert.equal(plain.albedoTexture, null);
    assert.equal(plain.bumpTexture, null);
    const wood = finishOf('wood');
    assert.ok(wood.albedoTexture && wood.bumpTexture, 'wood has grain and relief');
    for (const texture of [wood.albedoTexture!, wood.bumpTexture!])
      assert.ok(texture.anisotropicFilteringLevel >= 8, 'grain stays sharp at grazing angles');
    const stone = finishOf('stone');
    assert.ok(stone.bumpTexture, 'stone has relief');
    assert.ok(finishOf('gloss').roughness! < plain.roughness! / 2, 'gloss is shinier');
    assert.equal(finishOf('mirror').metallic, 1);
    assert.ok(finishOf('mirror').albedoColor.r > 0.8, 'a dark mirror still reflects');
    const worktop = scene.materials.find((m) => m.name === 'furniture:k:worktop') as PBRMaterial;
    assert.ok(worktop.albedoTexture, 'the worktop carries its own wood grain');
    assert.notEqual(worktop, stone);
  } finally {
    cleanup();
  }
});

test('a bar stool stands on a dark metal frame with its seat high above the floor', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    const stool = createFurniture({
      id: 'stool',
      kind: 'stool',
      position: [5, 5],
      color: '#36403d',
    });
    layer.setItems([stool]);
    const meshes = scene.meshes.filter((mesh) => mesh.metadata?.id === 'stool');
    const seat = meshes.find((mesh) => mesh.material?.name.endsWith(':upholstery'))!;
    seat.computeWorldMatrix(true);
    const bottom = seat.getBoundingInfo().boundingBox.minimumWorld.y - level.elevation;
    assert.ok(bottom > 0.55, `seat starts ${bottom.toFixed(2)} m above the floor`);
    const frame = meshes.find((mesh) => {
      const color = (mesh.material as PBRMaterial | null)?.albedoColor;
      return color && color.r < 0.1 && color.g < 0.1 && color.b < 0.1;
    });
    assert.ok(frame, 'a near-black metal frame carries the seat');
  } finally {
    cleanup();
  }
});

test('an L kitchen draws its corner square once, so two runs never fight over the same surface', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    const worktopColor = '#123456';
    layer.setItems([
      createFurniture({
        id: 'L',
        kind: 'kitchen',
        position: [5, 5],
        params: {
          runDepth: 0.6,
          runs: [{ length: 2, turn: 'right' }, { length: 1.5 }],
          worktopColor,
        },
      }),
    ]);
    const worktop = scene.meshes.find(
      (mesh) =>
        mesh.metadata?.id === 'L' &&
        (mesh.material as PBRMaterial | null)?.albedoColor?.toGammaSpace(true).toHexString() ===
          '#123456',
    )!;
    worktop.computeWorldMatrix(true);
    const positions = worktop.getVerticesData('position')!;
    const indices = worktop.getIndices()!;
    const top = worktop.getBoundingInfo().boundingBox.maximum.y;
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => indices[i + k] * 3);
      if ([a, b, c].some((v) => Math.abs(positions[v + 1] - top) > 1e-4)) continue;
      const ux = positions[b] - positions[a],
        uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a],
        vz = positions[c + 2] - positions[a + 2];
      area += Math.abs(ux * vz - uz * vx) / 2;
    }
    // 2 × 0.6 + (1.5 − 0.6) × 0.6 = 1.74 m² once; 2.1 m² with the corner drawn twice.
    assert.ok(area > 1.6 && area < 1.76, `worktop top area ${area.toFixed(3)} m²`);
  } finally {
    cleanup();
  }
});

test('kitchen hob and sink sit strictly above the worktop so their top faces never Z-fight', async () => {
  const { createFurniture } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  try {
    const worktopColor = '#123456';
    layer.setItems([
      createFurniture({
        id: 'hob-test',
        kind: 'kitchen',
        position: [5, 5],
        height: 2.1,
        params: {
          runDepth: 0.6,
          worktopHeight: 0.9,
          worktopColor,
          runs: [{ length: 2.4 }],
          slots: [
            { kind: 'hob', run: 0, offset: 0.4, width: 0.6 },
            { kind: 'sink', run: 0, offset: 1.4, width: 0.6 },
          ],
        },
      }),
    ]);
    const worktop = scene.meshes.find(
      (mesh) =>
        mesh.metadata?.id === 'hob-test' &&
        (mesh.material as PBRMaterial | null)?.albedoColor?.toGammaSpace(true).toHexString() ===
          '#123456',
    )!;
    const appliance = scene.meshes.find(
      (mesh) => mesh.metadata?.id === 'hob-test' && mesh.material?.name.endsWith(':appliance'),
    )!;
    for (const mesh of [worktop, appliance]) mesh.computeWorldMatrix(true);
    const worktopTop = worktop.getBoundingInfo().boundingBox.maximumWorld.y;
    const applianceTop = appliance.getBoundingInfo().boundingBox.maximumWorld.y;
    assert.ok(
      applianceTop - worktopTop >= 0.004,
      `expected appliance (${applianceTop}) cleanly above worktop (${worktopTop})`,
    );
  } finally {
    cleanup();
  }
});

test('an L kitchen closes its wall-unit corner without leaving a gap or overlapping a corner column', async () => {
  const { createFurniture, dressingBounds } = await import('../src/furniture/model');
  const { layer, scene, cleanup } = setup();
  const topAreaAt = (
    mesh: import('@babylonjs/core/Meshes/abstractMesh').AbstractMesh,
    y: number,
  ) => {
    const positions = mesh.getVerticesData('position')!;
    const indices = mesh.getIndices()!;
    let area = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => indices[i + k] * 3);
      if ([a, b, c].some((v) => Math.abs(positions[v + 1] - y) > 1e-4)) continue;
      const ux = positions[b] - positions[a],
        uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a],
        vz = positions[c + 2] - positions[a + 2];
      area += Math.abs(ux * vz - uz * vx) / 2;
    }
    return area;
  };
  try {
    const kConfig = {
      runDepth: 0.62,
      worktopHeight: 0.9,
      worktopColor: '#123456',
      runs: [{ length: 2.1, turn: 'right' as const }, { length: 2.35 }],
      wallUnits: { bottom: 1.45, height: 0.7, depth: 0.35 },
      slots: [{ kind: 'fridge' as const, run: 0, offset: 0, width: 0.6 }],
    };
    const kitchen = createFurniture({
      id: 'wall-corner',
      kind: 'kitchen',
      position: [7, 7],
      height: 2.2,
      params: kConfig,
    });
    layer.setItems([kitchen]);
    scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
    const bounds = dressingBounds(kConfig.runDepth, kConfig.runs);
    const probeX = 7 + (2.1 - 0.175) - bounds.centerX;
    const probeZ = 7 + 0.485 - bounds.centerZ;
    const hit = scene.pickWithRay(
      new Ray(new Vector3(probeX, level.elevation + 3, probeZ), new Vector3(0, -1, 0), 10),
      (mesh) => mesh.metadata?.id === 'wall-corner',
    );
    assert.ok(
      hit?.pickedPoint && Math.abs(hit.pickedPoint.y - (level.elevation + 2.15)) < 0.005,
      `expected wall unit at corner gap (got y=${hit?.pickedPoint?.y})`,
    );
    const body = scene.meshes.find(
      (mesh) =>
        mesh.metadata?.id === 'wall-corner' &&
        Math.abs(mesh.getBoundingInfo().boundingBox.maximum.y - 2.2) < 1e-4,
    )!;
    const closedArea = topAreaAt(body, 2.15);
    assert.ok(
      closedArea > 1.17 && closedArea < 1.24,
      `wall-unit top area ${closedArea.toFixed(3)} m²`,
    );

    // When Run 0 ends in a tall column, Run 1 wall units must still stop at runDepth (0.62 m).
    layer.setItems([
      createFurniture({
        id: 'wall-corner-col',
        kind: 'kitchen',
        position: [7, 7],
        height: 2.2,
        params: {
          ...kConfig,
          slots: [{ kind: 'fridge', run: 0, offset: 1.5, width: 0.6 }],
        },
      }),
    ]);
    const colBody = scene.meshes.find(
      (mesh) =>
        mesh.metadata?.id === 'wall-corner-col' &&
        Math.abs(mesh.getBoundingInfo().boundingBox.maximum.y - 2.2) < 1e-4,
    )!;
    const stoppedArea = topAreaAt(colBody, 2.15);
    assert.ok(
      stoppedArea > 1.08 && stoppedArea < 1.13,
      `stopped wall-unit top area ${stoppedArea.toFixed(3)} m²`,
    );
  } finally {
    cleanup();
  }
});

function coplanarOverlapArea(scene: Scene): number {
  type Tri = {
    a: Vector3;
    b: Vector3;
    c: Vector3;
    n: Vector3;
    d: number;
    doubleSided: boolean;
  };
  const tris: Tri[] = [];
  for (const mesh of scene.meshes) {
    if (mesh.metadata?.kind !== 'furniture') continue;
    mesh.computeWorldMatrix(true);
    const pos = mesh.getVerticesData('position');
    const idx = mesh.getIndices();
    if (!pos || !idx) continue;
    const wm = mesh.getWorldMatrix();
    const doubleSided = mesh.material ? !mesh.material.backFaceCulling : false;
    for (let i = 0; i < idx.length; i += 3) {
      const vertex = (k: number) =>
        Vector3.TransformCoordinates(new Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]), wm);
      const a = vertex(idx[i]),
        b = vertex(idx[i + 1]),
        c = vertex(idx[i + 2]);
      const n = Vector3.Cross(b.subtract(a), c.subtract(a));
      const len = n.length();
      if (len < 1e-9) continue;
      n.scaleInPlace(1 / len);
      tris.push({ a, b, c, n, d: Vector3.Dot(n, a), doubleSided });
    }
  }
  const project = (p: Vector3, n: Vector3): [number, number] => {
    const ax = Math.abs(n.x),
      ay = Math.abs(n.y),
      az = Math.abs(n.z);
    if (ax >= ay && ax >= az) return [p.y, p.z];
    if (ay >= ax && ay >= az) return [p.x, p.z];
    return [p.x, p.y];
  };
  const area = (pts: [number, number][]) => {
    let sum = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i],
        [x2, y2] = pts[(i + 1) % pts.length];
      sum += x1 * y2 - x2 * y1;
    }
    return Math.abs(sum) / 2;
  };
  const clip = (subject: [number, number][], cutter: [number, number][]) => {
    let signed = 0;
    for (let i = 0; i < cutter.length; i++) {
      const [x1, y1] = cutter[i],
        [x2, y2] = cutter[(i + 1) % cutter.length];
      signed += x1 * y2 - x2 * y1;
    }
    const ordered = signed >= 0 ? cutter : [...cutter].reverse();
    let out = subject;
    for (let i = 0; i < ordered.length; i++) {
      const [ax, ay] = ordered[i],
        [bx, by] = ordered[(i + 1) % ordered.length];
      const inp = out;
      out = [];
      if (!inp.length) break;
      const inside = ([px, py]: [number, number]) =>
        (bx - ax) * (py - ay) - (by - ay) * (px - ax) >= -1e-9;
      const intersect = (
        [x1, y1]: [number, number],
        [x2, y2]: [number, number],
      ): [number, number] => {
        const dx1 = x2 - x1,
          dy1 = y2 - y1,
          dx2 = bx - ax,
          dy2 = by - ay;
        const denom = dx1 * dy2 - dy1 * dx2;
        if (Math.abs(denom) < 1e-12) return [x1, y1];
        const t = ((ax - x1) * dy2 - (ay - y1) * dx2) / denom;
        return [x1 + t * dx1, y1 + t * dy1];
      };
      let prev = inp[inp.length - 1];
      for (const curr of inp) {
        const currIn = inside(curr),
          prevIn = inside(prev);
        if (currIn) {
          if (!prevIn) out.push(intersect(prev, curr));
          out.push(curr);
        } else if (prevIn) out.push(intersect(prev, curr));
        prev = curr;
      }
    }
    return out;
  };
  let overlap = 0;
  for (let i = 0; i < tris.length; i++) {
    for (let j = i + 1; j < tris.length; j++) {
      const t1 = tris[i],
        t2 = tris[j];
      const dot = Vector3.Dot(t1.n, t2.n);
      const same = dot > 0.999 && Math.abs(t1.d - t2.d) < 5e-4;
      const oppDouble =
        (t1.doubleSided || t2.doubleSided) && dot < -0.999 && Math.abs(t1.d + t2.d) < 5e-4;
      if (!same && !oppDouble) continue;
      const ov = area(
        clip(
          [t1.a, t1.b, t1.c].map((p) => project(p, t1.n)),
          [t2.a, t2.b, t2.c].map((p) => project(p, t1.n)),
        ),
      );
      if (ov > 1e-6) overlap += ov;
    }
  }
  return overlap;
}

test('furniture pieces avoid overlapping coplanar faces across the demo house and multi-panel kinds', async () => {
  const { scene, layer, cleanup } = setup();
  try {
    const raw = JSON.parse(
      await readFile(new URL('../public/projects/studio-demo.json', import.meta.url), 'utf8'),
    );
    const variant = raw.furnishing;
    const strictDemoIds = new Set(['demo-meuble-tv', 'demo-lit', 'demo-douche', 'demo-cuisine']);
    for (const list of Object.values(variant.levels) as unknown[][]) {
      for (const piece of validateFurnitureList(list)) {
        layer.setItems([piece]);
        const area = coplanarOverlapArea(scene);
        const limit = strictDemoIds.has(piece.id) ? 0.001 : 0.002;
        assert.ok(
          area < limit,
          `${piece.id} (${piece.kind}) coplanar overlap ${area.toFixed(4)} m²`,
        );
      }
    }
    const extraPieces = [
      createFurniture({ id: 'bc', kind: 'bookcase', position: [3, 3] }),
      createFurniture({ id: 'dr-1', kind: 'dressing', position: [3, 3] }),
      createFurniture({
        id: 'dr-l',
        kind: 'dressing',
        position: [3, 3],
        params: { runDepth: 0.6, runs: [{ length: 2, turn: 'right' }, { length: 1.5 }] },
      }),
      createFurniture({
        id: 'sh-corner',
        kind: 'shower',
        position: [3, 3],
        params: { panels: ['front', 'right'] },
      }),
      createFurniture({ id: 'wood', kind: 'wood-stove', position: [3, 3] }),
      createFurniture({ id: 'pellet', kind: 'pellet-stove', position: [3, 3] }),
      createFurniture({ id: 'hearth', kind: 'fireplace', position: [3, 3] }),
    ];
    for (const piece of extraPieces) {
      layer.setItems([piece]);
      const area = coplanarOverlapArea(scene);
      assert.ok(area < 0.001, `${piece.id} (${piece.kind}) coplanar overlap ${area.toFixed(4)} m²`);
    }
  } finally {
    cleanup();
  }
});

test('stoves and fireplaces fill their box without leaving it', () => {
  const { scene, layer, cleanup } = setup();
  try {
    for (const kind of ['wood-stove', 'pellet-stove', 'fireplace'] as const)
      for (const [width, depth, height] of [
        [0.55, 0.48, 0.92],
        [0.55, 0.15, 0.92],
        [0.15, 0.48, 0.92],
        [0.55, 0.48, 0.15],
        [5, 1, 5],
      ]) {
        const size = { width, depth, height };
        layer.setItems([createFurniture({ id: 'fire', kind, position: [6, 6], ...size })]);
        const boxes = scene.meshes
          .filter((mesh) => mesh.metadata?.kind === 'furniture' && mesh.metadata.id === 'fire')
          .map((mesh) => {
            mesh.computeWorldMatrix(true);
            return mesh.getBoundingInfo().boundingBox;
          });
        const low = boxes.map((box) => box.minimumWorld).reduce((a, b) => Vector3.Minimize(a, b));
        const high = boxes.map((box) => box.maximumWorld).reduce((a, b) => Vector3.Maximize(a, b));
        const reach = high.subtract(low).asArray();
        [size.width, size.height, size.depth].forEach((length, axis) =>
          assert.ok(Math.abs(reach[axis] - length) < 1e-3, `${kind} ${axis}: ${reach[axis]}`),
        );
        const vertices = scene.meshes.reduce((sum, mesh) => sum + mesh.getTotalVertices(), 0);
        assert.ok(vertices < 5000, `${kind}: ${vertices} vertices`);
      }
  } finally {
    cleanup();
  }
});

test('tv-stand handles sit proud of the doors and stay within the item depth', () => {
  const { scene, layer, cleanup } = setup();
  try {
    layer.setItems([
      createFurniture({
        id: 'tvs',
        kind: 'tv-stand',
        width: 1.5,
        depth: 0.42,
        height: 0.5,
        position: [6, 6],
      }),
    ]);
    scene.meshes.forEach((mesh) => mesh.computeWorldMatrix(true));
    const parts = scene.meshes.filter((m) => m.metadata?.id === 'tvs' && m.isPickable);
    // The handles hang above the feet and below the top, whose boards belong to the body.
    const handleMesh = parts.find((mesh) => {
      const { minimumWorld, maximumWorld } = mesh.getBoundingInfo().boundingBox;
      return minimumWorld.y > level.elevation + 0.15 && maximumWorld.y < level.elevation + 0.47;
    })!;
    assert.ok(handleMesh, 'expected dedicated metal handle mesh');
    const handleBox = handleMesh.getBoundingInfo().boundingBox;
    assert.ok(
      handleBox.maximumWorld.z <= 6 + 0.42 / 2 + 1e-6,
      `handle exceeds item depth: ${handleBox.maximumWorld.z}`,
    );
    assert.ok(
      Math.abs(handleBox.maximumWorld.z - (6 + 0.42 / 2)) < 1e-4,
      `handle front does not reach front face: ${handleBox.maximumWorld.z}`,
    );
    // The upper drawer of the right column, whose bar handle is a centimetre high.
    const ray = [...Array(60).keys()]
      .map((i) => level.elevation + 0.3 + i * 0.003)
      .map((y) => new Ray(new Vector3(6.49, y, 6.5), new Vector3(0, 0, -1), 1))
      .find((probe) => probe.intersectsMesh(handleMesh).hit)!;
    const handleHit = scene.pickWithRay(ray, (mesh) => mesh.metadata?.id === 'tvs');
    assert.equal(handleHit?.pickedMesh?.name, handleMesh.name);
    const doorHit = scene.pickWithRay(
      ray,
      (mesh) => mesh.metadata?.id === 'tvs' && mesh !== handleMesh,
    );
    assert.ok(
      handleHit?.pickedPoint &&
        doorHit?.pickedPoint &&
        handleHit.pickedPoint.z - doorHit.pickedPoint.z >= 0.005,
      `expected handle proud of door (handleZ=${handleHit?.pickedPoint?.z}, doorZ=${doorHit?.pickedPoint?.z})`,
    );
  } finally {
    cleanup();
  }
});

test('free kitchen spans balance fronts and protect narrow sink margins', async () => {
  const { baseFrontEdges } = await import('../src/furniture/categories/kitchen/geometry');
  assert.deepEqual(
    baseFrontEdges(0, 2.4, []).map((x) => Math.round(x * 1000)),
    [0, 600, 1200, 1800, 2400],
  );
  assert.deepEqual(baseFrontEdges(0, 2, [{ offset: 0.1, width: 0.9 }]), [0, 1, 1.5, 2]);
  assert.deepEqual(baseFrontEdges(0, 1, [{ offset: 0.2, width: 0.6 }]), [0, 1]);
});
