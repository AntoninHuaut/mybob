import { el } from './dom';
import { app } from './state';
import { setSidebar, setSidebarTab } from './viewChrome';

type Borrower = 'furniture' | 'plan';

/** The sidebar as it was before the settings of something selected borrowed it. */
let before: { open: boolean; tab: 'house' | 'furniture' } | undefined;
const borrowers = new Set<Borrower>();

export function borrowSidebar(who: Borrower) {
  before ??= {
    open: el('#toggle-sidebar').getAttribute('aria-expanded') === 'true',
    tab: el('#house-panel').hidden ? 'furniture' : 'house',
  };
  borrowers.add(who);
  el('.workspace').classList.add('inspecting');
  setSidebar(true, false);
}

/** Puts the sidebar back once nobody shows settings in it. */
export function returnSidebar(who: Borrower) {
  if (!borrowers.delete(who) || borrowers.size) return;
  const { open, tab } = before!;
  before = undefined;
  el('.workspace').classList.remove('inspecting');
  if (tab === 'house') setSidebarTab('house');
  if (open) return;
  setSidebar(false, false);
  if (document.activeElement === document.body) app.viewer.canvas.focus({ preventScroll: true });
}
