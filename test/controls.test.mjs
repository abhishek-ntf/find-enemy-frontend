import test from 'node:test';
import assert from 'node:assert/strict';
import { FPSControls } from '../src/game/controls.js';

if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = () => {};
if (!globalThis.document) globalThis.document = { addEventListener() {} };
else if (typeof globalThis.document.addEventListener !== 'function') globalThis.document.addEventListener = () => {};

const dt = 1 / 60;
const make = () => {
  const c = new FPSControls({ position: { set() {} }, rotation: { set() {} } }, {}, [], { w: 80, d: 80 });
  c.touchMode = true;
  c.pos.set(0, 0, 0);
  c.onGround = true;
  return c;
};
const settle = c => { for (let i = 0; i < 180 && (c.pos.y > 0.01 || c.vel.y > 0); i++) c.update(dt); };

test('holding space jumps again after each landing', () => {
  const c = make();
  c.keys.Space = true;
  c.update(dt);
  assert.ok(c.vel.y > 0, 'first hop');
  settle(c);
  assert.equal(c.onGround, true);
  c.update(dt);
  assert.ok(c.vel.y > 0, 'still holding space hops again');
});

test('releasing space stops the next hop', () => {
  const c = make();
  c.keys.Space = true;
  c.update(dt);
  settle(c);
  c.keys.Space = false;
  c.update(dt);
  assert.ok(c.vel.y <= 0);
  assert.equal(c.onGround, true);
});

test('a held touch jump is still a single hop', () => {
  const c = make();
  c.touch.jump = true;
  c.update(dt);
  assert.ok(c.vel.y > 0);
  settle(c);
  c.update(dt);
  assert.ok(c.vel.y <= 0, 'finger still down does not hop again');
});
