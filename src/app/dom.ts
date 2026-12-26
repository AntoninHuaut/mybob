import { setHidden } from '../ui/domWrites';
import { app } from './state';

export const el = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;

let toastTimer: ReturnType<typeof setTimeout>;

let toastLayout: ResizeObserver | undefined;

function watchToastLayout(message: HTMLElement) {
  const controls = document.querySelectorAll(
    '.bottom-center, #walk-stick, #plan-hint, .view-switch',
  );
  function position() {
    let bottom = 20;
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      // The views and the plan's hint are at the bottom on a phone only.
      if (rect.height && rect.bottom > window.innerHeight / 2)
        bottom = Math.max(bottom, window.innerHeight - rect.top + 8);
    }
    const top = el('.app-header').getBoundingClientRect().bottom + 8;
    bottom = Math.min(bottom, window.innerHeight - top - message.offsetHeight);
    message.style.bottom = bottom + 'px';
  }
  position();
  if (typeof ResizeObserver === 'undefined') return;
  toastLayout ??= new ResizeObserver(position);
  toastLayout.observe(document.documentElement);
  controls.forEach((control) => toastLayout!.observe(control));
}

export function toast(message: string, durationMs = 5000) {
  clearTimeout(toastTimer);
  const element = el('#toast');
  element.textContent = message;
  setHidden(element, false);
  watchToastLayout(element);
  toastTimer = setTimeout(() => {
    toastLayout?.disconnect();
    setHidden(element, true);
  }, durationMs);
}

export function activeButton(selector: string, active: boolean) {
  el(selector).classList.toggle('active', active);
  el(selector).setAttribute('aria-pressed', String(active));
}

/** A modal opens or closes: release the pointer lock and pause the scene while it is open. */
let walkHeld = false;

export function pauseForDialog(open: boolean) {
  if (open && document.pointerLockElement) document.exitPointerLock();
  app.viewer.setPaused(open || walkHeld);
}

/** Keeps the visit still while a piece is being set, even once a dialog over it closes. */
export function holdWalk(held: boolean) {
  walkHeld = held;
  pauseForDialog(held);
}

export function openDialog(title: string, content: string, wide = false) {
  if (document.pointerLockElement) document.exitPointerLock();
  app.viewer.setPaused(true);
  el('#dialog-eyebrow').textContent = title;
  el('#dialog-content').innerHTML = content;
  el('#info-dialog').classList.toggle('dialog-wide', wide);
  el<HTMLDialogElement>('#info-dialog').showModal();
}

export function closeDialog() {
  el<HTMLDialogElement>('#info-dialog').close();
}

/** Saves a text file generated on this computer. */
export function downloadText(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
