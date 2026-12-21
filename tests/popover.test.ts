import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { menuKeydown, popoverMenu, wirePopover } from '../src/app/popover';

function withDom(html: string, run: (window: Window) => void) {
  const window = new Window();
  window.document.body.innerHTML = html;
  const previousDocument = globalThis.document;
  globalThis.document = window.document as unknown as Document;
  try {
    run(window);
  } finally {
    globalThis.document = previousDocument;
    void window.close();
  }
}

test('popoverMenu toggles hidden, aria-expanded, beforeOpen, and focus', () => {
  withDom(
    `
      <button id="trigger" aria-expanded="false">Menu</button>
      <div id="menu" hidden>
        <button id="disabled" disabled>Disabled</button>
        <button id="first">First</button>
        <button id="second">Second</button>
      </div>
      <button id="outside">Outside</button>
    `,
    (window) => {
      const trigger = window.document.querySelector('#trigger') as unknown as HTMLButtonElement;
      const menu = window.document.querySelector('#menu') as unknown as HTMLElement;
      const first = window.document.querySelector('#first') as unknown as HTMLButtonElement;
      const outside = window.document.querySelector('#outside') as unknown as HTMLButtonElement;

      let beforeOpenCalls = 0;
      const set = popoverMenu({
        menu: '#menu',
        button: '#trigger',
        beforeOpen: () => {
          beforeOpenCalls++;
        },
      });

      set(true);
      assert.equal(beforeOpenCalls, 1);
      assert.equal(menu.hidden, false);
      assert.equal(trigger.getAttribute('aria-expanded'), 'true');
      assert.equal(window.document.activeElement, first as unknown as Element);

      set(false);
      assert.equal(beforeOpenCalls, 1);
      assert.equal(menu.hidden, true);
      assert.equal(trigger.getAttribute('aria-expanded'), 'false');
      assert.equal(window.document.activeElement, trigger as unknown as Element);

      // Closing with restoreFocus=false or when focus is outside leaves focus where it is.
      set(true);
      outside.focus();
      set(false, true);
      assert.equal(window.document.activeElement, outside as unknown as Element);
    },
  );
});

test('wirePopover toggles on trigger click and dismisses on outside pointerdown', () => {
  withDom(
    `
      <button id="trigger" aria-expanded="false">Menu</button>
      <div id="menu" hidden>
        <button id="item">Item</button>
      </div>
      <div id="outside">Outside</div>
    `,
    (window) => {
      const trigger = window.document.querySelector('#trigger') as unknown as HTMLButtonElement;
      const menu = window.document.querySelector('#menu') as unknown as HTMLElement;
      const item = window.document.querySelector('#item') as unknown as HTMLButtonElement;
      const outside = window.document.querySelector('#outside') as unknown as HTMLElement;

      const set = popoverMenu({ menu: '#menu', button: '#trigger' });
      wirePopover({ menu: '#menu', button: '#trigger', set });

      trigger.click();
      assert.equal(menu.hidden, false);
      assert.equal(trigger.getAttribute('aria-expanded'), 'true');

      // Clicking inside the menu does not dismiss it.
      outside.focus();
      menu.dispatchEvent(new window.Event('pointerdown', { bubbles: true }) as unknown as Event);
      assert.equal(menu.hidden, false);

      // Clicking outside closes the menu without pulling focus back to the trigger.
      item.focus();
      outside.dispatchEvent(new window.Event('pointerdown', { bubbles: true }) as unknown as Event);
      assert.equal(menu.hidden, true);
      assert.equal(trigger.getAttribute('aria-expanded'), 'false');
      assert.equal(window.document.activeElement, item as unknown as Element);

      // Clicking the trigger when open closes it.
      trigger.click();
      assert.equal(menu.hidden, false);
      trigger.click();
      assert.equal(menu.hidden, true);
      assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    },
  );
});

test('menuKeydown navigates enabled buttons, closes on Tab, and preserves input/select keys', () => {
  withDom(
    `
      <button id="trigger" aria-expanded="true">Menu</button>
      <div id="menu">
        <button id="b1">One</button>
        <button id="b2" disabled>Two</button>
        <button id="b3">Three</button>
        <input id="field" type="text" />
        <select id="picker"><option>A</option></select>
      </div>
    `,
    (window) => {
      const menu = window.document.querySelector('#menu') as unknown as HTMLElement;
      const b1 = window.document.querySelector('#b1') as unknown as HTMLButtonElement;
      const b3 = window.document.querySelector('#b3') as unknown as HTMLButtonElement;
      const field = window.document.querySelector('#field') as unknown as HTMLInputElement;
      const picker = window.document.querySelector('#picker') as unknown as HTMLSelectElement;

      const set = popoverMenu({ menu: '#menu', button: '#trigger' });
      menu.addEventListener('keydown', (event) => menuKeydown(menu, set, event));

      const dispatchKey = (target: HTMLElement, key: string) => {
        const event = new window.KeyboardEvent('keydown', { key, cancelable: true, bubbles: true });
        target.dispatchEvent(event as unknown as Event);
        return event;
      };

      b1.focus();
      const down1 = dispatchKey(b1, 'ArrowDown');
      assert.equal(down1.defaultPrevented, true);
      assert.equal(window.document.activeElement, b3 as unknown as Element);

      const downWrap = dispatchKey(b3, 'ArrowDown');
      assert.equal(downWrap.defaultPrevented, true);
      assert.equal(window.document.activeElement, b1 as unknown as Element);

      const upWrap = dispatchKey(b1, 'ArrowUp');
      assert.equal(upWrap.defaultPrevented, true);
      assert.equal(window.document.activeElement, b3 as unknown as Element);

      dispatchKey(b3, 'Home');
      assert.equal(window.document.activeElement, b1 as unknown as Element);

      dispatchKey(b1, 'End');
      assert.equal(window.document.activeElement, b3 as unknown as Element);

      // Inputs and selects keep their arrow keys.
      field.focus();
      const inputArrow = dispatchKey(field, 'ArrowDown');
      assert.equal(inputArrow.defaultPrevented, false);
      assert.equal(window.document.activeElement, field as unknown as Element);

      picker.focus();
      const selectArrow = dispatchKey(picker, 'ArrowUp');
      assert.equal(selectArrow.defaultPrevented, false);
      assert.equal(window.document.activeElement, picker as unknown as Element);

      // Tab closes the menu.
      b1.focus();
      dispatchKey(b1, 'Tab');
      assert.equal(menu.hidden, true);
    },
  );
});

test('a menu skips the controls of a hidden group', () => {
  withDom(
    `<button id="trigger"></button><div id="menu" hidden>
      <div hidden><button id="ghost">Ghost</button></div>
      <button id="first">First</button><button id="last">Last</button></div>`,
    (window) => {
      const document = window.document as unknown as Document;
      const menu = document.querySelector<HTMLElement>('#menu')!;
      const set = popoverMenu({ menu: '#menu', button: '#trigger' });
      set(true);
      assert.equal(document.activeElement?.id, 'first');
      const up = new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true });
      menu.addEventListener('keydown', (event) => menuKeydown(menu, set, event));
      document.activeElement!.dispatchEvent(up as unknown as Event);
      assert.equal(document.activeElement?.id, 'last');
    },
  );
});
