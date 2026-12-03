import './menu.css';
import { CAPACITY, friendlyError, inviteLink, parseRoomId, phaseLabel, sortRooms } from '../multiplayer/rooms.js';
import { sanitize } from './settings.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DURATIONS = [[180, '3 min'], [300, '5 min'], [600, '10 min'], [900, '15 min']];
const KEYS = [['W A S D', 'Move'], ['Mouse', 'Look'], ['Left click', 'Fire'], ['Right click (hold)', 'Aim down sights'], ['Space (hold)', 'Keep jumping'], ['Shift', 'Sprint'],
  ['Ctrl / C', 'Crouch'], ['R', 'Reload'], ['1 / 2', 'Pistol / Assault Rifle'], ['E', 'Pick up weapon'], ['G', 'Drop weapon'], ['Tab (hold)', 'Scoreboard'], ['Esc', 'Pause / menu']];
const SUB = new Set(['online', 'create', 'join', 'settings', 'controls', 'about']);

/**
 * Menu system: main menu, room browser, create/join forms, settings, controls, lobby, loading and error screens.
 * It only renders and reports intent through `actions`; all networking is done by the existing NetSession (via main.js).
 */
export class Menu {
  constructor({ actions, settings, isTouch = false }) {
    this.a = actions; this.settings = settings; this.isTouch = isTouch; this.appliedQuality = settings.quality;
    this.screen = 'main'; this.data = {}; this.prev = 'main'; this.ctx = { inGame: false, online: false };
    this.room = null; this.rooms = []; this.roomsState = 'idle'; this.roomsError = ''; this.visible = false; this.adjusting = false; this.onVisibility = null;
    this._timer = null; this._rtoken = 0;

    const mk = (id, cls) => { const e = document.createElement('div'); e.id = id; if (cls) e.className = cls; document.body.appendChild(e); return e; };
    this.root = mk('menu'); this.root.hidden = true; this.bannerEl = mk('mbanner'); this.bannerEl.hidden = true;
    this.btn = document.createElement('button'); this.btn.id = 'mbtn'; this.btn.textContent = '☰'; this.btn.hidden = true; this.btn.setAttribute('aria-label', 'Menu');
    this.btn.addEventListener('click', () => this.a.openPause?.()); document.body.appendChild(this.btn);
    this.adj = document.createElement('button'); this.adj.id = 'adjbtn'; this.adj.type = 'button'; this.adj.textContent = 'Adjust'; this.adj.hidden = true; this.adj.setAttribute('aria-label', 'Adjust controls');
    this.adj.addEventListener('click', () => this.a.arrangeControls?.()); document.body.appendChild(this.adj);

    this.root.addEventListener('click', e => this._click(e));
    this.root.addEventListener('input', e => this._input(e));
    this.root.addEventListener('keydown', e => this._key(e));
  }

  // ---------- public API ----------
  show(screen, data = {}) {
    if (SUB.has(screen) && !SUB.has(this.screen)) this.prev = this.screen;   // where "Back" returns to
    this.screen = screen; this.data = data; this.visible = true; this.root.hidden = false; this.btn.hidden = true; this.adj.hidden = true;
    this._render(); this._timers(); this.onVisibility?.(true);
    if (!this.isTouch) this.root.querySelector?.('.btn.primary:not([disabled]), input')?.focus?.();
  }
  hide() { this.visible = false; this.root.hidden = true; this._timers(); this._hudButtons(); this.onVisibility?.(false); }
  setContext(ctx) { Object.assign(this.ctx, ctx); this._hudButtons(); if (this.visible) this._render(); }
  _hudButtons() { const on = this.isTouch && this.ctx.inGame && !this.visible && !this.adjusting; this.btn.hidden = !on; this.adj.hidden = !on; }
  setAdjusting(on) { this.adjusting = on; this._hudButtons(); }
  /** Live room data from the server state (players, host, phase, capacity…). */
  setRoom(view) { this.room = view; if (this.visible && this.screen === 'lobby') this._render(); }
  banner(text) { this.bannerEl.textContent = text || ''; this.bannerEl.hidden = !text; }
  back() { this.show(SUB.has(this.prev) ? 'main' : this.prev); }

  // ---------- templates (pure: return HTML strings) ----------
  html(screen = this.screen, d = this.data) {
    const t = this['_t_' + screen]; return `<div class="mwrap"><div class="mcol">${this._logo(screen)}${t ? t.call(this, d) : ''}</div></div>`;
  }
  _logo(screen) {
    const small = screen !== 'main';
    return `<h1 class="logo${small ? ' small' : ''}">Find <b>Enemy</b></h1>${small ? '' : '<p class="tag">Free-for-all · up to 20 players · browser FPS</p>'}`;
  }
  _head(title) { return `<div class="mhead"><button class="btn sm" data-act="back">‹ Back</button><h2>${esc(title)}</h2></div>`; }

  _t_main() {
    return `<div class="mpanel callsign"><label>Callsign<input id="m-name" maxlength="16" autocomplete="off" placeholder="Player" value="${esc(this.settings.name)}"></label></div>
    <nav class="mlist">
      <button class="btn primary" data-go="online">Play Online</button>
      <button class="btn" data-go="create">Create Room</button>
      <button class="btn" data-go="join">Join Room</button>
      <button class="btn" data-act="practice">Practice (offline)</button>
      <button class="btn" data-go="settings">Settings</button>
      <button class="btn" data-go="controls">Controls</button>
      <button class="btn" data-go="about">About</button>
      ${this.isTouch ? '<button class="btn wide" data-act="arrange">Adjust controls</button>' : ''}
    </nav>`;
  }
  _t_pause() {
    return `<h2 class="ptitle">Paused</h2><nav class="mlist">
      <button class="btn primary" data-act="enter">Resume</button>
      <button class="btn" data-go="settings">Settings</button><button class="btn" data-go="controls">Controls</button>
      ${this.isTouch ? '<button class="btn wide" data-act="arrange">Adjust controls</button>' : ''}
      <button class="btn danger" data-act="quit">Quit to main menu</button></nav>`;
  }
  _t_online() {
    return `${this._head('Play Online')}<button class="btn primary" data-act="quick">Quick match</button>
      <div class="mpanel"><div class="rhead"><b>Rooms</b><button class="btn sm" data-act="refresh">Refresh</button></div>
      <p class="hint">Public and private rooms are both listed. Press Join — no room code.</p>
      <div id="rooms">${this._roomsHtml()}</div></div>`;
  }
  _roomsHtml() {
    if (this.roomsState === 'loading' && !this.rooms.length) return '<div class="rmsg"><span class="spinner"></span> Looking for rooms…</div>';
    if (this.roomsState === 'error') return `<div class="rmsg err">${esc(this.roomsError)}</div>`;
    if (!this.rooms.length) return '<div class="rmsg">No rooms right now. Create one, or press Quick match.</div>';
    return this.rooms.map(r => `<div class="room${r.private ? ' private' : ''}${r.full ? ' full' : ''}"><div class="rn">${esc(r.name)}<small>${r.private ? 'Private' : 'Public'} · ${esc(r.phaseLabel)}${r.minutes ? ` · ${r.minutes} min` : ''}</small></div>
      <div class="rp">${r.players}/${r.max}</div><button class="btn sm" data-act="joinroom" data-id="${esc(r.id)}"${r.joinable ? '' : ' disabled'}>${r.full ? 'Full' : 'Join'}</button></div>`).join('');
  }
  _t_create() {
    const name = this.settings.name ? `${this.settings.name}'s arena` : 'My arena';
    return `${this._head('Create Room')}<div class="mpanel form">
      <label>Room name<input id="c-name" maxlength="16" value="${esc(name.slice(0, 16))}"></label>
      <fieldset><legend>Visibility</legend>
        <label class="opt"><input type="radio" name="c-vis" value="public" checked> Public <small>anyone in the list can join</small></label>
        <label class="opt"><input type="radio" name="c-vis" value="private"> Private <small>listed too, but quick match will not pick it</small></label></fieldset>
      <label>Match length<select id="c-dur">${DURATIONS.map(([s, l]) => `<option value="${s}"${s === 600 ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Character<select id="c-gender"><option value="male"${this.settings.gender === 'male' ? ' selected' : ''}>Male</option><option value="female"${this.settings.gender === 'female' ? ' selected' : ''}>Female</option></select></label>
      <p class="hint">Up to ${CAPACITY} players · Free For All · you will be the host.</p></div>
      <button class="btn primary" data-act="create">Create room</button>`;
  }
  _t_join(d = {}) {
    return `${this._head(d.roomId ? 'You are invited' : 'Join Room')}<div class="mpanel form">
      <label>Your name<input id="j-name" maxlength="16" autocomplete="off" placeholder="Player" value="${esc(this.settings.name)}"></label>
      <label>Room ID or invite link<input id="j-id" maxlength="200" autocomplete="off" spellcheck="false" placeholder="Paste a Room ID or invite link" value="${esc(d.roomId || '')}"></label>
      <p class="hint">Type the name other players should see. The invite link is enough — there is no room code.</p></div>
      <button class="btn primary" data-act="joinid">Join room</button>`;
  }
  _t_settings() {
    const s = this.settings, qn = s.quality !== this.appliedQuality;
    return `${this._head('Settings')}<div class="mpanel form">
      <label>Callsign<input id="s-name" maxlength="16" autocomplete="off" value="${esc(s.name)}"></label>
      <label>Character<select id="s-gender"><option value="male"${s.gender === 'male' ? ' selected' : ''}>Male</option><option value="female"${s.gender === 'female' ? ' selected' : ''}>Female</option></select></label>
      <label>Mouse / look sensitivity <output id="o-sens">${s.sens.toFixed(2)}×</output><input id="s-sens" type="range" min="0.2" max="3" step="0.05" value="${s.sens}"></label>
      <label>Volume <output id="o-vol">${Math.round(s.volume * 100)}%</output><input id="s-vol" type="range" min="0" max="1" step="0.05" value="${s.volume}"></label>
      <label>Graphics quality<select id="s-q">${['auto', 'low', 'medium', 'high'].map(q => `<option value="${q}"${q === s.quality ? ' selected' : ''}>${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}</select></label>
      ${qn ? '<p class="hint warn">Quality changes apply after a reload.</p><button class="btn sm" data-act="reload">Reload now</button>' : ''}
      <label class="opt"><input id="s-bob" type="checkbox"${s.bob ? ' checked' : ''}> Head bob</label>
      <label class="opt"><input id="s-adapt" type="checkbox"${s.adaptive ? ' checked' : ''}> Adaptive resolution <small>lowers detail automatically if the frame rate drops</small></label>
      <button class="btn sm" data-act="reset-settings">Reset to defaults</button></div>`;
  }
  _t_controls() {
    return `${this._head('Controls')}<div class="mpanel"><table class="keys">${KEYS.map(([k, v]) => `<tr><td><kbd>${esc(k)}</kbd></td><td>${esc(v)}</td></tr>`).join('')}</table>
      <p class="hint"><b>Touch:</b> put your thumb anywhere on the left to move. Push the stick all the way forward to sprint. Drag the right side to look. FIRE and JUMP are hold buttons. AIM and DUCK stay on until you tap them again. RELOAD, SWAP and PICK are taps. Turn the phone sideways. Full screen hides the browser bar. ☰ opens this menu.</p>
      ${this.isTouch ? '<button class="btn" data-act="arrange">Adjust controls</button>' : ''}</div>`;
  }
  _t_about() {
    return `${this._head('About')}<div class="mpanel"><p>Find Enemy is a browser-based multiplayer first-person shooter. Rooms are hosted on a server-authoritative game server: it validates movement, shots, damage and pickups so that clients cannot cheat.</p>
      <p>Practice mode runs entirely offline with no server.</p></div>`;
  }
  _t_loading(d = {}) { return `<div class="mpanel center"><div class="spinner big"></div><p class="lt">${esc(d.text || 'Loading…')}</p></div><button class="btn" data-act="cancel">Cancel</button>`; }
  _t_error(d = {}) {
    return `<div class="mpanel err"><h2>${esc(d.title || 'Something went wrong')}</h2><p>${esc(d.message || '')}</p></div>
      ${d.retry ? `<button class="btn primary" data-act="retry">${esc(d.retryLabel || 'Try again')}</button>` : ''}<button class="btn" data-act="home">Main menu</button>`;
  }
  _t_lobby() {
    const v = this.room || {}, inGame = this.ctx.inGame, host = !!v.meId && v.meId === v.hostId, players = v.players || [], cap = v.capacity || CAPACITY, ph = v.phase || 'lobby';
    const rows = players.map(p => `<li class="${p.id === v.meId ? 'me' : ''}"><span class="pn">${esc(p.name)}</span>${p.id === v.hostId ? '<em class="host">HOST</em>' : ''}${p.id === v.meId ? '<em>YOU</em>' : ''}${p.connected === false ? '<em class="warn">RECONNECTING</em>' : ''}</li>`).join('');
    const enterLabel = inGame ? 'Resume' : ph === 'playing' ? 'Join the fight' : ph === 'ended' ? 'Match over — back soon…' : 'Enter arena (warm-up)';
    return `<div class="mpanel"><div class="lt2"><h2>${esc(v.roomName || 'Room')}</h2>
        <span class="badge">${v.isPrivate ? 'PRIVATE' : 'PUBLIC'}</span><span class="badge ${ph}">${esc(phaseLabel(ph))}</span>${v.duration ? `<span class="badge">${Math.round(v.duration / 60)} min</span>` : ''}</div>
      <div class="rid"><span>ROOM ID</span><code>${esc(v.roomId || '—')}</code>
        <button class="btn sm" data-act="copyid">Copy ID</button><button class="btn sm" data-act="copylink">Copy invite link</button></div>
      <div class="capline"><span>Players ${players.length}/${cap}</span><div class="cap"><i style="width:${Math.min(100, players.length / cap * 100)}%"></i></div></div>
      <ul class="players">${rows || '<li class="muted">Waiting for players…</li>'}</ul>
      ${v.status ? `<div class="status ${esc(v.kind || '')}">${esc(v.status)}</div>` : ''}</div>
      ${ph === 'lobby' && host ? '<button class="btn primary" data-act="start">Start match</button>' : ''}
      <button class="btn${ph === 'lobby' && host ? '' : ' primary'}" data-act="enter"${ph === 'ended' && !inGame ? ' disabled' : ''}>${esc(enterLabel)}</button>
      ${ph === 'lobby' && !host ? '<p class="hint wait">Waiting for the host to start the match…</p>' : ''}
      <button class="btn sm" data-go="settings">Settings</button><button class="btn sm" data-go="controls">Controls</button>
      <button class="btn danger" data-act="leave">Leave room</button>`;
  }

  // ---------- rendering + events ----------
  _render() {
    this.root.innerHTML = this.html();
    if (this.screen === 'online') { this._rtoken++; this._loadRooms(); }
  }
  _timers() {
    clearInterval(this._timer); this._timer = null;
    if (this.visible && this.screen === 'online') this._timer = setInterval(() => this._loadRooms(true), 5000);
  }
  async _loadRooms(silent = false) {
    const token = ++this._rtoken; if (!silent || !this.rooms.length) { this.roomsState = 'loading'; this._paint(); }
    try { const rows = await this.a.listRooms(); if (token !== this._rtoken || this.screen !== 'online') return; this.rooms = sortRooms(rows); this.roomsState = 'ok'; }
    catch (e) { if (token !== this._rtoken || this.screen !== 'online') return; this.roomsState = 'error'; this.roomsError = friendlyError(e).message; }
    this._paint();
  }
  _paint() { const el = this.root.querySelector?.('#rooms'); if (el) el.innerHTML = this._roomsHtml(); }

  _val(id) { return this.root.querySelector?.(id)?.value; }
  _click(e) {
    const t = e.target.closest?.('[data-act],[data-go]'); if (!t || t.disabled) return;
    this.a.sound?.();
    if (t.dataset.go) { this.show(t.dataset.go); return; }
    const act = t.dataset.act, a = this.a;
    switch (act) {
      case 'back': this.back(); break;
      case 'home': a.home?.(); this.show('main'); break;
      case 'practice': a.practice(); break;
      case 'quick': a.quickMatch(); break;
      case 'refresh': this._loadRooms(); break;
      case 'joinroom': a.joinRoom(t.dataset.id); break;
      case 'joinid': {
        const id = parseRoomId(this._val('#j-id'));
        const back = () => this.show('join', { roomId: this.data.roomId || id });
        if (!id) { this.show('error', { title: 'Enter a Room ID', message: 'Type or paste a Room ID or an invite link first.', retry: back, retryLabel: 'Back' }); break; }
        const name = sanitize({ ...this.settings, name: this._val('#j-name') }).name.trim();
        if (!name) { this.show('error', { title: 'Enter your name', message: 'Other players need a name to see who joined from the invite.', retry: back, retryLabel: 'Back' }); break; }
        this.settings = a.saveSettings({ ...this.settings, name });
        a.joinRoom(id); break;
      }
      case 'create': { const gender = this._val('#c-gender'); const isPrivate = this.root.querySelector?.('input[name="c-vis"]:checked')?.value === 'private'; a.createRoom({ roomName: this._val('#c-name') || '', isPrivate, duration: Number(this._val('#c-dur')) || 600, ...(gender ? { gender } : {}) }); break; }
      case 'enter': a.enter(); break;
      case 'start': a.startMatch(); break;
      case 'leave': a.leaveRoom(); break;
      case 'quit': a.quitToMenu(); break;
      case 'cancel': a.cancelConnect(); break;
      case 'retry': this.data.retry?.(); break;
      case 'copyid': this._copy(this.room?.roomId, t); break;
      case 'copylink': this._copy(this.room?.roomId && inviteLink(this.room.roomId), t); break;
      case 'reload': location.reload(); break;
      case 'arrange': a.arrangeControls?.(); break;
      case 'reset-settings': this.settings = a.saveSettings({ name: this.settings.name }); this._render(); break;
    }
  }
  _input(e) {
    const id = e.target.id; if (!id) return;
    if (id === 'm-name' || id === 's-name' || id === 'j-name') { this.settings = this.a.saveSettings({ ...this.settings, name: e.target.value }); return; }
    if (!id.startsWith('s-')) return;
    const next = { ...this.settings, sens: Number(this._val('#s-sens')), volume: Number(this._val('#s-vol')), quality: this._val('#s-q'), bob: !!this.root.querySelector('#s-bob')?.checked, adaptive: !!this.root.querySelector('#s-adapt')?.checked, gender: this._val('#s-gender') === 'female' ? 'female' : 'male' };
    this.settings = this.a.saveSettings(next);
    const o1 = this.root.querySelector('#o-sens'), o2 = this.root.querySelector('#o-vol');
    if (o1) o1.textContent = `${this.settings.sens.toFixed(2)}×`; if (o2) o2.textContent = `${Math.round(this.settings.volume * 100)}%`;
    if (id === 's-q') this._render();
  }
  _key(e) {
    if (e.key === 'Escape' && SUB.has(this.screen)) { e.preventDefault(); this.back(); }
    else if (e.key === 'Enter' && (e.target.id === 'j-id' || e.target.id === 'j-name')) { e.preventDefault(); this.root.querySelector('[data-act="joinid"]')?.click(); }
    else if (e.key === 'Enter' && e.target.id === 'c-name') { e.preventDefault(); this.root.querySelector('[data-act="create"]')?.click(); }
  }
  async _copy(text, btn) {
    if (!text) return;
    try { await navigator.clipboard.writeText(text); } catch {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
    }
    const old = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => { btn.textContent = old; }, 1500);
  }
}
