import bobPortrait from '../assets/brand/bob-portrait.png';
import { icon } from './icons';

/** One entry of the « ⋯ » menu; `attributes` carries what only this action needs. */
const menuItem = (id: string, name: string, label: string, attributes = '') =>
  `<button type="button" role="menuitem" class="header-menu-item" id="${id}" ${attributes}>${icon(name, 16)}<span>${label}</span></button>`;

const menuDivider = '<div class="header-menu-divider" role="separator"></div>';

const viewButton = (view: string, name: string, label: string, current = false) =>
  `<button type="button" data-view="${view}" aria-pressed="${current}">${icon(name, 18)}${label}</button>`;

/**
 * The one bar of every screen: panel, brand, project, level, then the views and « ⋯ ».
 * On a phone held upright its views stand at the bottom of the screen (`style/layout.css`).
 */
export function headerTemplate(): string {
  return `<header class="app-header">
    <button type="button" id="toggle-sidebar" class="bar-button" aria-controls="project-sidebar" aria-expanded="false" aria-label="Afficher les pièces et projets">${icon('menu', 20)}</button>
    <a class="brand" href="#" aria-label="MyBob, revenir à la Vue 3D"><img src="${bobPortrait}" alt="" title="Bonjour, moi c’est Bob. Faisons de la place à vos idées."><span>My<span class="brand-bob">Bob</span></span></a>
    <div class="project-picker">
      <button type="button" id="project-button" class="bar-select" title="Changer de maison ou de sous-projet" aria-haspopup="menu" aria-expanded="false" aria-controls="project-menu"><span class="bar-select-names"><strong id="header-project">Votre espace</strong><small id="header-subproject" hidden></small></span>${icon('down', 13)}</button>
      <div id="project-menu" class="header-popover glass-strong" role="menu" aria-label="Maisons et sous-projets" hidden>
        <p class="header-menu-title">Maisons<span id="project-quota" class="badge" data-variant="secondary"></span></p>
        <div id="project-list" role="group" aria-label="Maisons"></div>
        <div id="subproject-section" hidden>${menuDivider}<p class="header-menu-title">Sous-projets</p><div id="subproject-list" role="group" aria-label="Sous-projets"></div></div>
      </div>
    </div>
    <div class="level-picker">
      <button type="button" id="header-level" class="bar-select" aria-haspopup="menu" aria-expanded="false" aria-controls="header-level-menu" disabled>Rez-de-chaussée</button>${icon('down', 13)}
      <div id="header-level-menu" class="header-popover glass-strong" role="menu" hidden></div>
    </div>
    <span class="bar-space"></span>
    <button hidden type="button" id="backup-projects" aria-haspopup="dialog" class="btn shrink-0 text-[var(--warning)]" data-variant="ghost" data-size="sm"><span class="max-[1050px]:sr-only">À sauvegarder</span><span class="hidden max-[1050px]:inline" aria-hidden="true">⚠</span><span id="backup-count"></span></button>
    <span id="layout-status" class="layout-status" role="status" hidden></span>
    <div class="view-switch" role="group" aria-label="Mode de visualisation">${viewButton('overview', 'cube', 'Vue 3D', true)}${viewButton('plan', 'plan', 'Plan')}${viewButton('walk', 'walk', 'Visite')}<button type="button" id="enter-immersive" aria-pressed="false" title="Visite dans un casque de réalité virtuelle" hidden>${icon('headset', 18)}Casque</button></div>
    <div class="more-picker">
      <button type="button" id="header-more" class="bar-button" title="Plus d’options" aria-label="Plus d’options" aria-haspopup="menu" aria-expanded="false" aria-controls="header-more-menu">${icon('more', 20)}</button>
      <div id="header-more-menu" class="header-popover glass-strong" role="menu" hidden>${[
        menuItem('copy-link', 'copy', 'Copier le lien', 'aria-describedby="share-scope"'),
        `<p id="share-scope" class="header-menu-note">État actuel du projet, tous sous-projets et tous niveaux, avec la localisation solaire si elle est renseignée.</p>`,
        menuDivider,
        menuItem('new-house', 'plus', 'Nouvelle maison'),
        menuItem(
          'import-project',
          'import',
          'Importer un projet',
          'title="Importer un fichier JSON"',
        ),
        menuItem(
          'duplicate-project',
          'copy',
          'Dupliquer le projet',
          'title="Dupliquer ce projet en copie locale modifiable"',
        ),
        menuItem('rename-project', 'edit', 'Renommer le projet', 'disabled'),
        menuItem('remove-project', 'trash', 'Supprimer le projet', 'disabled'),
        menuDivider,
        menuItem('duplicate-subproject', 'copy', 'Dupliquer le sous-projet'),
        menuItem('rename-subproject', 'edit', 'Renommer le sous-projet'),
        menuItem('remove-subproject', 'trash', 'Supprimer le sous-projet'),
        menuDivider,
        menuItem('export-project', 'export', 'Exporter (JSON)'),
        menuItem('export-image', 'image', 'Exporter une image'),
        menuDivider,
        menuItem('help', 'help', 'Aide et commandes'),
        menuItem('menu-source-info', 'info', 'Plans et précision'),
        menuItem('about', 'info', 'À propos'),
      ].join('')}</div>
    </div>
    <input type="file" id="import-file" accept="application/json,.json" hidden/>
  </header>`;
}
