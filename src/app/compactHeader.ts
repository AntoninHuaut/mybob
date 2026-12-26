import { el } from './dom';
import { setHeaderMenu } from './viewChrome';

/*
 * The header of a phone or a tablet: panel, project, level and « ⋯ ». What does not fit
 * moves: project actions and the link into the menu, « Qualité » into the settings panel.
 * The same query is in chrome.css.
 */

const COMPACT_HEADER = '(max-width: 900px), (max-height: 500px), (pointer: coarse)';

export function wireCompactHeader() {
  const compact = matchMedia(COMPACT_HEADER);
  const items = document.querySelectorAll<HTMLButtonElement>(
    '#header-more-menu [data-header-action]',
  );
  const quality = el('#quality-field');
  const qualityHome = quality.nextElementSibling!;
  const place = () => {
    el('#header-compact-items').hidden = !compact.matches;
    if (compact.matches) el('#quality-slot').append(quality);
    else qualityHome.before(quality);
  };
  place();
  compact.addEventListener('change', place);
  el('#header-more').addEventListener('click', () => {
    for (const item of items) {
      const action = el<HTMLButtonElement>(item.dataset.headerAction!);
      item.disabled = action.disabled;
      item.title = action.title;
    }
  });
  for (const item of items)
    item.addEventListener('click', () => {
      setHeaderMenu(false);
      el(item.dataset.headerAction!).click();
    });
}
