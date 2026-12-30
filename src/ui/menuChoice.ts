import { icon } from './icons';

type ChoiceKind = 'house' | 'subproject' | 'level';

/** An entry of a menu where one is chosen; its id is read back from `data-<kind>`. */
export function menuChoice(kind: ChoiceKind, id: string, name: string): HTMLButtonElement {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'header-menu-item';
  item.setAttribute('role', 'menuitemradio');
  item.setAttribute('aria-checked', 'false');
  item.dataset[kind] = id;
  item.innerHTML = `<span></span><span class="header-menu-check" aria-hidden="true">${icon('check', 14)}</span>`;
  item.firstElementChild!.textContent = name;
  return item;
}

export function chooseItem(list: HTMLElement, kind: ChoiceKind, id: string) {
  for (const item of list.querySelectorAll<HTMLElement>(`[role=menuitemradio][data-${kind}]`))
    item.setAttribute('aria-checked', String(item.dataset[kind] === id));
}
