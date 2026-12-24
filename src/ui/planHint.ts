import { escapeHtml } from './format';

/** The « Modifier le plan » tool that receives Plan clicks. */
export type PlanTool =
  'select' | 'wall' | 'door' | 'window' | 'stair' | 'roof' | 'flue' | 'light' | 'trace';

/** « Calque »: no picture yet, one in place, or its scale being given by two points and a length. */
export type TracingStep = 'empty' | 'placed' | 'first' | 'second' | 'length';

export interface PlanHintState {
  tool: PlanTool;
  /** Walls already on the displayed level. */
  walls: number;
  /** Corners of the wall chain being drawn. */
  corners: number;
  /** What a click of the wall tool would do here: close the outline or end on a wall. */
  target?: 'close' | 'join';
  /** A wall length is being typed: Enter places it. */
  typing?: boolean;
  selection?: 'wall' | 'room' | 'opening' | 'level' | 'stair' | 'boundary' | 'hatch';
  /** With « Escalier »: a distance being typed, and a foot already moved from a corner. */
  stairFoot?: { typing: boolean; foot: boolean };
  tracing?: TracingStep;
  /** The armed opening type, with its article: « la baie vitrée ». */
  openingNoun?: string;
  /**
   * With « Toit »: no roof yet, the roof placing roof windows, dormers or vents, or a selected
   * one.
   */
  roof?: 'none' | 'roof' | 'dormer-mode' | 'vent-mode' | 'window' | 'dormer' | 'vent';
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
  c: 'flue',
  l: 'light',
  i: 'trace',
  r: 'roof',
};

/** The tool a plain letter key picks: V, M, P, F, E, C, L, R, I. */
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
    if (!state.corners && state.typing)
      return {
        text: 'Choisissez une flèche : le mur commencera à cette distance du point visé.',
        keys: [
          ['⌫', 'Corriger'],
          ['Échap', 'Arrêter'],
        ],
      };
    if (!state.corners)
      return {
        text: state.walls
          ? 'Cliquez sur un mur pour commencer une cloison, ou dans le vide pour un nouveau contour. Pour commencer plus loin, visez un angle et tapez une distance en centimètres.'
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
        ['Entrée', state.corners >= 2 && !state.typing ? 'Terminer sans fermer' : 'Valider'],
        ['Maj', 'Angle libre'],
        ['⌫', 'Retirer l’angle'],
        ['Échap', 'Abandonner'],
      ],
    };
  }
  if (state.tool === 'flue')
    return {
      text: 'Cliquez pour placer un conduit ou sélectionner un conduit existant.',
      keys: [['Échap', 'Sélection']],
    };
  if (state.tool === 'light')
    return {
      text: 'Glissez le plafonnier pour le déplacer.',
      keys: [
        ['Suppr', 'Supprimer'],
        ['Échap', 'Désélectionner'],
      ],
    };
  if (state.tool === 'trace') {
    const texts: Record<TracingStep, string> = {
      empty:
        'Choisissez la photo ou le scan d’un plan : il s’affiche sous vos tracés, sur cet ordinateur seulement.',
      placed:
        'Glissez l’image pour l’aligner sur vos murs, puis choisissez Murs pour tracer par-dessus.',
      first: 'Cliquez une extrémité d’une cote connue du plan, la plus longue possible.',
      second: 'Cliquez l’autre extrémité de cette cote.',
      length: 'Tapez la longueur réelle de cette cote, en centimètres.',
    };
    const step = state.tracing ?? 'empty';
    return {
      text: texts[step],
      keys:
        step === 'empty' || step === 'placed' ? [['Échap', 'Sélection']] : [['Échap', 'Plus tard']],
    };
  }
  if (state.tool === 'stair' && state.stairFoot?.typing)
    return {
      text: 'Choisissez une flèche : le pied de l’escalier se déplace de cette distance.',
      keys: [
        ['⌫', 'Corriger'],
        ['Échap', 'Annuler'],
      ],
    };
  if (state.tool === 'stair' && state.stairFoot?.foot)
    return {
      text: 'Tapez une autre distance et une flèche pour déplacer encore le pied, ou posez l’escalier ici.',
      keys: [
        ['Entrée', 'Poser l’escalier'],
        ['R', 'Tourner'],
        ['Échap', 'Annuler'],
      ],
    };
  if (state.tool === 'stair')
    return {
      text: 'Cliquez où commence la première marche ; l’aperçu montre l’escalier jusqu’à l’étage du dessus. Pour le poser exactement, visez un angle et tapez une distance en centimètres puis une flèche.',
      keys: [
        ['R', 'Tourner'],
        ['Échap', 'Sélection'],
      ],
    };
  if (state.tool === 'roof') {
    const leave: [string, string][] = [['Échap', 'Sélection']];
    if (state.roof === 'window')
      return {
        text: 'Glissez la fenêtre de toit pour la déplacer sur son pan. Sa taille se règle dans le panneau.',
        keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
      };
    if (state.roof === 'dormer')
      return {
        text: 'Glissez la lucarne le long de l’égout, ou sur l’autre pan. Largeur, profondeur et fenêtre se règlent dans le panneau.',
        keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
      };
    if (state.roof === 'dormer-mode')
      return {
        text: 'Cliquez un pan au-dessus d’un mur extérieur pour y placer une lucarne : son mur de façade monte à travers le toit.',
        keys: leave,
      };
    if (state.roof === 'vent')
      return {
        text: 'Glissez la sortie de toit pour la déplacer sur son pan. Son type se règle dans le panneau.',
        keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
      };
    if (state.roof === 'vent-mode')
      return { text: 'Cliquez un pan pour y placer une sortie de toit.', keys: leave };
    return state.roof === 'roof'
      ? {
          text: 'Cliquez un pan pour y placer une fenêtre de toit. Type, pente, faîtage et égout se règlent dans le panneau.',
          keys: leave,
        }
      : {
          text: 'Choisissez le type, la pente et le faîtage dans le panneau, puis Ajouter un toit. L’égout part du sol du rez-de-chaussée.',
          keys: leave,
        };
  }
  if (state.tool === 'door' || state.tool === 'window')
    return {
      text: `Cliquez sur un mur pour y placer ${state.openingNoun ?? (state.tool === 'door' ? 'la porte' : 'la fenêtre')}. Placez-en plusieurs à la suite ; le type se choisit dans la barre.`,
      keys: [['Échap', 'Sélection']],
    };
  if (!state.walls)
    return {
      text: 'Pas encore de mur. Choisissez Murs pour dessiner le contour de la maison, ou Calque pour partir de l’image d’un plan.',
      keys: [
        ['M', 'Murs'],
        ['I', 'Calque'],
      ],
    };
  if (state.selection === 'wall')
    return {
      text: 'Glissez le mur pour le déplacer, ou un angle pour le tirer. Cliquez sa cote pour taper une longueur ; le reste se règle dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  if (state.selection === 'opening')
    return {
      text: 'Glissez-la le long du mur pour la déplacer. Cliquez une cote pour la taper ; le reste se règle dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  if (state.selection === 'stair')
    return {
      text: 'Glissez l’escalier pour le déplacer. Forme, largeur, marches et sens se règlent dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  if (state.selection === 'hatch')
    return {
      text: 'Trémie sans escalier : sa largeur et sa profondeur se modifient dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  if (state.selection === 'boundary')
    return {
      text: 'Cette séparation divise deux pièces sans mur. Supprimez-la pour les réunir.',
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

/** The « Modifier l’extérieur » tool that receives Plan clicks. */
export type SiteTool = 'select' | 'plot' | 'surface' | 'boundary';

export interface SiteHintState {
  tool: SiteTool;
  /** The house has a plot already. */
  plot: boolean;
  /** Points of the outline or line being drawn. */
  points: number;
  /** What a click would do here: close the outline or end the line. */
  target?: 'close' | 'end';
  selection?: 'plot' | 'surface' | 'boundary';
  /** The armed surface or limit type, as named in the bar. */
  typeLabel?: string;
  /** The boundary drawn is a gate, of two posts. */
  gate?: boolean;
  /** A distance being typed: an arrow places it. */
  typing?: boolean;
  /** A first point moved from a corner by typed distances, not set yet. */
  pending?: boolean;
}

const SITE_KEYS: Record<string, SiteTool> = { v: 'select', t: 'plot', g: 'surface', l: 'boundary' };

/** The exterior tool a plain letter key picks: V, T, G, L (ZQSD pan the plan). */
export function siteToolForKey(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey'>,
): SiteTool | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  return SITE_KEYS[event.key.toLowerCase()];
}

/** The one-line help of « Modifier l’extérieur ». */
export function siteHint(state: SiteHintState): PlanHint {
  const drawing: [string, string][] = [
    ['Entrée', 'Terminer'],
    ['⌫', 'Retirer le point'],
    ['Échap', 'Abandonner'],
  ];
  const TYPE_START = ' Ou visez un angle et tapez une distance en centimètres puis une flèche.';
  if (state.tool !== 'select' && state.typing)
    return {
      text: 'Choisissez une flèche : le point se place à cette distance.',
      keys: [
        ['⌫', 'Corriger'],
        ['Échap', 'Annuler'],
      ],
    };
  if (state.tool !== 'select' && state.pending)
    return {
      text: 'Tapez une autre distance et une flèche pour déplacer encore le point, ou posez-le ici.',
      keys: [
        ['Entrée', 'Poser le point'],
        ['Échap', 'Annuler'],
      ],
    };
  if (state.tool === 'plot' || state.tool === 'surface') {
    const what = state.tool === 'plot' ? 'du terrain' : `de la surface (${state.typeLabel ?? ''})`;
    if (!state.points)
      return {
        text:
          (state.tool === 'plot' && state.plot
            ? 'Cliquez le premier angle du nouveau terrain : il remplacera l’actuel.'
            : state.tool === 'plot'
              ? 'Cliquez le premier angle du terrain, autour de la maison.'
              : `Cliquez le premier angle ${what}. Le type se choisit dans la barre.`) + TYPE_START,
        keys: [['Échap', 'Sélection']],
      };
    return {
      text:
        state.target === 'close'
          ? `Cliquez ici pour fermer le contour ${what}.`
          : `Cliquez l’angle suivant ${what} ou tapez une longueur (Maj + flèches pour un côté en biais), puis revenez au premier pour fermer.`,
      keys: drawing,
    };
  }
  if (state.tool === 'boundary') {
    if (!state.points)
      return {
        text: `Cliquez le point de départ : ${state.typeLabel ?? 'la limite'}. Le type se choisit dans la barre.${TYPE_START}`,
        keys: [['Échap', 'Sélection']],
      };
    return {
      text:
        state.target === 'end'
          ? 'Cliquez ici pour terminer la limite.'
          : state.gate
            ? 'Cliquez le second poteau du portail.'
            : 'Cliquez le point suivant, puis à nouveau sur le dernier pour terminer.',
      keys: drawing,
    };
  }
  if (!state.plot)
    return {
      text: 'Pas encore de terrain. Choisissez Terrain pour dessiner la parcelle autour de la maison.',
      keys: [['T', 'Terrain']],
    };
  if (state.selection === 'plot')
    return {
      text: 'Glissez un angle pour le déplacer. Dimensions, hauteur et couleurs de la maison se règlent dans le panneau.',
      keys: [ESCAPE_SELECTION],
    };
  if (state.selection)
    return {
      text: 'Glissez un point pour le déplacer. Type et mesures se modifient dans le panneau.',
      keys: [['Suppr', 'Supprimer'], ESCAPE_SELECTION],
    };
  return {
    text: 'Cliquez le terrain, une surface ou une limite pour le modifier.',
    keys: [
      ['T', 'Terrain'],
      ['G', 'Surfaces'],
      ['L', 'Limites'],
    ],
  };
}

export function planHintHtml(hint: PlanHint, notice?: PlanNotice): string {
  if (notice) return `<span>${escapeHtml(notice.text)}</span>`;
  const keys = hint.keys
    .map(([key, label]) => `<kbd>${escapeHtml(key)}</kbd><small>${escapeHtml(label)}</small>`)
    .join('');
  return `<span>${escapeHtml(hint.text)}</span>${keys ? `<span class="plan-hint-keys pointer-coarse:hidden inline-flex flex-wrap items-center gap-1 [&>small]:mr-1.5 [&>small]:text-[12px] [&>small]:text-[var(--muted-foreground)]">${keys}</span>` : ''}`;
}
