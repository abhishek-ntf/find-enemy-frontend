import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NetSession } from '../src/multiplayer/session.js';
import { events, MSG } from '../src/multiplayer/network.js';

function fakeRoom(id = 'ROOM1', sessionId = 's1') {
  const msg = {}, leaveCbs = [];
  return {
    roomId: id, sessionId, reconnectionToken: 'tok-' + id, sent: [], left: false,
    onMessage(t, fn) { msg[t] = fn; }, send(t, m) { this.sent.push([t, m]); }, onLeave(fn) { leaveCbs.push(fn); },
    onStateChange: { once() {} }, state: { players: { onAdd() {}, onRemove() {} }, pickups: { onAdd() {}, onRemove() {} }, listen() {} },
    leave() { this.left = true; }, _drop(code) { leaveCbs.forEach(f => f(code)); }, _msg(t, m) { msg[t]?.(m); },
  };
}
function setup({ reconnect } = {}) {
  const calls = [], rows = [{ roomId: 'r1', clients: 2, maxClients: 20, metadata: { name: 'One' } }];
  const log = { status: [], leave: [], error: [] };
  const client = {
    getAvailableRooms: async g => { calls.push(['list', g]); return rows; },
    create: async (g, o) => { calls.push(['create', g, o]); return fakeRoom('NEW'); },
    joinById: async (id, o) => { calls.push(['join', id, o]); if (id === 'FULL') throw new Error('room "FULL" is locked'); return fakeRoom(id); },
    joinOrCreate: async (g, o) => { calls.push(['quick', g, o]); return fakeRoom('QUICK'); },
    reconnect: reconnect || (async () => { throw new Error('nope'); }),
  };
  let made = 0;
  const session = new NetSession({ url: 'ws://x', reconnectDelayMs: 1, clientFactory: async () => { made++; return client; },
    handlers: { onStatus: s => log.status.push(s), onLeave: (c, u) => log.leave.push([c, u]), onWelcome: m => log.welcome = m } });
  return { session, calls, log, rows, made: () => made };
}

test('listRooms uses the shared client (created once) and returns the server listing', async () => {
  const { session, calls, rows, made } = setup();
  assert.deepEqual(await session.listRooms(), rows); await session.listRooms();
  assert.equal(made(), 1); assert.deepEqual(calls[0], ['list', 'ffa']);
});
test('connect: create / join / quick call the right Colyseus API with the options', async () => {
  const { session, calls } = setup();
  let r = await session.connect({ mode: 'create', name: 'Ann', roomName: 'Fun', isPrivate: true, duration: 300 });
  assert.equal(r.roomId, 'NEW'); assert.deepEqual(calls.at(-1), ['create', 'ffa', { name: 'Ann', roomName: 'Fun', isPrivate: true, duration: 300 }]);
  assert.equal(session.connected, true); assert.equal(session.myId, 's1');
  await session.connect({ mode: 'join', roomId: 'XYZ', name: 'Bo' }); assert.deepEqual(calls.at(-1), ['join', 'XYZ', { name: 'Bo', roomName: undefined, isPrivate: undefined, duration: undefined }]);
  await session.connect({ mode: 'quick', name: 'Cy' }); assert.deepEqual(calls.at(-1), ['quick', 'ffa', { name: 'Cy', roomName: undefined, isPrivate: false, duration: undefined }]);
});
test('connect failure (e.g. full room) rejects and leaves the session disconnected', async () => {
  const { session } = setup();
  await assert.rejects(session.connect({ mode: 'join', roomId: 'FULL' }), /locked/); assert.equal(session.connected, false);
});
test('joining a second room leaves the first; the stale room cannot disturb the session', async () => {
  const { session, log } = setup();
  const first = await session.connect({ mode: 'join', roomId: 'A' }); const second = await session.connect({ mode: 'join', roomId: 'B' });
  assert.equal(first.left, true); assert.equal(session.room, second);
  await first._drop(1006); await new Promise(r => setTimeout(r, 20));
  assert.equal(session.room, second, 'still on the second room'); assert.deepEqual(log.leave, [], 'no leave callback for the replaced room');
});
test('leave(): silent, disconnects, stops forwarding intent', async () => {
  const { session, log } = setup(); const room = await session.connect({ mode: 'create' });
  events.emit(MSG.FIRE, { weapon: 'pistol', dir: [0, 0, -1] }); assert.equal(room.sent.filter(m => m[0] === 'fire').length, 1);
  session.leave(); assert.equal(room.left, true); assert.equal(session.connected, false);
  events.emit(MSG.FIRE, { weapon: 'pistol', dir: [0, 0, -1] }); assert.equal(room.sent.filter(m => m[0] === 'fire').length, 1, 'no more sends');
  room._drop(1000); await new Promise(r => setTimeout(r, 5)); assert.deepEqual(log.leave, [], 'user-initiated leave does not call onLeave');
  const again = await session.connect({ mode: 'join', roomId: 'B' }); assert.equal(session.room, again, 'can join another room afterwards');
  session.leave();
});
test('server closes the room cleanly -> onLeave(code, false)', async () => {
  const { session, log } = setup(); const room = await session.connect({ mode: 'quick' });
  await session._left(room, 1000); assert.deepEqual(log.leave, [[1000, false]]);
});
test('dropped connection: reconnects with the token and resumes', async () => {
  const replacement = fakeRoom('A', 's9'); let n = 0, token;
  const { session, log } = setup({ reconnect: async t => { token = t; if (++n < 3) throw new Error('retry'); return replacement; } });
  const room = await session.connect({ mode: 'join', roomId: 'A' });
  await session._left(room, 1006);
  assert.equal(token, 'tok-A'); assert.equal(session.room, replacement); assert.equal(session.myId, 's9');
  assert.deepEqual(log.status.filter(s => s !== 'connected'), ['reconnecting (1/5)', 'reconnecting (2/5)', 'reconnecting (3/5)', 'reconnected']);
  assert.deepEqual(log.leave, []);
});
test('dropped connection: gives up after 5 attempts -> onLeave(code, true)', async () => {
  const { session, log } = setup(); const room = await session.connect({ mode: 'join', roomId: 'A' });
  await session._left(room, 1006);
  assert.equal(log.status.filter(s => s.startsWith('reconnecting')).length, 5); assert.deepEqual(log.leave, [[1006, true]]); assert.equal(session.connected, false);
});
test('leaving while a reconnect is in progress cancels it', async () => {
  const { session, log } = setup(); const room = await session.connect({ mode: 'join', roomId: 'A' });
  const p = session._left(room, 1006); session.leave(); await p;
  assert.deepEqual(log.leave, [], 'no error screen after the user already left'); assert.equal(session.connected, false);
});
test('server messages reach handlers; start/pickup/state go out in protocol shape', async () => {
  const { session, log } = setup(); const room = await session.connect({ mode: 'create' });
  room._msg('welcome', { id: 's1', host: true }); assert.equal(log.welcome.host, true);
  session.start(); session.sendPickup('w3'); session.tick(0.06, () => ({ x: 1, y: 0, z: 2, yaw: 0.5, pitch: 0.1, crouch: false, extra: 9 }));
  assert.deepEqual(room.sent.map(m => m[0]), ['start', 'pickup', 'state']);
  assert.deepEqual(room.sent[2][1], { x: 1, y: 0, z: 2, yaw: 0.5, pitch: 0.1, crouch: false });
  session.leave();
});

test('server kick (4002 flood) and consented close (4000): no reconnect attempts', async () => {
  const { session, log } = setup(); const room = await session.connect({ mode: 'join', roomId: 'A' });
  await session._left(room, 4002); assert.deepEqual(log.leave, [[4002, true]]); assert.equal(log.status.filter(s => s.startsWith('reconnecting')).length, 0);
  const r2 = await session.connect({ mode: 'join', roomId: 'B' }); await session._left(r2, 4000); assert.deepEqual(log.leave.at(-1), [4000, false]);
});
