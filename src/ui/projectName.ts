import { escapeHtml } from './format';

/** Asks for a project's name, starting from `current`; undefined when cancelled or left empty. */
export function askProjectName(
  title: string,
  current: string,
  confirmLabel: string,
  onDialogState: (open: boolean) => void,
): Promise<string | undefined> {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'project-name-title');
  dialog.innerHTML = `<h2 id="project-name-title">${escapeHtml(title)}</h2><form method="dialog" class="dialog-form"><label>Nom du projet <input name="name" type="text" maxlength="120" required value="${escapeHtml(current)}" autofocus></label><div class="dialog-actions"><button type="submit" value="cancel" class="text-button" formnovalidate>Annuler</button><button type="submit" value="confirm" class="primary-button">${escapeHtml(confirmLabel)}</button></div></form>`;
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
