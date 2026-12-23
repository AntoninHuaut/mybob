import { nextPaint } from '../scene/shaderWarmup';
import { icon } from '../ui/icons';
import { el } from './dom';
import { app } from './state';

let opened = Promise.resolve();
/** Settles once the opening in progress has uncovered the page; another one is ignored until then. */
export const openingFinished = () => opened;

/** Leave the outgoing image in place until the replacement has drawn complete frames. */
export async function openWithFeedback(change: () => void, message = 'Ouverture de la maison…') {
  if (el('#loading').classList.contains('loading-startup')) {
    change();
    return true;
  }
  if (document.querySelector('.project-opening')) return false;
  const veil = document.createElement('dialog');
  veil.className = 'project-opening';
  veil.setAttribute('aria-busy', 'true');
  veil.setAttribute('aria-label', message);
  veil.innerHTML = `<div class="opening-card"><div class="loading-mark">${icon('house', 30)}</div><span></span></div>`;
  veil.querySelector('span')!.textContent = message;
  // Modal even during the delay: a second click or shortcut cannot edit either project.
  veil.addEventListener('cancel', (event) => event.preventDefault());
  document.body.append(veil);
  veil.showModal();
  let uncovered = () => {};
  opened = new Promise((resolve) => (uncovered = resolve));
  let changed = false;
  const close = () => {
    veil.close();
    veil.remove();
    uncovered();
    // The modal prevented setMode from returning keyboard control to the canvas.
    if (changed && app.viewer.mode !== 'walk') app.viewer.canvas.focus({ preventScroll: true });
  };
  let release: (() => void) | undefined;
  try {
    await nextPaint();
    release = app.viewer.holdImage(close);
    change();
    changed = true;
    return true;
  } catch (error) {
    if (release) release();
    else close();
    throw error;
  }
}
