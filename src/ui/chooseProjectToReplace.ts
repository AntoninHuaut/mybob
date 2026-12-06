import { escapeHtml } from './format';
import {
  dialogActionsClass,
  dialogActionsStartClass,
  dialogControlClass,
  dialogFieldLabelClass,
} from './dialogLayout';

export interface ReplaceCandidate {
  id: string;
  name: string;
}

/**
 * Project limit reached: offers to replace one of them rather than failing.
 * Deletes nothing: returns the chosen identifier, or `null` if the user cancels.
 */
export function chooseProjectToReplace(
  candidates: ReplaceCandidate[],
  limit: number,
  onDialogState: (open: boolean) => void,
  onExport?: (id: string) => void,
): Promise<string | null> {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'choose-replace-title');
  const options = candidates
    .map(
      (candidate) =>
        `<option value="${escapeHtml(candidate.id)}">${escapeHtml(candidate.name)}</option>`,
    )
    .join('');
  const exportButton = onExport
    ? '<button type="button" data-export-candidate class="btn text-button ' +
      dialogActionsStartClass +
      '" data-variant="ghost">Exporter ce projet</button>'
    : '';
  dialog.innerHTML = `<h2 id="choose-replace-title">Limite de ${limit} projets atteinte</h2>
    <p>Pour ajouter ce projet, choisissez celui qu’il remplacera. Le projet choisi et ses aménagements seront supprimés de cet ordinateur, seulement si l’ajout réussit.</p>
    <form method="dialog"><label class="${dialogFieldLabelClass}">Projet à remplacer <select name="replaced" class="select ${dialogControlClass}">${options}</select></label>
    <div class="${dialogActionsClass}">${exportButton}<button type="submit" value="cancel" class="btn text-button" data-variant="outline" autofocus>Annuler</button><button type="submit" value="replace" class="btn danger-button" data-variant="destructive">Remplacer ce projet</button></div></form>`;
  dialog.querySelector('[data-export-candidate]')?.addEventListener('click', () => {
    const id = dialog.querySelector<HTMLSelectElement>('select[name="replaced"]')?.value;
    if (id) onExport?.(id);
  });
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        const chosen =
          dialog.returnValue === 'replace'
            ? (dialog.querySelector<HTMLSelectElement>('select[name="replaced"]')?.value ?? null)
            : null;
        dialog.remove();
        onDialogState(false);
        resolve(chosen || null);
      },
      { once: true },
    );
    dialog.showModal();
    onDialogState(true);
  });
}
