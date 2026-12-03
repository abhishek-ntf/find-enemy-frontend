import { test, after } from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM stand-in: enough for Menu to build and render. (Real layout/CSS needs a browser.)
const mkEl = () => ({ style: {}, hidden: false, innerHTML: '', textContent: '', className: '', id: '', listeners: {}, children: [],
  addEventListener(t, f) { this.listeners[t] = f; }, appendChild(c) { this.children.push(c); }, setAttribute() {}, querySelector() { return null; }, focus() {}, remove() {} });
globalThis.document = { createElement: mkEl, body: mkEl() };
globalThis.location = { origin: 'https://arena.test', pathname: '/', reload() {} };
const { Menu } = await import('../src/ui/menu.js');
const { sortRooms } = await import('../src/multiplayer/rooms.js');
const { DEFAULTS } = await import('../src/ui/settings.js');

function make(extra = {}, settings = { ...DEFAULTS }) {
  const calls = [], rec = n => (...a) => { calls.push([n, ...a]); };
  const actions = { practice: rec('practice'), quickMatch: rec('quick'), joinRoom: rec('joinRoom'), createRoom: rec('createRoom'), startMatch: rec('start'), leaveRoom: rec('leave'),
    enter: rec('enter'), quitToMenu: rec('quit'), cancelConnect: rec('cancel'), listRooms: async () => [], saveSettings: s => { calls.push(['save', s]); return { ...settings, ...s }; }, ...extra };
  const menu = new Menu({ actions, settings, isTouch: false }); menu.calls = calls; return menu;
}
const click = (menu, dataset, disabled = false) => menu._click({ target: { closest: () => ({ dataset, disabled }) } });
const room = (o = {}) => ({ roomId: 'AbC123', roomName: 'Alice&Bob <arena>', meId: 'me', hostId: 'me', phase: 'lobby', capacity: 20, isPrivate: false, duration: 600, status: 'Connected', kind: 'ok',
  players: [{ id: 'me', name: 'Alice' }, { id: 'p2', name: 'Bob' }, { id: 'p3', name: '<b>Eve</b>', connected: false }], ...o });
const menus = [];
const mk = (...a) => { const m = make(...a); menus.push(m); return m; };
after(() => menus.forEach(m => m.hide()));

test('main menu: all required entries, callsign escaped', () => {
  const m = mk({}, { ...DEFAULTS, name: 'x" onfocus="alert(1)' });
  const h = m.html('main');
  for (const t of ['Play Online', 'Create Room', 'Join Room', 'Practice (offline)', 'Settings', 'Controls']) assert.ok(h.includes(t), t);
  assert.ok(h.includes('Find <b>Enemy</b>')); assert.ok(!h.includes('x" onfocus'), 'name is escaped'); assert.ok(h.includes('&quot;'));
});
test('create room form: visibility, match length, capacity note', () => {
  const h = mk().html('create');
  assert.ok(h.includes('value="public" checked') && h.includes('value="private"') && h.includes('10 min') && h.includes('Up to 20 players'));
});
test('join form: invite asks for a name, prefilled id is escaped', () => {
  const h = mk({}, { ...DEFAULTS, name: 'N"eo' }).html('join', { roomId: 'A"B', code: 'k4' });
  assert.ok(h.includes('You are invited') && h.includes('id="j-name"') && h.includes('value="N&quot;eo"'));
  assert.ok(h.includes('value="A&quot;B"') && h.includes('there is no room code') && !h.includes('id="j-code"'));
});
test('room browser: lists rooms, disables full/locked ones, escapes names, handles empty/error', () => {
  const m = mk(); m.rooms = sortRooms([
    { roomId: 'r1', clients: 20, maxClients: 20, metadata: { name: 'Full', phase: 'playing', duration: 600 } },
    { roomId: 'r2', clients: 4, maxClients: 20, metadata: { name: '<i>Fun</i>', phase: 'lobby', duration: 300 } }]);
  m.roomsState = 'ok'; const h = m._roomsHtml();
  assert.ok(h.indexOf('Fun') < h.indexOf('Full'), 'joinable first'); assert.ok(h.includes('&lt;i&gt;Fun') && !h.includes('<i>Fun'));
  assert.ok(h.includes('4/20') && h.includes('20/20')); assert.match(h, /data-id="r1"[^>]*disabled>Full/); assert.doesNotMatch(h, /data-id="r2"[^>]*disabled/);
  assert.ok(h.includes('>Join</') && h.includes('Public'));
  m.rooms = sortRooms([{ roomId: 'sec', clients: 1, maxClients: 20, metadata: { name: 'Secret', isPrivate: true } }]);
  const priv = m._roomsHtml(); assert.ok(priv.includes('Private') && priv.includes('data-act="joinroom"') && priv.includes('>Join</')); assert.ok(!priv.includes('placeholder="Code"'));
  m.rooms = []; assert.ok(m._roomsHtml().includes('No rooms right now')); m.roomsState = 'error'; m.roomsError = 'Cannot reach'; assert.ok(m._roomsHtml().includes('Cannot reach'));
  m.roomsState = 'loading'; assert.ok(m._roomsHtml().includes('Looking for rooms'));
});
test('room browser loads rooms from the session through actions.listRooms', async () => {
  const m = mk({ listRooms: async () => [{ roomId: 'z', clients: 1, maxClients: 20, metadata: { name: 'Z' } }] });
  m.show('online'); await new Promise(r => setTimeout(r, 5)); assert.equal(m.roomsState, 'ok'); assert.equal(m.rooms[0].id, 'z'); m.hide();
  const bad = mk({ listRooms: async () => { throw new Error('Failed to fetch'); } }); bad.show('online'); await new Promise(r => setTimeout(r, 5));
  assert.equal(bad.roomsState, 'error'); assert.match(bad.roomsError, /game server/i); bad.hide();
});
test('lobby (host): id, copy buttons, capacity, players, Start + Leave; escapes', () => {
  const m = mk(); m.setRoom(room()); const h = m.html('lobby');
  assert.ok(h.includes('AbC123') && h.includes('Copy invite link') && h.includes('Copy ID')); assert.ok(h.includes('Players 3/20') && h.includes('width:15%'));
  assert.ok(h.includes('HOST') && h.includes('YOU') && h.includes('RECONNECTING')); assert.ok(h.includes('data-act="start"') && h.includes('data-act="leave"'));
  assert.ok(h.includes('Alice&amp;Bob &lt;arena&gt;') && h.includes('&lt;b&gt;Eve') && !h.includes('<b>Eve')); assert.ok(h.includes('PUBLIC') && h.includes('10 min') && h.includes('Enter arena'));
});
test('lobby (guest): NO start button, waiting message; private badge', () => {
  const m = mk(); m.setRoom(room({ meId: 'p2', isPrivate: true })); const h = m.html('lobby');
  assert.ok(!h.includes('data-act="start"'), 'start is host-only'); assert.ok(h.includes('Waiting for the host')); assert.ok(h.includes('PRIVATE')); assert.ok(h.includes('data-act="leave"'));
});
test('lobby: phases and pause/resume wording', () => {
  const m = mk(); m.setRoom(room({ phase: 'playing' })); let h = m.html('lobby'); assert.ok(!h.includes('data-act="start"') && h.includes('Join the fight'));
  m.setRoom(room({ phase: 'ended' })); h = m.html('lobby'); assert.match(h, /data-act="enter" disabled/);
  m.setContext({ inGame: true }); m.setRoom(room()); h = m.html('lobby'); assert.ok(h.includes('>Resume<'));
});
test('loading, error, pause, settings, controls and about screens', () => {
  const m = mk();
  assert.ok(m.html('loading', { text: 'Creating room…' }).includes('Creating room…') && m.html('loading').includes('data-act="cancel"'));
  const e = m.html('error', { title: 'Room is full', message: 'No free slots', retry: () => {}, retryLabel: 'Try again' }); assert.ok(e.includes('Room is full') && e.includes('data-act="retry"') && e.includes('data-act="home"'));
  assert.ok(!m.html('error', { title: 'x' }).includes('data-act="retry"'));
  const p = m.html('pause'); assert.ok(p.includes('Resume') && p.includes('Quit to main menu'));
  const s = m.html('settings'); for (const id of ['s-sens', 's-vol', 's-q', 's-bob', 's-adapt', 's-name']) assert.ok(s.includes(id), id);
  const c = m.html('controls'); assert.ok(c.includes('<kbd>W A S D</kbd>') && c.includes('Crouch') && c.includes('Touch'));
  assert.ok(m.html('about').includes('server'));
});
test('settings: quality change shows the reload hint', () => {
  const m = mk(); m.settings = { ...DEFAULTS, quality: 'high' }; assert.ok(m.html('settings').includes('apply after a reload'));
  m.settings = { ...DEFAULTS }; assert.ok(!m.html('settings').includes('apply after a reload'));
});
test('clicks are routed to the real actions; disabled buttons do nothing', () => {
  const m = mk(); m.setRoom(room());
  click(m, { act: 'practice' }); click(m, { act: 'quick' }); click(m, { act: 'joinroom', id: 'R9' }); click(m, { act: 'start' }); click(m, { act: 'leave' });
  click(m, { act: 'enter' }); click(m, { act: 'quit' }); click(m, { act: 'cancel' }); click(m, { act: 'create' }); click(m, { act: 'joinroom', id: 'NO' }, true);
  assert.deepEqual(m.calls.map(c => c[0]), ['practice', 'quick', 'joinRoom', 'start', 'leave', 'enter', 'quit', 'cancel', 'createRoom']);
  assert.deepEqual(m.calls[2], ['joinRoom', 'R9']); assert.deepEqual(m.calls.at(-1)[1], { roomName: '', isPrivate: false, duration: 600 });
});
test('join by id validates input and parses invite links', () => {
  const m = mk(); m.screen = 'join'; m.data = { roomId: 'LinkId9' }; m._val = () => '';
  click(m, { act: 'joinid' }); assert.equal(m.calls.length, 0); assert.equal(m.screen, 'error'); assert.match(m.html(), /Enter a Room ID/);
  m.screen = 'join'; m._val = id => (id === '#j-id' ? 'https://arena.test/?join=LinkId9' : '');
  click(m, { act: 'joinid' }); assert.equal(m.calls.length, 0); assert.match(m.html(), /Enter your name/);
  m.screen = 'join'; m._val = id => (id === '#j-name' ? 'Neo' : id === '#j-id' ? 'https://arena.test/?join=LinkId9' : '');
  click(m, { act: 'joinid' });
  assert.deepEqual(m.calls[0], ['save', { ...DEFAULTS, name: 'Neo' }]);
  assert.deepEqual(m.calls[1], ['joinRoom', 'LinkId9']);
  assert.equal(m.settings.name, 'Neo');
});
test('navigation: Back returns to where you came from (main or pause)', () => {
  const m = mk(); m.show('main'); click(m, { go: 'settings' }); assert.equal(m.screen, 'settings'); click(m, { act: 'back' }); assert.equal(m.screen, 'main');
  m.show('pause'); click(m, { go: 'controls' }); click(m, { act: 'back' }); assert.equal(m.screen, 'pause');
  m.show('lobby'); click(m, { go: 'settings' }); click(m, { go: 'controls' }); click(m, { act: 'back' }); assert.equal(m.screen, 'lobby', 'sub-screen hopping keeps the origin');
});
test('callsign input is saved through actions.saveSettings', () => {
  const m = mk(); m._input({ target: { id: 'm-name', value: 'Neo' } }); assert.deepEqual(m.calls.at(-1), ['save', { ...DEFAULTS, name: 'Neo' }]); assert.equal(m.settings.name, 'Neo');
});
test('visibility + context: touch menu button and banner', () => {
  const m = mk(); const seen = []; m.onVisibility = v => seen.push(v);
  m.show('main'); assert.equal(m.visible, true); m.hide(); assert.equal(m.visible, false); assert.deepEqual(seen, [true, false]);
  m.banner('Connection lost'); assert.equal(m.bannerEl.hidden, false); m.banner(null); assert.equal(m.bannerEl.hidden, true);
});
