import { escapeHtml } from './format';
import { dialogActionsClass, dialogControlClass, dialogFieldLabelClass } from './dialogLayout';
import { modalDialog } from './modalDialog';

/** Default name when importing a JSON file: prefer the embedded title over transport-generated identifiers. */
export function importDefaultName(filename: string, fallback: string): string {
  const stem = filename
    .trim()
    .replace(/\.json$/i, '')
    .trim();
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const generated = new RegExp('^' + uuid + '(?:-' + uuid + '-json)?$', 'i').test(stem);
  return ((generated && fallback.trim()) || stem || fallback).slice(0, 120);
}

/** Asks for a project's name, starting from `current`; undefined when cancelled or left empty. */
export function askProjectName(
  title: string,
  current: string,
  confirmLabel: string,
  onDialogState: (open: boolean) => void,
  explanation?: string,
): Promise<string | undefined> {
  return modalDialog<string | undefined>({
    labelledBy: 'project-name-title',
    onDialogState,
    onOpen: (dialog) => {
      const input = dialog.querySelector<HTMLInputElement>('input')!;
      dialog
        .querySelector('[value="cancel"]')!
        .addEventListener('click', () => dialog.close('cancel'));
      input.select();
    },
    onClose: (dialog) => {
      const name = dialog.querySelector<HTMLInputElement>('input')!.value.trim();
      return dialog.returnValue === 'confirm' && name !== '' ? name : undefined;
    },
    html: `<h2 id="project-name-title">${escapeHtml(title)}</h2>${explanation ? `<p>${escapeHtml(explanation)}</p>` : ''}<form method="dialog"><label class="${dialogFieldLabelClass}">Nom du projet <input name="name" class="input ${dialogControlClass}" type="text" maxlength="120" required value="${escapeHtml(current)}" autofocus></label><div class="${dialogActionsClass}"><button type="button" value="cancel" class="btn text-button" data-variant="outline" formnovalidate>Annuler</button><button type="submit" value="confirm" class="btn primary-button">${escapeHtml(confirmLabel)}</button></div></form>`,
  });
}
