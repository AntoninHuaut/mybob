import { escapeHtml } from './format';

/** The « Modifier le plan » tool that receives Plan clicks. */
export type PlanTool = 'select' | 'wall' | 'door' | 'window' | 'stair' | 'roof';

export interface PlanHintState {
  tool: PlanTool;
  /** Walls already on the displayed level. */
  walls: number;
  /** Corners of the wall chain being drawn. */
  corners: number;
  /** What a click of the wall tool would do here: close the outline or end on a wall. */
  target?: 'close' | 'join';
  selection?: 'wall' | 'room' | 'opening' | 'level' | 'stair';
  /** The armed opening type, with its article: « la baie vitrée ». */
  openingNoun?: string;
  /** With « Toit »: no roof yet, the roof, or a selected roof window. */
  roof?: 'none' | 'roof' | 'window';
}

export interface PlanHint {
  text: string;
  /** Key chips shown after the text: [key, what it does]. */
  keys: [string, string][];
}

export interface PlanNotice {
  text: string;
  tone: 'success' | 'error';
}

const TOOL_KEYS: Record<string, PlanTool> = {
  v: 'select',
  m: 'wall',
  p: 'door',
  f: 'window',
  e: 'stair',
  r: 'roof',
};

/** The tool a plain letter key picks: V, M, P, F. */
export function planToolForKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): PlanTool | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  return TOOL_KEYS[event.key.toLowerCase()];
}

const ESCAPE_SELECTION: [string, string] = ['Échap', 'Désélectionner'];

/** The one-line help of the current tool and state: what a click, a drag or a key does now. */
export function planHint(state: PlanHintState): PlanHint {
  if (state.tool === 'wall') {
    if (!state.corners)
      return {
        text: state.walls
          ? 'Cliquez sur un mur pour commencer une cloison, ou dans le vide pour un nouveau contour.'
          : 'Cliquez pour poser le premier angle de la maison.',
        keys: [['Échap', 'Arrêter']],
      };
    const ending =
      state.target === 'close'
        ? 'Cliquez ici pour fermer la pièce.'
        : state.target === 'join'
          ? 'Cliquez ici pour terminer sur ce mur.'
          : state.walls
            ? 'Terminez sur un mur.'
            : 'Revenez au premier angle pour fermer la pièce.';
    return {
      text: `Cliquez l’angle suivant ou tapez une longueur en centimètres. ${ending}`,
      keys: [
        ['Entrée', 'Valider'],
        ['Maj', 'Angle libre'],
        ['⌫', 'Retirer l’angle'],
        ['Échap', 'Abandonner'],
      ],
    };
  }
  if (state.tool === 'stair')
    return {
      text: 'Cliquez où commence la première marche : l’escalier monte vers la droite jusqu’à l’étage du dessus. Tournez-le ensuite dans le panneau.',
      keys: [['Échap', 'Sélection']],
    };
  if (state.tool === 'roof')
    return state.roof === 'window'
      ? {
          text: 'Glissez la fenêtre de toit pour la déplacer sur son pan. Sa taille se règle dans le panneau.',
          keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
        }
      : state.roof === 'roof'
        ? {
            text: 'Cliquez un pan pour y placer une fenêtre de toit. Type, pente, faîtage et égout se règlent dans le panneau.',
            keys: [['Échap', 'Sélection']],
          }
        : {
            text: 'Choisissez le type, la pente et le faîtage dans le panneau, puis Ajouter un toit. L’égout part du sol du rez-de-chaussée.',
            keys: [['Échap', 'Sélection']],
          };
  if (state.tool === 'door' || state.tool === 'window')
    return {
      text: `Cliquez sur un mur pour y placer ${state.openingNoun ?? (state.tool === 'door' ? 'la porte' : 'la fenêtre')}. Placez-en plusieurs à la suite ; le type se choisit dans la barre.`,
      keys: [['Échap', 'Sélection']],
    };
  if (!state.walls)
    return {
      text: 'Pas encore de mur. Choisissez Murs pour dessiner le contour de la maison.',
      keys: [['M', 'Murs']],
    };
  if (state.selection === 'wall')
    return {
      text: 'Glissez le mur pour le déplacer, ou un angle pour le tirer. Ses mesures se modifient dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  if (state.selection === 'opening')
    return {
      text: 'Glissez-la le long du mur pour la déplacer. Ses mesures se modifient dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  if (state.selection === 'stair')
    return {
      text: 'Glissez l’escalier pour le déplacer. Largeur, marches et sens se règlent dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  if (state.selection === 'level')
    return {
      text: 'Renommez le niveau, changez ses hauteurs, ou ajoutez un étage au-dessus de la maison.',
      keys: [['Échap', 'Fermer']],
    };
  if (state.selection === 'room')
    return {
      text: 'Renommez la pièce ou changez son type dans le panneau.',
      keys: [ESCAPE_SELECTION],
    };
  return {
    text: 'Cliquez un mur, une pièce, une porte ou une fenêtre pour le modifier. Glissez un angle pour le déplacer.',
    keys: [
      ['M', 'Murs'],
      ['P', 'Porte'],
      ['F', 'Fenêtre'],
    ],
  };
}

export function planHintHtml(hint: PlanHint, notice?: PlanNotice): string {
  if (notice) return `<span>${escapeHtml(notice.text)}</span>`;
  const keys = hint.keys
    .map(([key, label]) => `<kbd>${escapeHtml(key)}</kbd><small>${escapeHtml(label)}</small>`)
    .join('');
  return `<span>${escapeHtml(hint.text)}</span>${keys ? `<span class="plan-hint-keys">${keys}</span>` : ''}`;
}
