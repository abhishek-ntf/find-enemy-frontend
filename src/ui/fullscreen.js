/** Handheld full-screen toggle. Hides the browser address bar (the Google search strip in Chrome). */
export function installFullscreenButton() {
  if (!document.documentElement.classList.contains('handheld')) return;
  const btn = document.createElement('button');
  btn.id = 'fullbtn'; btn.type = 'button'; btn.textContent = 'Full screen';
  const on = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const sync = () => {
    document.documentElement.classList.toggle('isfull', on());
    btn.textContent = on() ? 'Exit full screen' : 'Full screen';
  };
  btn.addEventListener('click', () => {
    if (on()) { (document.exitFullscreen || document.webkitExitFullscreen)?.call(document); return; }
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) return;
    Promise.resolve(req.call(el)).then(sync).catch(() => { btn.textContent = 'Full screen blocked'; setTimeout(sync, 1600); });
  });
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  document.body.appendChild(btn);
  sync();
}
