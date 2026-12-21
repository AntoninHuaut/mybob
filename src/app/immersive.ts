import { el } from './dom';

/*
 * « Plein écran » of a small or touch screen: the scene alone, without the browser's bars nor the
 * application's. A browser that refuses full screen to a page (iPhone) still hides ours.
 */

const root = () => document.documentElement;

function setImmersive(active: boolean) {
  root().classList.toggle('immersive', active);
}

export function wireImmersive() {
  el('#tool-fullscreen').addEventListener('click', () => {
    setImmersive(true);
    void root()
      .requestFullscreen?.({ navigationUI: 'hide' })
      .catch(() => {});
  });
  el('#exit-fullscreen').addEventListener('click', () => {
    setImmersive(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  });
  // The system's back gesture leaves full screen without our button.
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) setImmersive(false);
  });
}
