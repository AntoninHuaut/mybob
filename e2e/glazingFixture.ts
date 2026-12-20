import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { createClearGlass } from '../src/scene/materials';

export async function sampleGlass() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const engine = new Engine(canvas, false, { preserveDrawingBuffer: true });
  try {
    const scene = new Scene(engine);
    scene.clearColor.set(180 / 255, 180 / 255, 180 / 255, 1);
    scene.imageProcessingConfiguration.exposure = 1;
    new FreeCamera('eye', new Vector3(0, 0, -3), scene);
    new HemisphericLight('light', new Vector3(0, 1, -1), scene);
    const glass = createClearGlass(scene);
    const panes = [0, 1].map((z) => {
      const mesh = CreatePlane('pane', { size: 5 }, scene);
      mesh.position.z = z;
      mesh.material = glass;
      return mesh;
    });
    async function sample(count: number) {
      panes.forEach((pane, i) => pane.setEnabled(i < count));
      await scene.whenReadyAsync();
      scene.render();
      return Array.from(new Uint8Array((await engine.readPixels(32, 32, 1, 1)).buffer)).slice(0, 3);
    }
    const samples = [];
    for (const metallic of [0.12, 0]) {
      glass.metallic = metallic;
      samples.push({ metallic, bare: await sample(0), one: await sample(1), two: await sample(2) });
    }
    return samples;
  } finally {
    engine.dispose();
  }
}
