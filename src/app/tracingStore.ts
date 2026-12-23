import type { TracingFrame } from '../model/tracing';

/** The picture of a level's plan, as kept in this browser: never in the project, a link or an export. */
export interface StoredTracing {
  image: Blob;
  frame: TracingFrame;
  /** 0 to 1. */
  opacity: number;
}

const STORE = 'tracings';
const keyOf = (projectId: string, levelId: string) => [projectId, levelId];

// IndexedDB: a scanned page would fill the few megabytes `localStorage` shares with the projects.
async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('mybob-tracings', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export const loadTracing = (projectId: string, levelId: string) =>
  run<StoredTracing | undefined>('readonly', (store) => store.get(keyOf(projectId, levelId)));

export const saveTracing = (projectId: string, levelId: string, tracing: StoredTracing) =>
  run('readwrite', (store) => store.put(tracing, keyOf(projectId, levelId)));

export const deleteTracing = (projectId: string, levelId: string) =>
  run('readwrite', (store) => store.delete(keyOf(projectId, levelId)));

/** A deleted project takes the pictures of all its levels with it. */
export const deleteProjectTracings = (projectId: string) =>
  run('readwrite', (store) => store.delete(IDBKeyRange.bound([projectId], [projectId, []])));
