import * as THREE from 'three';
import { createScene } from './game/scene.js';
import { buildArena, ARENA } from './game/arena.js';
import { FPSControls } from './game/controls.js';
import { WeaponSystem } from './game/weapons.js';
import { Pickups } from './game/pickups.js';
import { WEAPONS } from './game/weaponConfig.js';
import { PlayerState, pickSpawn } from './game/player.js';
import { Match } from './game/match.js';
import { Sfx } from './game/audio.js';
import { FX } from './game/fx.js';
import { HUD } from './ui/hud.js';
import { Menu } from './ui/menu.js';
import { loadSettings, saveSettings, sanitize } from './ui/settings.js';
import { createTouchControls } from './ui/touch.js';
import { installRotateHint, isHandheld } from './ui/rotate.js';
import { installFullscreenButton } from './ui/fullscreen.js';
import { events, MSG } from './multiplayer/network.js';
import { NetSession } from './multiplayer/session.js';
import { RemotePlayers } from './multiplayer/remotePlayers.js';
import { friendlyError, parseRoomId, checkServerUrl, resolveServerUrl, ConfigError, CAPACITY } from './multiplayer/rooms.js';
import { SERVER_URL as CONFIGURED_SERVER_URL } from './environment.js';
import { DynamicResolution } from './game/perf.js';
import { buildGlbCharacterModel } from './game/weaponModels.js';

const params = new URLSearchParams(location.search);
const isTouch = isHandheld();
installRotateHint();
installFullscreenButton();
let settings = loadSettings();
const quality = params.get('q') || (settings.quality !== 'auto' ? settings.quality : isTouch ? 'low' : 'high');
// Local/LAN testing needs no configuration: the server address is derived from the address you opened the page with (e.g. http://192.168.1.5:5173 -> ws://192.168.1.5:2567)
// Server URL is controlled by frontend/src/environment.js.
const SERVER_URL = resolveServerUrl(CONFIGURED_SERVER_URL, { protocol: location.protocol, host: location.hostname });
const cfgProblem = checkServerUrl(SERVER_URL, { protocol: location.protocol, host: location.hostname });   // catches ws:// on https, localhost in production, missing env var
const FAR = { x: 1e6, y: 1e6, z: 1e6 };

function showWebGLError() {
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;inset:0;z-index:90;display:flex;align-items:center;justify-content:center;padding:24px;background:#14110f;color:#e8e2d6;font-family:system-ui,sans-serif;text-align:left';
  box.innerHTML = `<div style="max-width:560px;background:#1d1f23;border:1px solid #3a3f47;padding:24px;border-radius:8px">
    <h2 style="margin:0 0 10px;color:#ffb020">WebGL is off in this browser</h2>
    <p style="margin:0 0 12px;line-height:1.5;opacity:.9">Ubuntu Chrome refused to create a GPU context (<code>GL_VENDOR = Disabled</code>, <code>BindToCurrentSequence failed</code>). The game cannot draw until that browser process allows WebGL. Quit Chrome completely, then start it from a terminal:</p>
    <pre style="margin:0 0 12px;padding:10px 12px;background:#111;border-radius:4px;overflow:auto;font-size:13px">google-chrome --ignore-gpu-blocklist --enable-unsafe-swiftshader</pre>
    <ul style="margin:0 0 16px;padding-left:20px;line-height:1.6;opacity:.9">
      <li>Or open this same URL in Firefox.</li>
      <li>Chrome settings, System: turn on <b>Use graphics acceleration when available</b>, then relaunch.</li>
      <li>Open the GPU status page. WebGL must say <b>Hardware accelerated</b> or <b>Software only</b>, not Disabled.</li>
    </ul>
    <button onclick="location.reload()" style="padding:10px 20px;font:600 15px system-ui,sans-serif;background:#ffb020;color:#14110f;border:0;border-radius:4px;cursor:pointer">Reload page</button>
  </div>`;
  document.body.appendChild(box);
}

let gfx = null;
try {
  gfx = createScene(document.body, quality);
} catch {
  showWebGLError();
}
if (gfx) startApp(gfx);

function startApp({ renderer, scene, camera }) {
camera.near = 0.05; camera.updateProjectionMatrix(); scene.add(camera);
const arena = buildArena(scene);

const hud = new HUD(), sfx = new Sfx(), fx = new FX(scene, renderer, camera);
const controls = new FPSControls(camera, renderer.domElement, arena.colliders, ARENA);
const weapons = new WeaponSystem({ camera, controls, targets: arena.group.children, hud, sfx, fx });
const pickups = new Pickups(scene, { weapons, hud, sfx, fx, remote: false });
const touch = createTouchControls({ controls, weapons, pickups });
const remote = new RemotePlayers(scene);
const localCharacter = new THREE.Group(); scene.add(localCharacter);
let localCharacterGender = '', localMixer = null;
const dyn = new DynamicResolution({ max: renderer.getPixelRatio() });
if (isTouch) { const cap = Math.min(1, renderer.getPixelRatio()); renderer.setPixelRatio(cap); dyn.max = cap; dyn.ratio = cap; dyn.setEnabled(false); }

const ME = { id: 'local', name: 'You' };
const match = new Match({ duration: Number(params.get('t')) || 600 });
match.addPlayer(ME.id, ME.name);
const player = new PlayerState({ delay: 3 });

// App state. online = in (or joining) a server room; inGame = HUD + controls active (vs. menu background view).
let net = null, online = false, inGame = false, connectToken = 0, deadFor = 0, needSync = false, syncAcc = 0, sbOn = false;
const view = () => ({ roomId: '', roomName: '', meId: '', hostId: '', players: [], phase: 'lobby', capacity: CAPACITY, isPrivate: false, duration: 0, status: '', kind: '' });
let roomView = view();
const pauseScreen = () => (online ? 'lobby' : 'pause');
const myId = () => (online ? net.myId : ME.id);

function applySettings(s) {
  settings = sanitize(s); controls.cfg.sens = 0.0022 * settings.sens; controls.cfg.bob = settings.bob ? 1 : 0; sfx.setVolume(settings.volume);
  // Phones keep a fixed pixel ratio. Desktop still adapts, the way it used to.
  if (isTouch) dyn.setEnabled(false);
  else { const back = dyn.setEnabled(settings.adaptive); if (back) renderer.setPixelRatio(back); }
  ME.name = settings.name || 'You'; const r = match.players.get(ME.id); if (r) r.name = ME.name;
  hud.renderLeaderboard(match.ranking(), online ? net?.myId : ME.id);
  touch.setLayout(settings.layout);
  if (settings.gender !== localCharacterGender) {
    localCharacterGender = settings.gender;
    if (localMixer) { localMixer.stopAllAction(); localMixer = null; }
    while (localCharacter.children.length) localCharacter.remove(localCharacter.children[0]);
    buildGlbCharacterModel(settings.gender).then(model => {
      if (!model || settings.gender !== localCharacterGender) return;
      model.rotation.y = Math.PI; localCharacter.add(model);
      const idle = model.animations?.find(c => c.name.toLowerCase() === 'idle') || model.animations?.[0];
      if (idle) { localMixer = new THREE.AnimationMixer(model); localMixer.clipAction(idle).play(); localMixer.update(0.016); }
    });
  }
  return settings;
}
applySettings(settings);
if (params.has('debug')) { events.on(MSG.FIRE, e => console.log('fire', e.weapon)); window.game = { player, match, weapons, controls, pickups, remote, localCharacter, get net() { return net; }, get menu() { return menu; } }; }

const refreshScore = () => { const id = myId(); const r = match.players.get(id); if (r) hud.setScore(r.kills, r.deaths); hud.renderLeaderboard(match.ranking(), id); };
const canAct = () => inGame && !menu.visible && controls.enabled && player.alive && !match.ended;
const canFight = () => canAct() && (!online || net.phase !== 'ended');

// ---------- player state transitions (offline rules and server messages both end up here) ----------
function applySpawn(x, y, z, yaw) {
  controls.pos.set(x, y, z); controls.vel.set(0, 0, 0); controls.yaw = yaw; controls.pitch = 0;
  controls.pendingPitch = controls.pendingYaw = 0; controls.dead = false; controls.deadT = 0;
  controls.crouching = false; controls.eye = controls.cfg.eye; controls.onGround = false;
  player.alive = true; player.health = player.max; weapons.reset(); weapons.hidden = !inGame;
  hud.setDead(false); hud.setHealth(player.health); hud.prompt(null); pickups.near = null;
}
function spawnPlayer(avoid = []) { const s = pickSpawn(arena.spawns, avoid); applySpawn(s.x, 0, s.z, s.ry); }
function showDeath(text) {
  if (controls.dead) return;
  player.alive = false; weapons.cancel(); weapons.hidden = true; controls.dead = true; deadFor = 0;
  hud.setHealth(0); hud.prompt(null); hud.setDead(true, text); hud.setRespawn(player.delay);
}
/** Fresh local state (used when starting practice, joining a room, or leaving). */
function resetGame() {
  remote.clear(); weapons.cancel(); hud.hideEnd(); hud.setDead(false); hud.kf.innerHTML = ''; hud.prompt(null); showSb(false);
  match.ended = false; match.players = new Map([[ME.id, { id: ME.id, name: ME.name, kills: 0, deaths: 0 }]]); match.restart();
  player.reset(); spawnPlayer(); refreshScore(); hud.setTime(match.timeLeft);
}
function setInGame(on) {
  inGame = on; hud.setVisible(on); weapons.hidden = !on || controls.dead; menu.setContext({ inGame: on }); syncTouch();
}
const syncTouch = () => touch.show(isTouch && inGame && !menu.visible);

// ---------- offline practice rules ----------
player.onDamage = () => { hud.setHealth(player.health); hud.damage(); };
player.onDeath = (attacker, weaponId) => {
  weapons.cancel(); const d = weapons.drop(); if (d && d.id === 'rifle') pickups.spawnDrop(d, controls.pos, controls.yaw);
  match.recordDeath(ME.id, attacker?.id ?? null, weaponId); showDeath(attacker ? `Eliminated by ${attacker.name}` : 'You died');
};
player.onTick = sec => hud.setRespawn(sec);
player.onRespawn = () => spawnPlayer([{ x: controls.pos.x, z: controls.pos.z }]);
match.onKill = ({ killer, victim, weapon }) => {
  hud.killFeed({ killer: killer?.name, victim: victim?.name ?? '?', weaponName: WEAPONS[weapon]?.name, mine: killer?.id === ME.id ? 'kill' : victim?.id === ME.id ? 'death' : '' });
  refreshScore();
};
match.onEnd = () => { weapons.cancel(); document.exitPointerLock?.(); showSb(false); if (inGame) hud.showEnd(match.ranking(), ME.id, { restart: true }); };
hud.onPlayAgain = () => { match.restart(); player.reset(); spawnPlayer(); hud.hideEnd(); hud.setDead(false); refreshScore(); enter(); };
hud.onLeave = () => (online ? actions.leaveRoom() : actions.quitToMenu());

// ---------- online: server messages -> game (existing Phase 7 handlers; they ignore stale events once we've left) ----------
const pushView = patch => { Object.assign(roomView, patch); menu.setRoom(roomView); };
function syncPlayers() {
  const st = net.room.state, rows = [];
  st.players.forEach((p, id) => rows.push({ id, name: p.name, kills: p.kills, deaths: p.deaths, connected: p.connected }));
  match.players = new Map(rows.map(r => [r.id, r])); refreshScore();
  pushView({ players: rows, hostId: st.hostId, meId: net.myId, roomName: st.roomName, capacity: st.capacity, isPrivate: st.isPrivate, duration: st.duration });
  if (sbOn) hud.renderScoreboard(match.ranking(), net.myId);
}
const updateTime = () => { if (net.phase === 'playing') hud.setTime(net.room.state.timeLeft); else hud.setTime(0, net.phase === 'lobby' ? 'WARM-UP (No Damage)' : '0:00'); };
let warmupNoteAt = 0;
const rawHandlers = {
  onWelcome: m => pushView({ meId: m.id, phase: m.phase, capacity: m.capacity }),
  onRespawn: m => applySpawn(m.x, m.y, m.z, m.yaw),
  onCorrect: m => { controls.pos.set(m.x, m.y, m.z); controls.vel.set(0, 0, 0); },
  onInv: m => weapons.applyInventory(m),
  onFireDenied: m => weapons.applyInventory(m.inv),
  onHit: m => {
    hud.hitMarker(m.killed); sfx.hit();
    if (m.warmup && performance.now() - warmupNoteAt > 3000) {
      warmupNoteAt = performance.now();
      hud.notify(net.room?.state?.hostId === net.myId ? 'Warm-up (no damage) — press Esc & Start match!' : 'Warm-up (no damage) — waiting for host to start');
    }
  },
  onDamage: m => { if (controls.dead) return; hud.setHealth(m.health); hud.damage(); },
  onShot: m => {
    remote.tracer(m.o, m.p);
    const dist = Math.hypot(m.o[0] - camera.position.x, m.o[2] - camera.position.z), reach = Math.hypot(m.p[0] - m.o[0], m.p[1] - m.o[1], m.p[2] - m.o[2]);
    if (WEAPONS[m.weapon] && reach < WEAPONS[m.weapon].range - 1) fx.impact(new THREE.Vector3(...m.p), new THREE.Vector3(-m.d[0], -m.d[1], -m.d[2]).normalize());
    if (dist < 90 && WEAPONS[m.weapon]) sfx.shot(WEAPONS[m.weapon].sound, Math.max(0.05, 0.6 * (1 - dist / 90)));
  },
  onKill: m => {
    hud.killFeed({ killer: m.killerName, victim: m.victimName, weaponName: WEAPONS[m.weapon]?.name, mine: m.killer === net.myId ? 'kill' : m.victim === net.myId ? 'death' : '' });
    if (m.victim === net.myId) showDeath(m.killerName ? `Eliminated by ${m.killerName}` : 'You died');
  },
  onPickup: (id, pk) => pickups.upsertRemote(id, pk.weapon, pk.x, pk.y, pk.z, pk.active),
  onPickupRemove: id => pickups.removeRemote(id),
  onPickupOk: m => pickups.confirm(m),
  onPickupDenied: m => { if (m.reason === 'full') hud.notify('Ammo full'); },
  onShout: m => hud.notify(`${m.name}: ${m.text}`),
  onPhase: v => { pushView({ phase: v }); if (v !== 'ended') { match.ended = false; hud.hideEnd(); } updateTime(); },
  onTime: updateTime,
  onHost: v => pushView({ hostId: v }),
  onMatchStart: () => hud.notify('Match started — fight!'),
  onMatchEnd: m => { match.ended = true; weapons.cancel(); document.exitPointerLock?.(); showSb(false); if (inGame) hud.showEnd(m.ranking, net.myId, { restart: false, leave: true }); },
  onLobby: () => { match.ended = false; hud.hideEnd(); hud.setDead(false); if (inGame) menu.show('lobby'); },
  onPlayerAdd: (id, p) => { if (id !== net.myId) remote.upsert(id, p); needSync = true; },
  onPlayerChange: (id, p) => { if (id !== net.myId) remote.upsert(id, p); else if (!controls.dead) hud.setHealth(p.health); needSync = true; },
  onPlayerRemove: id => { remote.remove(id); needSync = true; },
  onStatus: s => {
    if (s.startsWith('reconnecting')) { menu.banner(`Connection lost — ${s}…`); pushView({ status: 'Reconnecting…', kind: 'error' }); }
    else if (s === 'reconnected') { menu.banner(null); hud.notify('Reconnected'); pushView({ status: '', kind: '' }); }
  },
  onError: text => { menu.banner(text); setTimeout(() => menu.banner(null), 6000); },
  onLeave: (code, unexpected) => {
    leaveCleanup(); menu.banner(null);
    menu.show('error', code === 4002 ? { title: 'Disconnected', message: 'The server disconnected you for sending too many messages.' }
      : unexpected ? { title: 'Disconnected from the server', message: 'The connection was lost and could not be restored.' } : { title: 'The room was closed', message: 'The server closed this room.' });
  },
};
const handlers = Object.fromEntries(Object.entries(rawHandlers).map(([k, fn]) => [k, (...a) => { if (online) fn(...a); }]));   // ignore late events after leaving
net = new NetSession({ url: SERVER_URL, handlers });
pickups.sendPickup = id => net.sendPickup(id);

// ---------- app flow ----------
function enter() {   // must run inside a click/tap (pointer lock needs a user gesture)
  sfx.resume(); setInGame(true); menu.hide(); weapons.hidden = controls.dead;
  if (online && net.phase === 'lobby') hud.notify(net.room?.state?.hostId === net.myId ? 'Warm-up (no damage) — press Esc & Start match to fight!' : 'Warm-up (no damage) — waiting for host to start');
  if (isTouch) controls.touchMode = true; else controls.lock();
}
function leaveCleanup() {
  online = false; setInGame(false); pickups.setRemote(false); roomView = view(); menu.setRoom(null); menu.setContext({ online: false }); resetGame();
  document.exitPointerLock?.();
}
async function joinFlow(label, connectFn, retry) {
  const token = ++connectToken;
  resetGame(); setInGame(false); online = true; pickups.setRemote(true); roomView = view(); menu.setRoom(roomView); menu.setContext({ online: true });
  menu.show('loading', { text: label });
  try {
    if (cfgProblem) throw new ConfigError(cfgProblem);
    const room = await connectFn();
    if (token !== connectToken) { if (net.room === room) net.leave(); return; }   // cancelled while connecting
    pushView({ roomId: room.roomId, meId: net.myId, status: 'Connected', kind: 'ok' }); menu.show('lobby');
  } catch (e) {
    if (token !== connectToken) return;
    const fe = friendlyError(e); leaveCleanup(); menu.show('error', { ...fe, retry, retryLabel: 'Try again' });
  }
}
const actions = {
  sound: () => { sfx.resume(); sfx.click(0, 1.3); },
  practice: () => { leaveCleanup(); resetGame(); enter(); },
  quickMatch: () => joinFlow('Finding a match…', () => net.connect({ mode: 'quick', name: settings.name, gender: settings.gender }), () => actions.quickMatch()),
  createRoom: o => joinFlow('Creating room…', () => { const gender = o.gender || settings.gender; settings = applySettings({ ...settings, gender }); saveSettings(settings); return net.connect({ mode: 'create', name: settings.name, gender, roomName: o.roomName, isPrivate: o.isPrivate, duration: o.duration }); }, () => actions.createRoom(o)),
  joinRoom: id => joinFlow('Joining room…', () => net.connect({ mode: 'join', roomId: id, name: settings.name, gender: settings.gender }), () => actions.joinRoom(id)),
  listRooms: () => (cfgProblem ? Promise.reject(new ConfigError(cfgProblem)) : net.listRooms()),
  startMatch: () => net.start(),
  enter,
  openPause: () => menu.show(pauseScreen()),
  arrangeControls: () => {
    const screen = menu.screen, playing = inGame;
    menu.hide(); menu.setAdjusting(true); touch.show(true);
    touch.edit(true, { onDone: layout => {
      touch.edit(false); menu.setAdjusting(false);
      settings = applySettings({ ...settings, layout }); saveSettings(settings);
      if (playing) syncTouch(); else { touch.show(false); menu.show(screen); }
    } });
  },
  leaveRoom: () => { connectToken++; net.leave(); leaveCleanup(); menu.banner(null); menu.show('main'); },
  quitToMenu: () => { leaveCleanup(); menu.show('main'); },
  cancelConnect: () => { connectToken++; net.leave(); leaveCleanup(); menu.show('main'); },
  saveSettings: s => { const v = applySettings(s); saveSettings(v); return v; },
};
const menu = new Menu({ actions, settings, isTouch });
menu.onVisibility = syncTouch;

// ---------- input ----------
function drop() {
  const d = weapons.drop(); if (!d) return;
  if (!online) pickups.spawnDrop(d, controls.pos, controls.yaw);   // online: the server spawns the drop
  hud.notify(`Dropped ${WEAPONS[d.id].name}`);
}
const gameFocus = () => inGame && !menu.visible && controls.enabled;
addEventListener('mousedown', e => {
  if (!controls.locked || !canAct()) return; sfx.resume();
  if (e.button === 0) { if (canFight()) { weapons.trigger = true; weapons.pressed = true; } }
  else if (e.button === 2) weapons.setAds(true);
});
addEventListener('mouseup', e => { if (e.button === 0) weapons.trigger = false; else if (e.button === 2) weapons.ads = false; });
addEventListener('contextmenu', e => { if (gameFocus()) e.preventDefault(); });
function showSb(on) { sbOn = on; if (on) hud.renderScoreboard(match.ranking(), myId()); hud.showScoreboard(on); }
addEventListener('keydown', e => {
  if (e.code === 'Tab') { if (gameFocus()) { e.preventDefault(); if (!match.ended) showSb(true); } return; }   // Tab keeps working inside menus
  if (!canFight() || e.repeat) return;
  if (e.code === 'Digit1') weapons.selectSlot(1); else if (e.code === 'Digit2') weapons.selectSlot(2);
  else if (e.code === 'KeyR') weapons.reload(); else if (e.code === 'KeyE') pickups.tryPickup(); else if (e.code === 'KeyG') drop();
  else if (e.code === 'KeyY' && online) { const text = window.prompt('Shout'); if (text) net.sendShout(text); }
});
addEventListener('keyup', e => { if (e.code === 'Tab') showSb(false); });
addEventListener('pagehide', () => net.leave());
document.addEventListener('pointerlockerror', () => { if (inGame && !menu.visible) menu.show(pauseScreen()); });
controls.onLockChange = locked => {
  weapons.trigger = false; weapons.ads = false; if (locked) return;
  showSb(false); if (inGame && !match.ended && !menu.visible) menu.show(pauseScreen());   // Esc -> pause / lobby panel
};

// ---------- start: main menu (or deep link) ----------
setInGame(false); menu.show('main'); hud.setTime(0, 'LOBBY');
if (params.has('join')) menu.show('join', { roomId: parseRoomId(params.get('join')) });          // invite link: ask for a name, then Join
else if (params.has('online')) actions.quickMatch();
else if (params.has('create')) actions.createRoom({ roomName: params.get('roomName') || '', isPrivate: params.has('private'), duration: Number(params.get('t')) || 600 });

// ---------- main loop ----------
const stats = document.getElementById('stats'), clock = new THREE.Clock(); let acc = 0, frames = 0, sbAcc = 0;
renderer.setAnimationLoop(() => {
  const raw = clock.getDelta(), dt = Math.min(raw, 0.1), t = clock.elapsedTime;
  if (!isTouch) { const pr = dyn.tick(raw); if (pr) renderer.setPixelRatio(pr); }
  const playing = inGame && !menu.visible && controls.enabled && !match.ended;
  if (playing) {
    localCharacter.visible = false;
    controls.update(dt);
    if (!online) { player.update(dt); match.update(dt); hud.setTime(match.timeLeft); }
    else if (player.alive && net.connected) net.tick(dt, () => controls.getState());
    if (sbOn && (sbAcc += dt) > 0.5) { sbAcc = 0; hud.renderScoreboard(match.ranking(), myId()); }
  } else if (!inGame) {   // menu background: slow fly-around of the arena
    localCharacter.visible = true;
    localCharacter.position.set(5, 0, 4);
    localCharacter.rotation.y = -camera.rotation.y;
    localMixer?.update(dt);
    weapons.hidden = true;
    const a = t * 0.06;
    camera.position.set(Math.cos(a) * 54, 15 + Math.sin(t * 0.3) * 2, Math.sin(a) * 38); camera.lookAt(0, 3, 0);
  }
  if (online) {
    if (inGame && controls.dead) { deadFor += dt; hud.setRespawn(Math.max(0, player.delay - deadFor)); }
    if (needSync && net.room && (syncAcc += dt) > 0.2) { syncAcc = 0; needSync = false; syncPlayers(); }
    remote.update(dt, camera.position);
  }
  weapons.update(dt, t); pickups.update(dt, t, inGame && player.alive ? controls.pos : FAR); fx.update(dt);
  renderer.render(scene, camera);
  acc += dt; frames++;
  if (acc > 0.5) { stats.textContent = `${Math.round(frames / acc)} fps · ${renderer.info.render.calls} draws · ${quality} ${dyn.ratio.toFixed(2)}x${online ? ` · online ${net.connected ? '✓' : '✗'}` : ''}`; acc = frames = 0; }
});
}
