import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { Window } from 'happy-dom';
import {
  FrameRateMeter,
  FRAME_RATE_FLOOR,
  FRAME_RATE_REFRESH_MS,
  SHOW_FPS_STORAGE,
  frameRateIsLow,
  frameRateText,
  parseShowFps,
  serializeShowFps,
} from '../src/ui/frameRate';

registerHooks({
  load(url, context, nextLoad) {
    if (/\.(css|png|svg)$/.test(url))
      return { format: 'module', source: 'export default "";', shortCircuit: true };
    return nextLoad(url, context);
  },
});
const { appTemplate } = await import('../src/ui/appTemplate');

function setup() {
  const window = new Window({ url: 'http://localhost' });
  const element = window.document.createElement('span');
  element.hidden = true;
  return { element, meter: new FrameRateMeter(element as unknown as HTMLElement) };
}

test('the frame rate is rounded and never goes below zero', () => {
  assert.equal(frameRateText(59.6), '60 fps');
  assert.equal(frameRateText(59.4), '59 fps');
  assert.equal(frameRateText(-3), '0 fps');
});

test('the playability floor marks the reading, without changing it', () => {
  assert.equal(frameRateIsLow(FRAME_RATE_FLOOR - 1), true);
  assert.equal(frameRateIsLow(FRAME_RATE_FLOOR), false);
  assert.equal(frameRateText(FRAME_RATE_FLOOR - 1), '23 fps');
});

test('the counter shows at the first measurement then limits itself to four writes per second', () => {
  const { element, meter } = setup();
  meter.update(1000, 60);
  assert.equal(element.hidden, false, 'la première mesure rend le compteur visible');
  assert.equal(element.textContent, '60 fps');

  meter.update(1000 + FRAME_RATE_REFRESH_MS - 1, 12);
  assert.equal(element.textContent, '60 fps', 'une mesure trop rapprochée est ignorée');

  meter.update(1000 + FRAME_RATE_REFRESH_MS, 12);
  assert.equal(element.textContent, '12 fps');
});

test('the counter flags a frame rate below the floor', () => {
  const { element, meter } = setup();
  meter.update(0, 60);
  assert.equal(element.classList.contains('low'), false);
  meter.update(FRAME_RATE_REFRESH_MS, 18);
  assert.equal(element.classList.contains('low'), true);
  meter.update(FRAME_RATE_REFRESH_MS * 2, 45);
  assert.equal(
    element.classList.contains('low'),
    false,
    'la marque disparaît quand la cadence remonte',
  );
});

test('show-fps preference defaults to false, round-trips, and is exposed in Affichage et réglages', () => {
  assert.equal(SHOW_FPS_STORAGE, 'maison-atelier:show-fps:v1');
  assert.equal(parseShowFps(null), false);
  assert.equal(parseShowFps('0'), false);
  assert.equal(parseShowFps('1'), true);
  assert.equal(parseShowFps('true'), true);
  assert.equal(parseShowFps(serializeShowFps(false)), false);
  assert.equal(parseShowFps(serializeShowFps(true)), true);
  const html = appTemplate();
  assert.match(html, /id="show-fps"/);
  assert.match(html, /Afficher les FPS/);
  assert.match(html, /id="frame-rate"[^>]*right-3 bottom-3[^>]*\[&\.pinned\]:block/);
});
