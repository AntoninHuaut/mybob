import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { createMaterials } from '../src/scene/materials';
import { PAINT_OFFSET } from '../src/scene/wallPaint';

/** Share of a 10 m wall showing blue paint, seen `distance` away and `angle` degrees off square. */
export async function paintShare(
  view: { distance: number; angle: number },
  /** Red board covering the wall this far off the plaster; none leaves the paint bare. */
  boardFace?: number,
) {
  const canvas = document.createElement('canvas');
  // The rows of a tablet's visit at 67 %.
  canvas.width = 640;
  canvas.height = 466;
  const engine = new Engine(canvas, false, { preserveDrawingBuffer: true, stencil: true });
  try {
    const scene = new Scene(engine);
    scene.clearColor.set(0, 0, 0, 1);
    new HemisphericLight('light', new Vector3(0, 1, -1), scene);
    const angle = (view.angle * Math.PI) / 180;
    const eye = new FreeCamera(
      'eye',
      new Vector3(-Math.sin(angle) * view.distance, 0, -Math.cos(angle) * view.distance),
      scene,
    );
    eye.setTarget(Vector3.Zero());
    // The visit's lens and depth range (`createWalkCamera`).
    eye.fov = (80 * Math.PI) / 180;
    eye.minZ = 0.04;
    eye.maxZ = 300;
    const face = (off: number, material: StandardMaterial | ReturnType<typeof paint>) => {
      const mesh = CreatePlane('face', { size: 10 }, scene);
      mesh.position.z = -off;
      mesh.material = material;
    };
    const red = (name: string) => {
      const material = new StandardMaterial(name, scene);
      material.disableLighting = true;
      material.emissiveColor = Color3.Red();
      return material;
    };
    const { paint } = createMaterials(scene);
    face(0, red('plaster'));
    face(PAINT_OFFSET, paint('#0000ff'));
    if (boardFace !== undefined) face(boardFace, red('board'));
    await scene.whenReadyAsync();
    scene.render();
    const pixels = new Uint8Array(
      (await engine.readPixels(0, 0, canvas.width, canvas.height)).buffer,
    );
    let blue = 0;
    let other = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 2] > pixels[i]) blue++;
      else if (pixels[i] > 0) other++;
    }
    return blue / (blue + other);
  } finally {
    engine.dispose();
  }
}
