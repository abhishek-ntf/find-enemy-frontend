import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultTouchScale, layoutCollapsed, stickAxes, touchLookScale } from '../src/ui/touch.js';
import { isPortraitSize, shouldOfferTouch } from '../src/ui/rotate.js';
import { sanitize, sanitizeLayout } from '../src/ui/settings.js';

test('stick sprint uses the raw push, not the clamped knob', () => {
  const full = stickAxes(0, -80, 54);
  assert.equal(full.sprint, true);
  assert.ok(full.y > 0.9);
  assert.equal(full.x, 0);
  assert.ok(Math.hypot(full.kx, full.ky) <= 54.01);
  const nudged = stickAxes(0, -40, 54);
  assert.equal(nudged.sprint, false);
  assert.ok(nudged.y > 0.5 && nudged.y < 1);
});

test('stick dead zone stays still', () => {
  assert.deepEqual(stickAxes(8, -6, 54), { x: 0, y: 0, sprint: false, kx: 0, ky: 0 });
});

test('look scale is stronger on a phone than on a tablet', () => {
  const phone = touchLookScale(390);
  const tablet = touchLookScale(820);
  assert.ok(phone > tablet);
  assert.ok(phone <= 4.6 && tablet >= 2.6);
});

test('rotate prompt is for phones and tablets only', () => {
  assert.equal(shouldOfferTouch({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }), true);
  assert.equal(shouldOfferTouch({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet)' }), true);
  assert.equal(shouldOfferTouch({ platform: 'MacIntel', maxTouchPoints: 5 }), true);
  assert.equal(shouldOfferTouch({ userAgent: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 0, coarse: false, screenWidth: 1440, screenHeight: 900 }), false);
  assert.equal(shouldOfferTouch({ coarse: true, screenWidth: 1920, screenHeight: 1080 }), false);
  assert.equal(shouldOfferTouch({ coarse: true, screenWidth: 390, screenHeight: 844 }), true);
});

test('a layout piled into the corner is rejected', () => {
  const pile = Object.fromEntries(['stick', 'fire', 'aim', 'jump', 'reload', 'swap', 'pick', 'duck'].map(k => [k, { x: 0.05, y: 0.08 }]));
  assert.equal(layoutCollapsed(pile), true);
  const spread = { ...pile, fire: { x: 0.9, y: 0.8 }, stick: { x: 0.12, y: 0.78 } };
  assert.equal(layoutCollapsed(spread), false);
});

test('touch controls shrink on a short phone screen', () => {
  assert.ok(defaultTouchScale(300) < defaultTouchScale(390));
  assert.ok(defaultTouchScale(390) < defaultTouchScale(800));
  assert.equal(defaultTouchScale(900), 1);
});

test('saved control layout keeps every button inside the screen', () => {
  const items = Object.fromEntries(['stick', 'fire', 'aim', 'jump', 'reload', 'swap', 'pick', 'duck'].map(k => [k, { x: 2, y: -1 }]));
  const layout = sanitizeLayout({ scale: 4, items });
  assert.equal(layout.scale, 1.2);
  assert.equal(layout.items.fire.x, 0.96);
  assert.equal(layout.items.duck.y, 0.08);
  assert.equal(sanitizeLayout({ scale: 1, items: { fire: { x: 0.5, y: 0.5 } } }), null);
  assert.equal(sanitize({ layout: { scale: 0.8, items } }).layout.scale, 0.8);
});

test('portrait is the tall orientation', () => {
  assert.equal(isPortraitSize(390, 844), true);
  assert.equal(isPortraitSize(844, 390), false);
  assert.equal(isPortraitSize(800, 800), false);
});
