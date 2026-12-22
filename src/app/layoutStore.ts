import { userMessage } from '../errorMessage';
import { LayoutSaveWarning, type LayoutStore } from '../furniture/session';
import { app } from './state';

/** Saves a level's layout into the active variant in localStorage, through the variant session. */
export const variantLayoutStore = (projectId: string, levelId: string): LayoutStore => ({
  save({ items, sections }, transfer) {
    if (app.layoutSession.isStale(projectId)) return 'stale';
    if (app.readOnlyLink) return 'readOnly';
    // An unreadable saved book must be restored by import before editing an empty fallback.
    app.layoutSession.active(projectId);
    try {
      app.layoutSession.save(projectId, levelId, items, sections, transfer);
    } catch (error) {
      throw new LayoutSaveWarning(userMessage(error, 'Sauvegarde indisponible.'));
    }
    return 'ok';
  },
});
