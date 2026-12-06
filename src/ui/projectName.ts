import { escapeHtml } from './format';
import { dialogActionsClass, dialogControlClass, dialogFieldLabelClass } from './dialogLayout';

/** Default name when importing a JSON file: its filename stem, or `fallback` when blank. */
export function importDefaultName(filename: string, fallback: string): string {
  const stem = filename
    .trim()
    .replace(/\.json$/i, '')
    .trim();
  return (stem || fallback).slice(0, 120);
}

/** Asks for a project's name, starting from `current`; undefined when cancelled or left empty. */
export function askProjectName(
  title: string,
  current: string,
  confirmLabel: string,
  onDialogState: (open: boolean) => void,
): Promise<string | undefined> {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'project-name-title');
  dialog.innerHTML = `<h2 id="project-name-title">${escapeHtml(title)}</h2><form method="dialog"><label class="${dialogFieldLabelClass}">Nom du projet <input name="name" class="input ${dialogControlClass}" type="text" maxlength="120" required value="${escapeHtml(current)}" autofocus></label><div class="${dialogActionsClass}"><button type="submit" value="cancel" class="btn text-button" data-variant="outline" formnovalidate>Annuler</button><button type="submit" value="confirm" class="btn primary-button">${escapeHtml(confirmLabel)}</button></div></form>`;
  document.body.append(dialog);
  const input = dialog.querySelector('input')!;
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        const name = input.value.trim();
        const accepted = dialog.returnValue === 'confirm' && name !== '';
        dialog.remove();
        onDialogState(false);
        resolve(accepted ? name : undefined);
      },
      { once: true },
    );
    dialog.showModal();
    onDialogState(true);
    input.select();
  });
}
