/** All weapon tuning lives here. Add a new weapon = add an entry + a model in weaponModels.js. */
export const WEAPONS = {
  pistol: {
    id: 'pistol', name: 'Pistol', slot: 1, auto: false,
    damage: 25, rpm: 380, mag: 12, reserve: 60, maxReserve: 120, reloadTime: 1.5, range: 120,
    spread: { hip: 0.014, ads: 0.002 },
    recoil: { pitch: 0.012, yaw: 0.004, back: 0.045, tilt: 0.1, bloom: 0.3, adsMul: 0.7 },
    slideTravel: 0.055, flashScale: 0.8,
    hip: [0.17, -0.16, -0.34], ads: [0, -0.065, -0.3], adsFov: 62,
    sound: { dur: 0.1, lp: 3400, freq: 180 },
  },
  rifle: {
    id: 'rifle', name: 'Assault Rifle', slot: 2, auto: true,
    damage: 20, rpm: 600, mag: 30, reserve: 120, maxReserve: 210, reloadTime: 2.3, range: 200,
    spread: { hip: 0.02, ads: 0.003 },
    recoil: { pitch: 0.011, yaw: 0.006, back: 0.035, tilt: 0.07, bloom: 0.12, adsMul: 0.65 },
    slideTravel: 0.03, flashScale: 1.2,
    hip: [0.19, -0.19, -0.38], ads: [0, -0.07, -0.2], adsFov: 55,
    sound: { dur: 0.16, lp: 2300, freq: 110 },
  },
};
export const SLOT_KEYS = { 1: 'pistol', 2: 'rifle' };
