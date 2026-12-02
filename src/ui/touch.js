/** Mobile controls: virtual joystick, look-drag, and action buttons wired to the real game systems. */
export function createTouchControls({ controls, weapons, pickups }) {
  const root = document.createElement('div'); root.id = 'touch';
  root.innerHTML = '<div class="look"></div><div class="stick"><i></i></div>';
  const btn = (label, cls, style, down, up) => {
    const b = document.createElement('button'); b.textContent = label; b.className = cls; Object.assign(b.style, style); root.appendChild(b);
    b.addEventListener('touchstart', e => { e.preventDefault(); b.classList.add('act'); down(); }, { passive: false });
    const end = e => { e.preventDefault(); b.classList.remove('act'); up?.(); };
    b.addEventListener('touchend', end, { passive: false }); b.addEventListener('touchcancel', end, { passive: false });
  };
  btn('FIRE', 'big', { right: '24px', bottom: '70px' }, () => { weapons.trigger = true; weapons.pressed = true; }, () => { weapons.trigger = false; });
  btn('AIM', '', { right: '112px', bottom: '40px' }, () => weapons.setAds(!weapons.ads));
  btn('JUMP', '', { right: '24px', bottom: '160px' }, () => { controls.touch.jump = true; }, () => { controls.touch.jump = false; });
  btn('RELOAD', '', { right: '112px', bottom: '110px' }, () => weapons.reload());
  btn('SWAP', '', { right: '200px', bottom: '70px' }, () => weapons.cycle());
  btn('PICK', '', { right: '190px', bottom: '150px' }, () => pickups.tryPickup());
  btn('DUCK', '', { right: '24px', bottom: '240px' }, () => { controls.touch.crouch = !controls.touch.crouch; });
  document.body.appendChild(root);

  const stick = root.querySelector('.stick'), knob = stick.firstElementChild, look = root.querySelector('.look');
  let sid = null, lid = null, lx = 0, ly = 0; const R = 55;
  const setStick = t => {
    const b = stick.getBoundingClientRect(); let dx = t.clientX - (b.left + b.width / 2), dy = t.clientY - (b.top + b.height / 2);
    const m = Math.hypot(dx, dy); if (m > R) { dx *= R / m; dy *= R / m; }
    knob.style.transform = `translate(${dx}px,${dy}px)`; controls.touch.x = dx / R; controls.touch.y = -dy / R; controls.touch.sprint = m > R * 1.15;
  };
  const endStick = () => { sid = null; knob.style.transform = ''; Object.assign(controls.touch, { x: 0, y: 0, sprint: false }); };
  stick.addEventListener('touchstart', e => { e.preventDefault(); sid = e.changedTouches[0].identifier; setStick(e.changedTouches[0]); }, { passive: false });
  stick.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === sid) setStick(t); }, { passive: false });
  stick.addEventListener('touchend', e => { for (const t of e.changedTouches) if (t.identifier === sid) endStick(); });
  stick.addEventListener('touchcancel', endStick);
  look.addEventListener('touchstart', e => { const t = e.changedTouches[0]; lid = t.identifier; lx = t.clientX; ly = t.clientY; }, { passive: true });
  look.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === lid) { controls.look((t.clientX - lx) * 1.6, (t.clientY - ly) * 1.6); lx = t.clientX; ly = t.clientY; } }, { passive: false });
  look.addEventListener('touchend', e => { for (const t of e.changedTouches) if (t.identifier === lid) lid = null; });
  return { show: on => root.classList.toggle('on', on) };
}
