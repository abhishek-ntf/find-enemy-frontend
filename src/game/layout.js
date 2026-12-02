/**
 * Arena 01 layout as pure data (no THREE). SINGLE SOURCE OF TRUTH for the map:
 * the client builds meshes/colliders from it, and backend/src/map/layout.ts is a copy used for
 * server-side movement and shot validation. After editing, run `npm run sync-layout` in backend/.
 */
export const ARENA = { w: 120, d: 90 }; // x: -60..60, z: -45..45

/** Weapon pickup locations: [x, z, weaponId] */
export const PICKUP_SPAWNS = [
  [0, -5, 'rifle'], [0, 6, 'rifle'], [-34, -18, 'rifle'], [34, 26, 'rifle'],
  [8, -16, 'pistol'], [-10, 20, 'pistol'], [-34, 2, 'pistol'], [34, -2, 'pistol'], [-6, 34, 'pistol'],
];

export function buildLayout() {
  const boxes = [];
  const box = (w, h, d, x, y, z, mat, { collide = true, ry = 0 } = {}) => { boxes.push({ w, h, d, x, y, z, ry, mat, collide }); };
  const hw = ARENA.w / 2, hd = ARENA.d / 2, H = 9;

  // Boundary walls
  box(ARENA.w + 4, H, 2, 0, 0, -hd - 1, 'wall'); box(ARENA.w + 4, H, 2, 0, 0, hd + 1, 'wall');
  box(2, H, ARENA.d, -hw - 1, 0, 0, 'wall'); box(2, H, ARENA.d, hw + 1, 0, 0, 'wall');

  // Warehouses (4 walls with a door gap, walkable roof, parapets, interior cover)
  const warehouse = (cx, cz, w, d, doorSide) => {
    const h = 6, t = .6;
    const walls = [['n', w, t, cx, cz - d / 2], ['s', w, t, cx, cz + d / 2], ['w', t, d, cx - w / 2, cz], ['e', t, d, cx + w / 2, cz]];
    for (const [side, ww, dd, x, z] of walls) {
      if (side === doorSide) {
        const horiz = side === 'n' || side === 's', len = horiz ? ww : dd, seg = (len - 6) / 2;
        for (const s of [-1, 1]) {
          const off = s * (3 + seg / 2);
          box(horiz ? seg : ww, h, horiz ? dd : seg, x + (horiz ? off : 0), 0, z + (horiz ? 0 : off), 'wall');
        }
        box(horiz ? 6 : ww, h - 3.2, horiz ? dd : 6, x, 3.2, z, 'wall'); // lintel
      } else box(ww, h, dd, x, 0, z, 'wall');
    }
    box(w + 1, .5, d + 1, cx, h, cz, 'roofMetal');
    box(w + 1, 1.1, .3, cx, h + .5, cz - d / 2 - .4, 'barrier');
    box(w + 1, 1.1, .3, cx, h + .5, cz + d / 2 + .4, 'barrier');
    box(5, .3, 1.4, cx, 0, cz + (doorSide === 's' ? 1 : -1) * (d / 2 - 3), 'wood', { collide: false });
    box(2.4, 1.4, 1.2, cx + w / 4, 0, cz, 'wood');
  };
  warehouse(-38, -22, 22, 14, 's'); warehouse(38, 22, 22, 14, 'n');
  warehouse(-40, 26, 16, 12, 'e'); warehouse(40, -26, 16, 12, 'w');

  // Shipping containers (lanes, some stacked)
  const container = (x, z, ry = 0, level = 0, c = 0) => box(12, 2.6, 2.6, x, level * 2.6, z, `container${c % 4}`, { ry });
  const lane = [[-14, -8], [-14, 8], [14, -8], [14, 8], [0, -30], [0, 30], [-24, 0], [24, 0]];
  lane.forEach(([x, z], i) => { container(x, z, i % 2 ? Math.PI / 2 : 0, 0, i); if (i % 3 === 0) container(x, z, i % 2 ? Math.PI / 2 : 0, 1, i + 1); });

  // Sniper towers; the top stair lands beside the platform edge
  const tower = (x, z, stairDir) => {
    const h = 5;
    for (const [dx, dz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) box(.5, h, .5, x + dx, 0, z + dz, 'platform');
    box(6, .3, 6, x, h, z, 'platform');
    box(6, 1, .2, x, h + .3, z - 3, 'barrier'); box(.2, 1, 6, x - 3, h + .3, z, 'barrier'); box(.2, 1, 6, x + 3, h + .3, z, 'barrier');
    for (let i = 0; i < 10; i++) box(2, .5 * (i + 1), .9, x + stairDir * 4.2, 0, z - 5.05 + i * .85, 'platform');
  };
  tower(0, -12, 1); tower(-52, 0, 1); tower(52, 0, -1); tower(0, 14, -1);

  // Scattered cover (seeded, deterministic)
  const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  for (let i = 0; i < 26; i++) {
    const x = (rnd() - .5) * 100, z = (rnd() - .5) * 74;
    if (Math.hypot(x, z) < 6) continue;
    if (i % 2) box(3.2, 1.2, .7, x, 0, z, 'barrier', { ry: rnd() * Math.PI });
    else { const s = 1 + rnd() * .9; box(s, s, s, x, 0, z, i % 4 ? 'wood' : 'metalCrate', { ry: rnd() * Math.PI }); }
  }
  box(8, 1.3, .8, 0, 0, 0, 'barrier'); box(.8, 1.3, 8, 0, 0, 0, 'barrier'); // central cross cover

  // 20 spawn points on an elliptical ring, nudged inward off any geometry, each facing the arena centre
  const solids = boxes.filter(b => b.collide && b.y + b.h > .6).map(boxAABB);
  const free = (x, z, m = 1.3) => Math.abs(x) < hw - 2 && Math.abs(z) < hd - 2 &&
    !solids.some(c => c.maxX > x - m && c.minX < x + m && c.maxZ > z - m && c.minZ < z + m);
  const spawns = Array.from({ length: 20 }, (_, i) => {
    const a = (i / 20) * Math.PI * 2;
    for (let k = 1; k >= 0.4; k -= 0.02) {
      const x = Math.cos(a) * 52 * k, z = Math.sin(a) * 36 * k;
      if (free(x, z)) return { x, z, ry: Math.atan2(x, z) };
    }
    return { x: 0, z: 0, ry: 0 };
  });
  return { boxes, spawns };
}

/** Axis-aligned bounds of a (possibly Y-rotated) layout box. */
export function boxAABB(b) {
  const c = Math.abs(Math.cos(b.ry)), s = Math.abs(Math.sin(b.ry));
  const hx = (c * b.w + s * b.d) / 2, hz = (s * b.w + c * b.d) / 2;
  return { minX: b.x - hx, maxX: b.x + hx, minY: b.y, maxY: b.y + b.h, minZ: b.z - hz, maxZ: b.z + hz };
}

/** Group layout boxes by material name: Map<material, box[]>. Used to merge static geometry into one mesh per material. */
export function groupByMaterial(boxes) {
  const m = new Map();
  for (const b of boxes) { if (!m.has(b.mat)) m.set(b.mat, []); m.get(b.mat).push(b); }
  return m;
}
