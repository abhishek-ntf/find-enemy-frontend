import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DynamicResolution } from '../src/game/perf.js';
import { checkServerUrl, friendlyError, ConfigError } from '../src/multiplayer/rooms.js';
import { buildLayout, boxAABB, groupByMaterial } from '../src/game/layout.js';
import { DEFAULTS, sanitize } from '../src/ui/settings.js';

const run = (d, fps, seconds) => { let last = null; for (let i = 0; i < fps * seconds; i++) { const r = d.tick(1 / fps); if (r !== null) last = r; } return last; };

test('adaptive resolution: stable at 60 fps, drops under load, recovers, respects bounds', () => {
  const d = new DynamicResolution({ max: 2, min: 0.6 });
  assert.equal(run(d, 60, 10), null); assert.equal(d.ratio, 2, 'no change while the frame rate is healthy');
  run(d, 30, 1.05); assert.ok(d.ratio < 2 && d.ratio >= 1.69, `first step down is ~15% (got ${d.ratio})`);
  run(d, 30, 20); assert.equal(d.ratio, 0.6, 'never below the minimum');
  run(d, 60, 1.05);   // flush the window that still contains slow frames
  run(d, 60, 3.0); assert.equal(d.ratio, 0.6, 'needs 4 consecutive good seconds before raising');
  run(d, 60, 1.05); assert.ok(d.ratio > 0.6, 'raises again once stable');
  run(d, 60, 120); assert.equal(d.ratio, 2, 'recovers to the maximum, not beyond');
});
test('adaptive resolution: hitches ignored, can be disabled, middle band holds', () => {
  const d = new DynamicResolution({ max: 1.5 });
  for (let i = 0; i < 20; i++) assert.equal(d.tick(0.6), null);   // tab switch / long pause frames
  assert.equal(d.ratio, 1.5);
  run(d, 50, 8); assert.equal(d.ratio, 1.5, '50 fps is inside the dead band');
  run(d, 25, 3); assert.ok(d.ratio < 1.5); const lowered = d.ratio;
  assert.equal(d.setEnabled(false), 1.5, 'turning it off restores full resolution'); assert.equal(d.tick(1 / 20), null);
  assert.equal(d.setEnabled(true), null); assert.ok(lowered < 1.5);
  const one = new DynamicResolution({ max: 1, min: 0.5 }); run(one, 20, 30); assert.equal(one.ratio, 0.5);
});

test('server URL checks: missing, ws on https, localhost in production, good setups', () => {
  assert.match(checkServerUrl('', {}).title, /not configured/);
  assert.match(checkServerUrl('ws://game.example.com', { protocol: 'https:', host: 'arena.vercel.app' }).title, /secure/);
  assert.match(checkServerUrl('http://game.example.com', { protocol: 'https:', host: 'x.app' }).title, /secure/);
  assert.match(checkServerUrl('wss://localhost:2567', { protocol: 'https:', host: 'arena.vercel.app' }).title, /localhost/);
  assert.match(checkServerUrl('ws://localhost:2567', { protocol: 'https:', host: 'arena.vercel.app' }).title, /localhost/);
  assert.equal(checkServerUrl('wss://game.example.com', { protocol: 'https:', host: 'arena.vercel.app' }), null);
  assert.equal(checkServerUrl('ws://localhost:2567', { protocol: 'http:', host: 'localhost' }), null, 'normal local development');
  assert.equal(checkServerUrl('ws://localhost:2567', { protocol: 'https:', host: 'localhost' }), null, 'https dev server on localhost');
  assert.equal(checkServerUrl('ws://192.168.1.20:2567', { protocol: 'http:', host: '192.168.1.20' }), null, 'LAN testing over http');
});
test('ConfigError keeps its own friendly wording', () => {
  const p = checkServerUrl('ws://x.example', { protocol: 'https:', host: 'a.app' });
  assert.deepEqual(friendlyError(new ConfigError(p)), p);
});

test('layout grouping: every box lands in exactly one material group (merge input)', () => {
  const { boxes } = buildLayout(), groups = groupByMaterial(boxes);
  assert.equal([...groups.values()].reduce((n, l) => n + l.length, 0), boxes.length);
  assert.equal(groups.size, 10, '10 materials => 10 merged meshes (+ ground) instead of ~160 meshes');
  assert.ok([...groups.keys()].every(k => /^(wall|roofMetal|barrier|wood|metalCrate|platform|container[0-3])$/.test(k)));
});
test('collider boxes derived from the layout are valid and rotated boxes grow correctly', () => {
  const { boxes } = buildLayout();
  for (const b of boxes) { const a = boxAABB(b); assert.ok(a.maxX > a.minX && a.maxY > a.minY && a.maxZ > a.minZ); }
  const c = boxes.find(b => b.mat.startsWith('container') && Math.abs(b.ry - Math.PI / 2) < 1e-9), a = boxAABB(c);
  assert.ok(Math.abs((a.maxX - a.minX) - c.d) < 1e-6 && Math.abs((a.maxZ - a.minZ) - c.w) < 1e-6, 'a container turned 90° swaps its X/Z extents');
});
test('settings include adaptive resolution (default on)', () => {
  assert.equal(DEFAULTS.adaptive, true); assert.equal(sanitize({ adaptive: 0 }).adaptive, false); assert.equal(sanitize({}).adaptive, true);
});

import { resolveServerUrl, isLanHost } from '../src/multiplayer/rooms.js';
test('LAN testing: server URL follows the address the page was opened with', () => {
  const lan = { protocol: 'http:', host: '192.168.1.5' };
  assert.equal(resolveServerUrl('', lan), 'ws://192.168.1.5:2567', 'no env var: same host, port 2567');
  assert.equal(resolveServerUrl('ws://localhost:2567', lan), 'ws://192.168.1.5:2567', 'a localhost .env is rewritten for LAN visitors');
  assert.equal(resolveServerUrl('ws://127.0.0.1:3000/x', lan), 'ws://192.168.1.5:3000/x');
  assert.equal(resolveServerUrl('', { protocol: 'http:', host: 'localhost' }), 'ws://localhost:2567');
  assert.equal(resolveServerUrl('ws://10.0.0.7:2567', lan), 'ws://10.0.0.7:2567', 'explicit non-localhost address is kept');
  assert.equal(resolveServerUrl('wss://game.example.com', { protocol: 'https:', host: 'arena.vercel.app' }), 'wss://game.example.com');
  assert.equal(resolveServerUrl('', { protocol: 'https:', host: 'arena.vercel.app' }), '', 'public site without env var stays "not configured"');
  assert.equal(resolveServerUrl('ws://localhost:2567', { protocol: 'https:', host: 'arena.vercel.app' }), 'ws://localhost:2567', 'public site + localhost is NOT rewritten (still flagged)');
  for (const h of ['localhost', '127.0.0.1', '192.168.0.10', '10.1.2.3', '172.16.5.5', '172.31.9.9', 'mypc.local']) assert.ok(isLanHost(h), h);
  for (const h of ['172.32.0.1', '8.8.8.8', 'arena.vercel.app', '192.169.1.1']) assert.ok(!isLanHost(h), h);
});
test('the exact reported case: page on a LAN IP + localhost server URL is no longer an error', () => {
  const page = { protocol: 'http:', host: '192.168.1.5' }, url = resolveServerUrl('ws://localhost:2567', page);
  assert.equal(checkServerUrl(url, page), null); assert.equal(checkServerUrl('ws://localhost:2567', page), null, 'even unresolved it is accepted on a LAN page');
  assert.match(checkServerUrl('ws://localhost:2567', { protocol: 'http:', host: 'arena.vercel.app' }).title, /localhost/, 'still caught on a real public site');
});
