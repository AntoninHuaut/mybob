import { escapeHtml } from './format';
import { dialogActionsClass, dialogControlClass, dialogFieldLabelClass } from './dialogLayout';
import { modalDialog } from './modalDialog';

const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const GENERATED_IMPORT_NAME = new RegExp(
  `^(?:${UUID_PATTERN}(?:-${UUID_PATTERN}-json)?|mybob-[a-z0-9-]+-${UUID_PATTERN})$`,
  'i',
);

/** A project's name as a file name: lower case, without accents. */
const fileStem = (name: string) =>
  name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'maison';

/** `ma-maison-2026-12-22.json`: the project's name and the day, so backups sort and tell apart. */
export function exportFileName(name: string, now = new Date()): string {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  return `${fileStem(name)}-${day}.json`;
}

/** Default name when importing a JSON file: prefer a human title over generated identifiers. */
export function importDefaultName(filename: string, fallback: string): string {
  const stem = filename
    .trim()
    .replace(/\.json$/i, '')
    .trim();
  const embedded = fallback.trim();
  const stemGenerated = GENERATED_IMPORT_NAME.test(stem);
  const embeddedGenerated = GENERATED_IMPORT_NAME.test(embedded);
  // One of our own exports, perhaps downloaded twice (« … (1).json »): the title it holds.
  const exported = stem.replace(/\s*\(\d+\)$/, '').replace(/-\d{4}-\d{2}-\d{2}$/, '');
  if (exported !== stem && embedded && exported === fileStem(embedded))
    return embedded.slice(0, 120);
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
  field = { label: 'Nom du projet', max: 120 },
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
    html: `<h2 id="project-name-title">${escapeHtml(title)}</h2>${explanation ? `<p>${escapeHtml(explanation)}</p>` : ''}<form method="dialog"><label class="${dialogFieldLabelClass}">${escapeHtml(field.label)} <input name="name" class="input ${dialogControlClass}" type="text" maxlength="${field.max}" required value="${escapeHtml(current)}" autofocus></label><div class="${dialogActionsClass}"><button type="button" value="cancel" class="btn text-button" data-variant="outline" formnovalidate>Annuler</button><button type="submit" value="confirm" class="btn primary-button">${escapeHtml(confirmLabel)}</button></div></form>`,
  });
}
