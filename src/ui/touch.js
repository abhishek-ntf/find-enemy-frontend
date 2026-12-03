const PARTS = ['stick', 'fire', 'aim', 'jump', 'reload', 'swap', 'pick', 'duck'];

/** Stroke icons, one per action. currentColor follows the button so they stay readable when held. */
const ICONS = {
  fire: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M1.6 10c0-.9.7-1.6 1.6-1.6h8.4l8.8 2.9c.7.2.7 1.2 0 1.4l-8.8 2.9H3.2c-.9 0-1.6-.7-1.6-1.6V10zm2 .6v2.8h1.5v-2.8H3.6z"/></svg>',
  aim: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5.6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 1.8v3.4M12 18.8v3.4M1.8 12h3.4M18.8 12h3.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  jump: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3.2 4.6 12h4.4v8.6h6V12h4.4z"/></svg>',
  reload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.2 8.2A7.2 7.2 0 1 0 19.4 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path fill="currentColor" d="M16.2 2.6 21.2 7l-5.6 1.2z"/></svg>',
  swap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M4 8h12M13 4.5 16.8 8 13 11.5M20 16H8M11 12.5 7.2 16 11 19.5"/></svg>',
  pick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M4 9.5 12 5.5l8 4v8l-8 4-8-4z"/><path fill="none" stroke="currentColor" stroke-width="2" d="M12 9.5v8M4 9.5l8 4 8-4"/></svg>',
  duck: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 20.8 4.6 12h4.4V3.4h6V12h4.4z"/></svg>',
};

/** Map a finger offset into move axes. Sprint uses the raw distance, before the knob is clamped. */
export function stickAxes(dx, dy, radius = 54) {
  const m = Math.hypot(dx, dy), dead = 14;
  if (m < dead) return { x: 0, y: 0, sprint: false, kx: 0, ky: 0 };
  const mag = Math.min(1, (m - dead) / (radius - dead));
  const clamped = Math.min(m, radius);
  return { x: (dx / m) * mag, y: (-dy / m) * mag, sprint: m >= radius * 0.92, kx: (dx / m) * clamped, ky: (dy / m) * clamped };
}

/** Finger pixels are coarser than a mouse, so look is scaled up on small screens and eased on tablets. */
export function touchLookScale(shortSide) {
  const s = shortSide > 0 ? shortSide : 400;
  return Math.max(2.6, Math.min(4.6, 1480 / s));
}

/** True when a saved layout piled every control into one corner, which happens if positions were read before they were placed. */
export function layoutCollapsed(items) {
  const pts = items ? Object.values(items) : [];
  if (pts.length < 4) return false;
  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  return maxX - minX < 0.2 && maxY - minY < 0.2;
}

/** Buttons and the stick get smaller as the short side of a phone or tablet shrinks. */
export function defaultTouchScale(shortSide) {
  const s = shortSide > 0 ? shortSide : 400;
  if (s <= 320) return 0.7;
  if (s <= 400) return 0.8;
  if (s <= 520) return 0.9;
  return 1;
}

/** Mobile controls: floating move stick, look-drag, action buttons, and a drag-to-arrange editor. */
export function createTouchControls({ controls, weapons, pickups }) {
  const root = document.createElement('div'); root.id = 'touch';
  root.innerHTML = '<div class="move"></div><div class="look"></div><div class="stick"><i></i></div><div class="cluster"></div>';
  document.body.appendChild(root);
  const bar = document.createElement('div'); bar.id = 'cedit';
  bar.innerHTML = '<p>Drag the stick and buttons</p><label>Size <input id="cedit-size" type="range" min="0.55" max="1.2" step="0.05"></label><button type="button" class="ghost" data-act="reset">Reset</button><button type="button" data-act="done">Done</button>';
  document.body.appendChild(bar);
  const stick = root.querySelector('.stick'), knob = stick.firstElementChild, move = root.querySelector('.move'), cluster = root.querySelector('.cluster');
  const holds = [];
  const btn = (label, cls, parent, down, up, sticky = false) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); b.innerHTML = ICONS[cls.split(' ').pop()]; parent.appendChild(b);
    b.addEventListener('touchstart', e => { if (root.classList.contains('editing')) return; e.preventDefault(); e.stopPropagation(); if (!sticky) b.classList.add('act'); down(); }, { passive: false });
    const end = e => { if (root.classList.contains('editing')) return; e.preventDefault(); if (!sticky) b.classList.remove('act'); up?.(); };
    b.addEventListener('touchend', end, { passive: false });
    b.addEventListener('touchcancel', end, { passive: false });
    if (up) holds.push({ el: b, up });
    return b;
  };
  const fire = btn('FIRE', 'big fire', cluster, () => { weapons.trigger = true; weapons.pressed = true; }, () => { weapons.trigger = false; });
  const aim = btn('AIM', 'aim', cluster, () => weapons.setAds(!weapons.ads), null, true);
  btn('JUMP', 'jump', cluster, () => { controls.touch.jump = true; }, () => { controls.touch.jump = false; });
  btn('RELOAD', 'reload', cluster, () => weapons.reload());
  btn('SWAP', 'swap', cluster, () => weapons.cycle());
  btn('PICK', 'pick', cluster, () => pickups.tryPickup());
  const duck = btn('DUCK', 'duck', root, () => { controls.touch.crouch = !controls.touch.crouch; }, null, true);
  const part = name => (name === 'stick' ? stick : root.querySelector('.' + name));
  const scaleOf = () => parseFloat(root.style.getPropertyValue('--ui')) || defaultTouchScale(Math.min(innerWidth, innerHeight));
  let saved = null, editing = false, cleared = false, onDone = null, drag = null, sid = null, lid = null, ox = 0, oy = 0, lx = 0, ly = 0;

  const applyScale = n => root.style.setProperty('--ui', String(n));
  const paint = layout => {
    if (layout?.items && layoutCollapsed(layout.items)) layout = null;
    saved = layout || null;
    applyScale(layout?.scale || defaultTouchScale(Math.min(innerWidth, innerHeight)));
    if (!layout?.items) { root.classList.remove('custom'); for (const name of PARTS) { const el = part(name); el.style.left = el.style.top = el.style.bottom = el.style.transform = ''; el.style.removeProperty('--px'); el.style.removeProperty('--py'); } return; }
    root.classList.add('custom');
    for (const name of PARTS) {
      const el = part(name);
      el.style.setProperty('--px', `${layout.items[name].x * 100}%`);
      el.style.setProperty('--py', `${layout.items[name].y * 100}%`);
      el.style.left = el.style.top = el.style.bottom = el.style.transform = '';
    }
  };
  const readPositions = () => {
    const items = {};
    for (const name of PARTS) {
      const b = part(name).getBoundingClientRect();
      items[name] = {
        x: Math.min(0.96, Math.max(0.04, (b.left + b.width / 2) / Math.max(1, innerWidth))),
        y: Math.min(0.94, Math.max(0.08, (b.top + b.height / 2) / Math.max(1, innerHeight))),
      };
    }
    return items;
  };
  // Snapshot the buttons where they actually are, then switch to free placement. Doing it the other way stacks them in the corner.
  const ensurePinned = () => {
    const fire = part('fire');
    if (root.classList.contains('custom') && fire.style.getPropertyValue('--px')) return;
    root.classList.remove('custom');
    void root.offsetWidth;
    if (fire.getBoundingClientRect().width < 2) return;
    paint({ scale: scaleOf(), items: readPositions() });
  };
  const place = (x, y) => {
    const half = 62 * scaleOf();
    stick.style.left = `${Math.min(innerWidth - half, Math.max(half, x))}px`;
    stick.style.top = `${Math.min(innerHeight - half, Math.max(half, y))}px`;
    stick.style.bottom = 'auto';
    stick.style.transform = 'translate(-50%, -50%)';
  };
  const applyStick = (dx, dy) => {
    const a = stickAxes(dx, dy, 40 * scaleOf());
    knob.style.transform = `translate(${a.kx}px, ${a.ky}px)`;
    controls.touch.x = a.x; controls.touch.y = a.y; controls.touch.sprint = a.sprint;
    stick.classList.toggle('run', a.sprint);
  };
  const endStick = () => {
    sid = null; stick.classList.remove('run'); knob.style.transform = '';
    stick.style.left = stick.style.top = stick.style.bottom = stick.style.transform = '';
    Object.assign(controls.touch, { x: 0, y: 0, sprint: false });
  };
  const wantsMove = (t, target) => {
    if (!root.classList.contains('custom')) return move.contains(target);
    const b = stick.getBoundingClientRect();
    const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
    return Math.hypot(t.clientX - cx, t.clientY - cy) <= Math.max(stick.offsetWidth * 0.9, 88);
  };
  root.addEventListener('touchstart', e => {
    if (editing || e.target.closest('button')) return;
    const t = e.changedTouches[0]; e.preventDefault();
    if (sid === null && wantsMove(t, e.target)) { sid = t.identifier; ox = t.clientX; oy = t.clientY; place(ox, oy); applyStick(0, 0); }
    else if (lid === null) { lid = t.identifier; lx = t.clientX; ly = t.clientY; }
  }, { passive: false });
  root.addEventListener('touchmove', e => {
    if (editing) return;
    e.preventDefault();
    const scale = touchLookScale(Math.min(innerWidth, innerHeight));
    for (const t of e.changedTouches) {
      if (t.identifier === sid) applyStick(t.clientX - ox, t.clientY - oy);
      else if (t.identifier === lid) { controls.look((t.clientX - lx) * scale, (t.clientY - ly) * scale); lx = t.clientX; ly = t.clientY; }
    }
  }, { passive: false });
  root.addEventListener('touchend', e => { for (const t of e.changedTouches) { if (t.identifier === sid) endStick(); if (t.identifier === lid) lid = null; } });
  root.addEventListener('touchcancel', e => { for (const t of e.changedTouches) { if (t.identifier === sid) endStick(); if (t.identifier === lid) lid = null; } });
  root.addEventListener('touchstart', e => {
    if (!editing) return;
    const el = e.target.closest('#touch button, #touch .stick'); if (!el) return;
    e.preventDefault(); e.stopPropagation();
    ensurePinned(); cleared = false;
    drag = { id: e.changedTouches[0].identifier, el };
  }, true);
  root.addEventListener('touchmove', e => {
    if (!drag) return;
    e.preventDefault();
    for (const t of e.changedTouches) if (t.identifier === drag.id) {
      drag.el.style.setProperty('--px', `${Math.min(0.96, Math.max(0.04, t.clientX / innerWidth)) * 100}%`);
      drag.el.style.setProperty('--py', `${Math.min(0.94, Math.max(0.08, t.clientY / innerHeight)) * 100}%`);
      drag.el.style.left = drag.el.style.top = drag.el.style.transform = '';
      drag.el.style.bottom = 'auto';
    }
  }, true);
  const endDrag = e => { if (!drag) return; for (const t of e.changedTouches) if (t.identifier === drag.id) drag = null; };
  root.addEventListener('touchend', endDrag, true); root.addEventListener('touchcancel', endDrag, true);
  root.addEventListener('contextmenu', e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (root.classList.contains('on')) e.preventDefault(); }, { passive: false });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { endStick(); lid = null; drag = null; for (const h of holds) { h.el.classList.remove('act'); h.up(); } } });
  addEventListener('resize', () => { if (!editing && !saved?.scale) applyScale(defaultTouchScale(Math.min(innerWidth, innerHeight))); });
  const slider = bar.querySelector('#cedit-size');
  slider.addEventListener('input', () => applyScale(Number(slider.value)));
  bar.addEventListener('click', e => {
    const act = e.target.dataset?.act; if (!act) return;
    if (act === 'reset') { cleared = true; paint(null); slider.value = String(scaleOf()); return; }
    const layout = cleared && !root.classList.contains('custom') ? null : { scale: Number(slider.value) || scaleOf(), items: readPositions() };
    const done = onDone; editing = false; onDone = null; root.classList.remove('editing'); bar.classList.remove('on'); endStick();
    if (layout) paint(layout); done?.(layout);
  });
  let raf = 0;
  const pump = () => {
    if (!root.classList.contains('on')) { raf = 0; return; }
    aim.classList.toggle('act', !!weapons.ads);
    duck.classList.toggle('act', !!controls.touch.crouch);
    raf = requestAnimationFrame(pump);
  };
  paint(null);
  return {
    show: on => { root.classList.toggle('on', on || editing); if ((on || editing) && !raf) pump(); },
    setLayout: layout => { if (!editing) paint(layout); },
    edit(on, opts = {}) {
      editing = on; cleared = false; root.classList.toggle('editing', on); bar.classList.toggle('on', on); onDone = opts.onDone || null;
      if (on) { endStick(); root.classList.add('on'); if (saved?.items && layoutCollapsed(saved.items)) paint(null); ensurePinned(); slider.value = String(scaleOf()); if (!raf) pump(); }
    },
  };
}
