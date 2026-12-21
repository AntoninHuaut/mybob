import { exteriorMapData } from './exteriorMaps';
import { finishMapData } from './finishMaps';
import { furnitureMapData, surfaceMapData, type SurfaceMapData } from './surfaceMaps';
import type { MapJob } from './surfaceMapsInWorker';

const scope = self as unknown as {
  onmessage: (event: MessageEvent<MapJob>) => void;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

// The same generators as the main thread: the pixels are identical, only the thread changes.
scope.onmessage = ({ data: job }) => {
  const maps =
    job === 'surface'
      ? surfaceMapData()
      : job === 'furniture'
        ? furnitureMapData()
        : job === 'exterior'
          ? exteriorMapData()
          : finishMapData(job);
  // Cloned, not transferred: the detail maps stay cached here for the lane's next finish.
  const own = Object.entries(maps as unknown as Record<string, SurfaceMapData>)
    .filter(([name, map]) => name !== 'detail' && map?.data)
    .map(([, map]) => map.data.buffer);
  scope.postMessage(maps, own);
};
