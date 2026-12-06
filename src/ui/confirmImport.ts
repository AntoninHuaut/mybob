import { escapeHtml } from './format';
import { dialogActionsClass, dialogActionsStartClass } from './dialogLayout';

export function confirmImportReplacement(
  projectName: string,
  onDialogState: (open: boolean) => void,
  onExport?: () => void,
): Promise<boolean> {
  const dialog = document.createElement('dialog');
  dialog.setAttribute('aria-labelledby', 'replace-project-title');
  dialog.innerHTML = `<h2 id="replace-project-title">Remplacer « ${escapeHtml(projectName)} » ?</h2>
    <p>Ce fichier porte le même identifiant qu’un projet déjà disponible. Il remplacera son modèle et, si le fichier en contient, les meubles des niveaux concernés. Gardez un export de la version actuelle avant de continuer.</p>
    ${
      onExport
        ? ''
        : '<p>Pour exporter la version actuelle, annulez puis sélectionnez ce projet.</p>'
    }<form method="dialog" class="${dialogActionsClass}">${
      onExport
        ? '<button type="button" data-export class="btn text-button ' +
          dialogActionsStartClass +
          '" data-variant="ghost">Exporter la version actuelle</button>'
        : ''
    }<button type="submit" value="cancel" class="btn text-button" data-variant="outline" autofocus>Annuler</button><button type="submit" value="replace" class="btn danger-button" data-variant="destructive">Remplacer le projet</button></form>`;
  document.body.append(dialog);
  dialog.querySelector('[data-export]')?.addEventListener('click', () => onExport?.());
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        const accepted = dialog.returnValue === 'replace';
        dialog.remove();
        onDialogState(false);
        resolve(accepted);
      },
      { once: true },
    );
    dialog.showModal();
    onDialogState(true);
  });
}
