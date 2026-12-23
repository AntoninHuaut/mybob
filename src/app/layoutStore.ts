import type { LayoutStore } from '../furniture/session';
import { app } from './state';

/** Saves a level's layout in localStorage, through the layout session. */
export const localLayoutStore = (projectId: string, levelId: string): LayoutStore => ({
  save({ items, sections }, transfer) {
    if (app.layoutSession.isStale(projectId)) return 'stale';
    if (app.readOnlyLink) return 'readOnly';
    // An unreadable saved arrangement must be restored by import before editing an empty fallback.
    app.layoutSession.furnishing(projectId);
    app.layoutSession.save(projectId, levelId, items, sections, transfer);
    return 'ok';
  },
});
