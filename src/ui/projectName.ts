import { escapeHtml } from './format';
import { dialogActionsClass, dialogControlClass, dialogFieldLabelClass } from './dialogLayout';
import { modalDialog } from './modalDialog';

const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const GENERATED_IMPORT_NAME = new RegExp(
  `^(?:${UUID_PATTERN}(?:-${UUID_PATTERN}-json)?|mybob-[a-z0-9-]+-${UUID_PATTERN})$`,
  'i',
);

/** Default name when importing a JSON file: prefer a human title over generated identifiers. */
export function importDefaultName(filename: string, fallback: string): string {
  const stem = filename
    .trim()
    .replace(/\.json$/i, '')
    .trim();
  const embedded = fallback.trim();
  const stemGenerated = GENERATED_IMPORT_NAME.test(stem);
  const embeddedGenerated = GENERATED_IMPORT_NAME.test(embedded);
  if (stem && !stemGenerated) return stem.slice(0, 120);
  if (embedded && !embeddedGenerated) return embedded.slice(0, 120);
  if (embeddedGenerated || (stemGenerated && embedded === '' && /^mybob-/i.test(stem)))
    return 'Maison importée';
  return (stem || embedded).slice(0, 120);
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
