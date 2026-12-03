import './rotate.css';

/** Phones, tablets, and iPadOS (which reports itself as a Mac). Desktop mice stay on pointer lock. */
export function shouldOfferTouch({ userAgent = '', platform = '', maxTouchPoints = 0, coarse = false, mobile = false, screenWidth = 0, screenHeight = 0 } = {}) {
  const ua = String(userAgent);
  if (mobile) return true;
  if (/Android|iPhone|iPod|iPad|Mobile|Silk|Kindle|Tablet/i.test(ua)) return true;
  if (platform === 'MacIntel' && maxTouchPoints > 1) return true;
  if (!coarse) return false;
  const short = Math.min(screenWidth, screenHeight);
  return short === 0 || short <= 1040;
}

export function isPortraitSize(width, height) { return height > width; }

export function isHandheld() {
  return shouldOfferTouch({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints || 0,
    coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
    mobile: navigator.userAgentData?.mobile === true,
    screenWidth: screen.width,
    screenHeight: screen.height,
  });
}

/** Full-screen prompt while a phone or tablet is held upright. Hidden in landscape. */
export function installRotateHint() {
  if (!isHandheld()) return;
  document.documentElement.classList.add('handheld');
  const el = document.createElement('div');
  el.id = 'rotate';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Rotate your device');
  el.innerHTML = '<div class="rcard"><div class="device" aria-hidden="true"></div><h1>Rotate your phone</h1><p>Turn your phone or tablet sideways. This game plays in landscape.</p></div>';
  document.body.appendChild(el);
  const apply = () => {
    const portrait = isPortraitSize(innerWidth, innerHeight) || (typeof matchMedia === 'function' && matchMedia('(orientation: portrait)').matches);
    el.classList.toggle('on', portrait);
  };
  addEventListener('resize', apply);
  addEventListener('orientationchange', apply);
  matchMedia('(orientation: portrait)').addEventListener?.('change', apply);
  apply();
}
