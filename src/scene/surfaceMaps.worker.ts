import { exteriorMaps } from './exteriorMaps';
import { finishMapData } from './finishMaps';
import { furnitureMaps, surfaceMaps, type SurfaceMapData } from './surfaceMaps';
import { WORKER_STARTED, type MapJob } from './surfaceMapsInWorker';

const scope = self as unknown as {
  onmessage: (event: MessageEvent<MapJob>) => void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

// The same generators as the main thread: the pixels are identical, only the thread changes.
scope.onmessage = ({ data: job }) => {
  scope.postMessage(WORKER_STARTED);
  const maps =
    job === 'surface'
      ? surfaceMaps.get()
      : job === 'furniture'
        ? furnitureMaps.get()
        : job === 'exterior'
          ? exteriorMaps.get()
          : finishMapData(job);
  // Cloned, not transferred: the detail maps stay cached here for the lane's next finish.
  const own = Object.entries(maps as unknown as Record<string, SurfaceMapData>)
    .filter(([name, map]) => name !== 'detail' && map?.data)
    .map(([, map]) => map.data.buffer);
  scope.postMessage(maps, own);
};
