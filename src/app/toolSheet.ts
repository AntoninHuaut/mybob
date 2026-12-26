import { setHidden } from '../ui/domWrites';
import { el } from './dom';
import { popoverMenu, wirePopover } from './popover';

/*
 * « Outils » of a small screen: the tools that do not fit beside the view, with their names.
 * Elsewhere the same buttons are always in the column. The same query is in the styles.
 */

const folded = () => matchMedia('(max-width: 760px), (max-height: 500px)');

const setSheet = popoverMenu({ menu: '#tool-sheet', button: '#tool-more' });

export function setToolSheet(open: boolean, restoreFocus = true) {
  if (folded().matches) setSheet(open, restoreFocus);
}

export const toolSheetOpen = () => folded().matches && !el('#tool-sheet').hidden;

export function wireToolSheet() {
  const place = () => {
    setHidden(el('#tool-sheet'), folded().matches);
    el('#tool-more').setAttribute('aria-expanded', 'false');
  };
  place();
  folded().addEventListener('change', place);
  // Before the tools' own listeners: what one opens takes the place of the sheet.
  el('#tool-sheet').addEventListener(
    'click',
    (event) => {
      if ((event.target as HTMLElement).closest('button')) setToolSheet(false);
    },
    true,
  );
  wirePopover({ menu: '#tool-sheet', button: '#tool-more', set: setToolSheet });
}
