import {
  Element as DOMBaseElement,
  HTMLElement as DOMElement,
  HTMLOptionElement as DOMOption,
  HTMLSelectElement as DOMSelect,
} from 'happy-dom';

/** Lists whose chosen option comes from the HTML, as browsers read them. */
export function fixSelects() {
  // Happy DOM has no `defaultSelected`.
  Object.defineProperty(DOMOption.prototype, 'defaultSelected', {
    get(this: DOMElement) {
      return this.hasAttribute('selected');
    },
  });
  // Happy DOM shows the wrong option of a parsed list whose third or later one is `selected`.
  const { get, set } = Object.getOwnPropertyDescriptor(DOMBaseElement.prototype, 'innerHTML')!;
  Object.defineProperty(DOMBaseElement.prototype, 'innerHTML', {
    configurable: true,
    get,
    set(this: DOMElement, html: string) {
      set!.call(this, html);
      for (const option of this.querySelectorAll('select > option[selected]'))
        (option.parentElement as DOMSelect).value = option.getAttribute('value')!;
    },
  });
}
