import { setHidden } from '../ui/domWrites';
import { el } from './dom';

/*
 * One system for every floating panel a button opens (the navigation panel, « Ambiance »,
 * « Outils » and the menus of the bar): hidden toggle, aria-expanded sync, focus into the panel on open and back
 * to its trigger on close, arrow-key navigation over the panel's buttons, and dismissal
 * on an outside press. A panel's form controls (input, select) keep their own arrow keys.
 */

/** Focuses an item in view within its own panel, without the page moving. */
function focusItem(item: HTMLElement | undefined) {
  item?.focus({ preventScroll: true });
  item?.scrollIntoView({ block: 'nearest' });
}

export type PopoverSetter = (open: boolean, restoreFocus?: boolean) => void;

/** The matching controls outside a hidden group of the panel. */
function shown(menu: HTMLElement, selector: string): HTMLElement[] {
  return [...menu.querySelectorAll<HTMLElement>(selector)].filter(
    (control) => !control.closest('[hidden]'),
  );
}

export function popoverMenu(config: {
  menu: string;
  button: string;
  /** Takes the focus back when the trigger itself is folded away. */
  foldedButton?: string;
  /** Selector of the item focused on open; the first enabled control by default. */
  firstItem?: string;
  /** Runs before the panel opens, typically to close its sibling panels. */
  beforeOpen?: () => void;
}): PopoverSetter {
  return (open, restoreFocus = true) => {
    if (open) config.beforeOpen?.();
    const menu = el(config.menu);
    const trigger = el(config.button);
    const focusInside = menu.contains(document.activeElement);
    setHidden(menu, !open);
    trigger.setAttribute('aria-expanded', String(open));
    if (open) {
      const [first] = shown(
        menu,
        config.firstItem ?? 'button:not(:disabled), input:not(:disabled), select:not(:disabled)',
      );
      focusItem(first);
    } else if (restoreFocus && focusInside) {
      trigger.focus({ preventScroll: true });
      if (config.foldedButton && document.activeElement !== trigger)
        el(config.foldedButton).focus({ preventScroll: true });
    }
  };
}

export function menuKeydown(menu: HTMLElement, set: PopoverSetter, event: KeyboardEvent) {
  const items = shown(menu, 'button:not(:disabled)');
  if (!items.length) return;
  if (event.key === 'Tab') {
    set(false, false);
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  if ((event.target as HTMLElement).closest?.('input, select, textarea')) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  let next = -1;
  if (event.key === 'ArrowDown') next = index < 0 ? 0 : (index + 1) % items.length;
  else if (event.key === 'ArrowUp')
    next = index <= 0 ? items.length - 1 : (index - 1) % items.length;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = items.length - 1;
  if (next < 0) return;
  event.preventDefault();
  focusItem(items[next]);
}

/** Wires one button + panel pair: click toggle, keyboard navigation, outside dismissal. */
export function wirePopover(config: { menu: string; button: string; set: PopoverSetter }) {
  el(config.button).addEventListener('click', () => config.set(Boolean(el(config.menu).hidden)));
  el(config.menu).addEventListener('keydown', (event) =>
    menuKeydown(el(config.menu), config.set, event),
  );
  document.addEventListener('pointerdown', (event) => {
    const target = event.target as Node;
    const menu = el(config.menu);
    if (!menu.hidden && !menu.contains(target) && !el(config.button).contains(target)) {
      config.set(false, false);
    }
  });
}
