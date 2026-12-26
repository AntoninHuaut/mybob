import type { HouseProject } from '../model/types';
import { el, toast } from './dom';
import { promptDuplicateDemo } from './projectLibrary';
import { isImported } from './projectStore';
import { planHistory } from './planHistory';
import { app } from './state';

/*
 * The gate both edit bars — « Modifier le plan » and « Modifier l'extérieur » — open
 * through: only a project of the visitor's own library is editable, a read-only link
 * explains how to adopt it, the demo offers to duplicate it, and entering always lands
 * in Plan mode. Returns false when the caller must stop; `enter` has run otherwise.
 */
export function startEditSession(kind: 'plan' | 'site', enter: () => void): boolean {
  const owned = !app.readOnlyLink && isImported(app.current.id);
  if (!owned) {
    if (app.readOnlyLink)
      toast(
        kind === 'plan'
          ? 'Ajoutez ce projet à vos projets pour modifier son plan.'
          : 'Ajoutez ce projet à vos projets pour modifier son extérieur.',
      );
    else
      promptDuplicateDemo(kind, () => {
        enter();
        app.viewer.setMode('plan');
      });
    return false;
  }
  if (app.viewer.mode !== 'plan') {
    enter();
    app.viewer.setMode('plan');
    return false;
  }
  return true;
}

/** Disables one edit bar's undo/redo pair from its project's history. */
export function syncHistoryButtons(project: HouseProject, bar: 'plan' | 'site') {
  const history = planHistory(project);
  el<HTMLButtonElement>(`#undo-${bar}`).disabled = !history.undo.length;
  el<HTMLButtonElement>(`#redo-${bar}`).disabled = !history.redo.length;
}
