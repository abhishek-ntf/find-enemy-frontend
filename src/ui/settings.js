/** Player settings: validation + persistence. Storage is injectable so it can be tested; failures never throw. */
export const DEFAULTS = { name: '', sens: 1, volume: 0.6, quality: 'auto', bob: true, adaptive: true, gender: 'male', layout: null };
const LAYOUT_KEYS = ['stick', 'fire', 'aim', 'jump', 'reload', 'swap', 'pick', 'duck'];
const KEY = 'arena01.settings';
const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

/** Saved touch layout: button size plus a center point for the stick and every button. Incomplete data is dropped. */
export function sanitizeLayout(v) {
  if (!v || typeof v !== 'object' || !v.items) return null;
  const items = {};
  for (const key of LAYOUT_KEYS) {
    const p = v.items[key];
    const x = Number(p?.x), y = Number(p?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    items[key] = { x: clamp(x, 0.04, 0.96, 0.5), y: clamp(y, 0.08, 0.94, 0.5) };
  }
  return { scale: clamp(v.scale, 0.55, 1.2, 1), items };
}
export function sanitize(s = {}) {
  return {
    name: String(s.name ?? '').replace(/[^\w \-]/g, '').slice(0, 16),
    sens: clamp(s.sens, 0.2, 3, DEFAULTS.sens), volume: clamp(s.volume, 0, 1, DEFAULTS.volume),
    quality: ['auto', 'low', 'medium', 'high'].includes(s.quality) ? s.quality : 'auto', bob: s.bob === undefined ? DEFAULTS.bob : !!s.bob, adaptive: s.adaptive === undefined ? DEFAULTS.adaptive : !!s.adaptive,
    gender: s.gender === 'female' ? 'female' : 'male',
    layout: sanitizeLayout(s.layout),
  };
}
const store = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };
export function loadSettings(storage = store()) {
  try { return sanitize(JSON.parse(storage?.getItem(KEY) ?? '{}')); } catch { return sanitize({}); }
}
export function saveSettings(s, storage = store()) { try { storage?.setItem(KEY, JSON.stringify(sanitize(s))); return true; } catch { return false; } }
