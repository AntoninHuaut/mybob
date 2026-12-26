import { icon } from './icons';

/** A tool: its label is a tooltip in the column and a caption in the phone's sheet. */
const tool = (id: string, name: string, label: string, attributes: string) =>
  `<button type="button" class="tool-button" id="${id}" ${attributes}>${icon(name, 20)}<span class="tool-label">${label}</span></button>`;

const divider = '<div class="tool-divider" aria-hidden="true"></div>';

/**
 * The tools beside the view. A small screen keeps the last group in sight and folds the first
 * one behind « Outils » (`app/toolSheet.ts`); elsewhere they form a single column.
 */
export function toolColumnHtml(): string {
  return `<div class="floating-tools" role="group" aria-label="Outils de la vue"><div id="tool-sheet" class="tool-sheet"><strong class="tool-sheet-title">Outils</strong>${[
    tool(
      'tool-plan-edit',
      'edit',
      'Modifier le plan',
      'aria-pressed="false" aria-controls="plan-edit-bar" title="Modifier le plan : murs, cloisons, portes et fenêtres" hidden',
    ),
    tool(
      'tool-site-edit',
      'house',
      'Extérieur',
      'aria-pressed="false" aria-controls="site-edit-bar" title="Modifier l’extérieur : terrain, surfaces, limites et couleurs de la maison" hidden',
    ),
    tool(
      'tool-lock',
      'lock',
      'Verrouiller',
      'aria-pressed="false" aria-label="Verrouiller les meubles" title="Verrouiller les meubles" hidden',
    ),
    tool(
      'tool-measure',
      'ruler',
      'Mesurer',
      'aria-pressed="false" title="Mesurer une distance au sol"',
    ),
    tool(
      'tool-passage',
      'circulation',
      'Passage 2D',
      'aria-pressed="false" title="Tester le passage d’un objet 2D sur un trajet" hidden',
    ),
    divider,
    tool(
      'tool-navigation',
      'sliders',
      'Réglages',
      'title="Affichage et réglages" aria-label="Affichage et réglages" aria-controls="navigation-panel" aria-expanded="false"',
    ),
    tool(
      'tool-ambience',
      'day',
      'Ambiance',
      'title="Ambiance : Jour" aria-haspopup="menu" aria-controls="ambience-menu" aria-expanded="false"',
    ),
  ].join('')}</div>${[
    tool(
      'tool-solar',
      'sun',
      'Soleil',
      'aria-pressed="false" title="Soleil selon le lieu, la date et l’heure" aria-expanded="false"',
    ),
    divider,
    tool('tool-reset', 'reset', 'Recentrer', 'title="Recentrer la vue"'),
    tool('tool-fullscreen', 'expand', 'Plein écran', 'title="Plein écran"'),
    tool(
      'tool-more',
      'tools',
      'Outils',
      'title="Outils" aria-controls="tool-sheet" aria-expanded="false"',
    ),
  ].join('')}</div>`;
}
