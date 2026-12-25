import assert from 'node:assert/strict';
import test from 'node:test';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { FurnitureLayer } from '../src/furniture/layer';
import { createFurniture } from '../src/furniture/model';
import { createClearGlass } from '../src/scene/materials';
import type { Level } from '../src/model/types';

const level: Level = {
  id: 'l',
  name: 'L',
  elevation: 0,
  ceilingHeight: 2.5,
  outline: [],
  walls: [],
  rooms: [],
  lights: [],
  spawn: { position: [1, 1], yaw: 0 },
};

test('window panes and shower screens leave the occlusion to what is behind them', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const layer = new FurnitureLayer(scene, level);
  try {
    layer.setItems([createFurniture({ kind: 'shower', id: 's', position: [2, 2] })]);
    const screen = scene.materials.find(({ alpha, name }) => alpha === 0.32 && /glass/.test(name));
    assert.equal(screen?.isPrePassCapable, false);
    assert.equal(createClearGlass(scene).isPrePassCapable, false);
  } finally {
    layer.dispose();
    scene.dispose();
    engine.dispose();
  }
});
