import './hud.css';

const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const fmt = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class HUD {
  constructor() {
    const el = this.el = document.createElement('div'); el.id = 'hud';
    el.innerHTML = `<div class="vig"></div>
      <div id="xh"><i></i><i></i><i></i><i></i><b></b></div>
      <div id="hm"><i></i><i></i><i></i><i></i></div>
      <div class="reload"><span>RELOADING</span><div><i></i></div></div>
      <div class="score"><b class="tm">10:00</b> &nbsp;|&nbsp; Kills <b class="k">0</b> &nbsp;·&nbsp; Deaths <b class="d">0</b></div>
      <div class="leftcol"><div class="lb"></div><div class="kf"></div></div>
      <div class="prompt"></div><div class="notes"></div>
      <div class="health"><div class="n"><span class="hv">100</span><small>HP</small></div><div class="bar"><i></i></div></div>
      <div class="ammo"><div class="wn"></div><div class="n"><span class="m">0</span><small class="r">0</small></div><div class="slots"></div></div>
      <div class="sb"></div>
      <div class="dead"><h2>ELIMINATED</h2><p class="by"></p><p class="rs"></p></div>
      <div class="end"><div class="box"></div></div>`;
    document.body.appendChild(el);
    const q = s => el.querySelector(s);
    Object.assign(this, { vig: q('.vig'), xh: q('#xh'), rel: q('.reload'), relBar: q('.reload i'), pr: q('.prompt'), notes: q('.notes'),
      hp: q('.health'), hv: q('.hv'), hb: q('.health .bar i'), ammoBox: q('.ammo'), wn: q('.wn'), m: q('.m'), r: q('.r'), slots: q('.slots'),
      k: q('.k'), d: q('.d'), tm: q('.tm'), lb: q('.lb'), kf: q('.kf'), sb: q('.sb'), dead: q('.dead'), by: q('.by'), rs: q('.rs'), end: q('.end'), endBox: q('.end .box') });
    this._gap = -1; this._kick = 0; this._t = ''; this.onPlayAgain = null; this.onLeave = null; this.setHealth(100);
    this.endBox.addEventListener('click', e => { if (e.target.dataset.act === 'again') this.onPlayAgain?.(); else if (e.target.dataset.act === 'leave') this.onLeave?.(); });
  }
  setHealth(h, max = 100) { this.hv.textContent = Math.max(0, Math.round(h)); this.hb.style.width = `${Math.max(0, h) / max * 100}%`; this.hp.classList.toggle('low', h <= 30); }
  setAmmo(mag, reserve) {
    if (mag == null) { this.m.textContent = '–'; this.r.textContent = ''; return; }
    this.m.textContent = mag; this.r.textContent = `/ ${reserve}`; this.ammoBox.classList.toggle('low', mag <= 3);
  }
  setWeapon(cfg, inv, cur) {
    this.wn.textContent = cfg ? cfg.name : 'Unarmed';
    this.slots.innerHTML = [['1', 'pistol', 'Pistol'], ['2', 'rifle', 'Rifle']].map(([n, id, l]) => `<span class="${inv[id] ? 'own' : ''} ${id === cur ? 'cur' : ''}">${n} ${l}</span>`).join('');
  }
  reload(on, secs = 1) {
    this.rel.classList.remove('on'); if (!on) return;
    this.rel.style.setProperty('--t', `${secs}s`); this.relBar.style.transition = 'none'; this.relBar.style.width = '0';
    void this.rel.offsetWidth; this.relBar.style.transition = ''; this.rel.classList.add('on');
  }
  notify(text) { const d = document.createElement('div'); d.textContent = text; this.notes.appendChild(d); setTimeout(() => d.remove(), 2600); }
  prompt(text) { this.pr.style.display = text ? 'block' : 'none'; if (text) this.pr.textContent = text; }
  kick() { this._kick = 1; }
  crosshair(gap, ads) {
    this._kick *= 0.85; const g = Math.round((gap + this._kick * 4) * 2) / 2;
    if (g !== this._gap) { this._gap = g; this.xh.style.setProperty('--gap', `${g}px`); }
    this.xh.classList.toggle('ads', ads > 0.5);
  }
  damage() { this.vig.classList.remove('hit'); void this.vig.offsetWidth; this.vig.classList.add('hit'); }
  setScore(kills, deaths) { this.k.textContent = kills; this.d.textContent = deaths; }
  hitMarker(killed) { const h = this.el.querySelector('#hm'); h.className = ''; void h.offsetWidth; h.className = killed ? 'on kill' : 'on'; }
  setTime(sec, label) { const t = label || fmt(sec); if (t !== this._t) { this._t = t; this.tm.textContent = t; this.tm.classList.toggle('low', !label && sec <= 30); } }

  /** Kill feed row. killer may be null (environment / suicide). */
  killFeed({ killer, victim, weaponName, mine }) {
    const d = document.createElement('div');
    d.className = mine === 'kill' ? 'me' : mine === 'death' ? 'die' : '';
    d.innerHTML = killer ? `<b>${esc(killer)}</b><em>${esc(weaponName || '')}</em><b>${esc(victim)}</b>` : `<b>${esc(victim)}</b><em>died</em>`;
    this.kf.appendChild(d); while (this.kf.children.length > 5) this.kf.firstChild.remove(); setTimeout(() => d.remove(), 6000);
  }
  setDead(on, by = '') { this.dead.classList.toggle('on', on); this.by.textContent = by; if (!on) this.rs.textContent = ''; }
  setRespawn(sec) { this.rs.textContent = `Respawning in ${Math.max(1, Math.ceil(sec))}`; }

  renderLeaderboard(rows, meId) {
    const html = `<h3>SCORE</h3><table><tr><th>Player</th><th>Kills</th><th>Deaths</th></tr>${rows.map(p =>
      `<tr class="${p.id === meId ? 'me' : ''}"><td>${esc(p.name || 'Player')}</td><td>${p.kills | 0}</td><td>${p.deaths | 0}</td></tr>`).join('')}</table>`;
    if (html !== this._lb) { this._lb = html; this.lb.innerHTML = html; }
  }
  _table(rows, meId) {
    return `<table><tr><th>#</th><th>Player</th><th>Kills</th><th>Deaths</th></tr>${rows.map((p, i) =>
      `<tr class="${p.id === meId ? 'me' : ''}"><td>${i + 1}</td><td>${esc(p.name)}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`).join('')}</table>`;
  }
  showScoreboard(on) { this.sb.classList.toggle('on', on); }
  renderScoreboard(rows, meId, capacity = 20) { this.sb.innerHTML = `<h3>Find Enemy · Free For All · ${rows.length}/${capacity} players</h3>${this._table(rows, meId)}`; }
  setVisible(on) { this.el.style.display = on ? '' : 'none'; }
  /** opts.restart: offline "Play again"; opts.leave: leave-room / main-menu button. */
  showEnd(rows, meId, opts = { restart: true }) {
    const w = rows[0];
    this.endBox.innerHTML = `<h2>MATCH OVER</h2><p class="win">${w ? `${esc(w.name)} wins with ${w.kills} kills` : ''}</p>${this._table(rows, meId)}${opts.restart ? '<button data-act="again">Play again</button>' : '<p class="win">Returning to the lobby…</p>'}<button data-act="leave">${opts.leave ? 'Leave room' : 'Main menu'}</button>`;
    this.end.classList.add('on'); this.prompt(null);
  }
  hideEnd() { this.end.classList.remove('on'); }
}
