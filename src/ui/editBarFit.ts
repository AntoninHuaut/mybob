/**
 * Edit bars (« Modifier le plan », « Modifier l’extérieur ») keep one row of tools. When their
 * labels do not fit the room the bar actually has, every tool shows its icon and key chip
 * only, options show a shorter word, and the full label moves to `title` and `aria-label`.
 */

/** Shorter words an option shows in a compact bar; its tool already says the rest. */
const SHORT_OPTION_LABELS: Record<string, string> = {
  Porte: 'Simple',
  'Porte double': 'Double',
  'Porte de garage': 'Garage',
  'Mur extérieur 20 cm': 'Extérieur',
  'Cloison 10 cm': 'Cloison',
  'Grille 5 cm': 'Grille',
  'Clôture grillage': 'Grillage',
  'Clôture à lames': 'Lames',
};

/** Label markup of an edit-bar button: the full label, and the shorter word if there is one. */
export function editLabel(label: string): string {
  const short = SHORT_OPTION_LABELS[label];
  return `<span class="plan-edit-label">${label}</span>${short ? `<span class="plan-edit-short" aria-hidden="true">${short}</span>` : ''}`;
}

function restore(button: HTMLElement, name: 'title' | 'aria-label', value: string) {
  if (value) button.setAttribute(name, value);
  else button.removeAttribute(name);
}

export function setEditBarCompact(bar: HTMLElement, compact: boolean) {
  bar.classList.toggle('compact', compact);
  for (const button of bar.querySelectorAll<HTMLButtonElement>('button')) {
    const label = button.querySelector('.plan-edit-label')?.textContent?.trim();
    if (!label) continue;
    // The attributes of the labelled bar, kept once to come back to.
    if (button.dataset.wideTitle === undefined) {
      button.dataset.wideTitle = button.getAttribute('title') ?? '';
      button.dataset.wideLabel = button.getAttribute('aria-label') ?? '';
    }
    const title = button.dataset.wideTitle,
      name = button.dataset.wideLabel ?? '';
    if (!compact) {
      restore(button, 'title', title);
      restore(button, 'aria-label', name);
      continue;
    }
    button.setAttribute(
      'title',
      !title ? label : title.startsWith(label) ? title : `${label} — ${title}`,
    );
    button.setAttribute('aria-label', name || label);
  }
}

/**
 * Labels when they fit, compact otherwise. The labelled width is measured first, so a bar
 * that has room again gets its labels back. Both measures happen before the next paint.
 */
export function fitEditBar(bar: HTMLElement) {
  if (bar.hidden) return;
  setEditBarCompact(bar, false);
  if (bar.scrollWidth > bar.clientWidth) setEditBarCompact(bar, true);
}
