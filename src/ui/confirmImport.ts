import { escapeHtml } from './format';
import { dialogActionsClass, dialogActionsStartClass } from './dialogLayout';
import { modalDialog } from './modalDialog';

export function confirmImportReplacement(
  projectName: string,
  onDialogState: (open: boolean) => void,
  onExport?: () => void,
): Promise<boolean> {
  return modalDialog<boolean>({
    labelledBy: 'replace-project-title',
    onDialogState,
    onOpen: (dialog) =>
      dialog.querySelector('[data-export]')?.addEventListener('click', () => onExport?.()),
    onClose: (dialog) => dialog.returnValue === 'replace',
    html: `<h2 id="replace-project-title">Remplacer « ${escapeHtml(projectName)} » ?</h2>
    <p>Ce fichier porte le même identifiant qu’un projet déjà disponible. Il remplacera ce projet en entier : tous ses sous-projets, avec leurs plans, leurs meubles et leurs finitions. Gardez un export de la version actuelle avant de continuer.</p>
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
    }<button type="submit" value="cancel" class="btn text-button" data-variant="outline" autofocus>Annuler</button><button type="submit" value="replace" class="btn danger-button" data-variant="destructive">Remplacer le projet</button></form>`,
  });
}
