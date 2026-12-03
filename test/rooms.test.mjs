import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRoomId, inviteLink, friendlyError, describeRoom, sortRooms, CAPACITY } from '../src/multiplayer/rooms.js';
import { sanitize, loadSettings, saveSettings, DEFAULTS } from '../src/ui/settings.js';

test('parseRoomId: bare id, invite links, junk', () => {
  assert.equal(parseRoomId('  AbC_123-x '), 'AbC_123-x');
  assert.equal(parseRoomId('https://arena01.vercel.app/?join=Xy12Z&name=Bob'), 'Xy12Z');
  assert.equal(parseRoomId('http://localhost:5173/game?foo=1&join=Q9'), 'Q9');
  assert.equal(parseRoomId('arena.example/?join=AAA'), 'AAA', 'scheme-less link');
  assert.equal(parseRoomId(''), ''); assert.equal(parseRoomId(null), '');
  assert.equal(parseRoomId('<b>room</b> id!'), 'broomb' + 'id', 'unsafe characters are stripped');
});
test('inviteLink round-trips through parseRoomId', () => {
  const link = inviteLink('Ab-12_z', { origin: 'https://x.dev', pathname: '/play' });
  assert.equal(link, 'https://x.dev/play?join=Ab-12_z'); assert.equal(parseRoomId(link), 'Ab-12_z');
});
test('friendlyError: full, not found, offline, other', () => {
  assert.match(friendlyError(new Error('room "abc" is locked')).title, /full/i);
  assert.match(friendlyError({ message: 'room "zzz" not found' }).title, /not found/i);
  assert.match(friendlyError(new TypeError('Failed to fetch')).title, /reach the server/i);
  assert.match(friendlyError('WebSocket connection failed').title, /reach the server/i);
  assert.match(friendlyError(undefined).title, /reach the server/i);
  assert.match(friendlyError({ toString() { return '[object ProgressEvent]'; } }).title, /reach the server/i);
  assert.doesNotMatch(friendlyError({ toString() { return '[object ProgressEvent]'; } }).message, /ProgressEvent/);
  assert.equal(friendlyError(new Error('Weird thing')).message, 'Weird thing');
});
test('describeRoom / sortRooms: capacity, locked, ordering', () => {
  const rows = [
    { roomId: 'a', clients: 20, maxClients: 20, metadata: { name: 'Full House', phase: 'playing', duration: 600 } },
    { roomId: 'b', clients: 3, maxClients: 20, metadata: { name: 'Small', phase: 'lobby', duration: 300 } },
    { roomId: 'c', clients: 9, maxClients: 20, locked: true, metadata: { name: 'Locked' } },
    { roomId: 'd', clients: 7, maxClients: 20, metadata: { name: 'Busy', phase: 'playing', duration: 900 } },
    { roomId: 'e', clients: 8, maxClients: 20, metadata: { name: 'Secret', isPrivate: true, phase: 'lobby' } },
  ];
  const d = describeRoom(rows[0]); assert.equal(d.full, true); assert.equal(d.joinable, false); assert.equal(d.minutes, 10); assert.equal(d.phaseLabel, 'Match in progress');
  assert.equal(describeRoom(rows[2]).joinable, false, 'locked rooms are not joinable');
  assert.equal(describeRoom(rows[4]).private, true); assert.equal(d.private, false);
  assert.equal(describeRoom({ roomId: 'x', clients: 1 }).max, CAPACITY, 'defaults to capacity 20'); assert.equal(describeRoom({ roomId: 'x', clients: 1 }).name, 'Find Enemy');
  assert.deepEqual(sortRooms(rows).map(r => r.id), ['d', 'b', 'e', 'a', 'c'], 'public joinable, then private, then full');
});

test('settings: sanitize clamps and cleans', () => {
  const s = sanitize({ name: '<img onerror=x> Bob_The_Builder_Extra', sens: 99, volume: -4, quality: 'ultra', bob: 0 });
  assert.match(s.name, /^[\w \-]{0,16}$/); assert.equal(s.sens, 3); assert.equal(s.volume, 0); assert.equal(s.quality, 'auto'); assert.equal(s.bob, false);
  assert.deepEqual(sanitize({}), DEFAULTS); assert.equal(sanitize({ sens: 'abc' }).sens, 1);
});
test('settings: persistence, corrupt data and unavailable storage never throw', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  assert.equal(saveSettings({ ...DEFAULTS, name: 'Ann', sens: 1.5 }, mem), true);
  assert.deepEqual(loadSettings(mem), { ...DEFAULTS, name: 'Ann', sens: 1.5 });
  mem.d['arena01.settings'] = '{not json'; assert.deepEqual(loadSettings(mem), DEFAULTS);
  assert.deepEqual(loadSettings(null), DEFAULTS);
  assert.equal(saveSettings(DEFAULTS, { setItem() { throw new Error('quota'); } }), false);
});
