const lerp = (a, b, k) => a + (b - a) * k;
export function lerpAngle(a, b, k) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

/** Time-stamped snapshots of one remote player; sample(t) interpolates between the two surrounding ones. */
export class SnapshotBuffer {
  constructor(max = 40) { this.s = []; this.max = max; }
  push(t, st) {
    const a = this.s; if (a.length && t <= a[a.length - 1].t) t = a[a.length - 1].t + 0.001;
    a.push({ ...st, t }); if (a.length > this.max) a.shift();
  }
  sample(t) {
    const a = this.s; if (!a.length) return null;
    if (t >= a[a.length - 1].t) return a[a.length - 1];     // no newer data: hold the last known state
    for (let i = a.length - 1; i > 0; i--) {
      if (a[i - 1].t <= t) {
        const A = a[i - 1], B = a[i], k = (t - A.t) / (B.t - A.t);
        return { ...B, x: lerp(A.x, B.x, k), y: lerp(A.y, B.y, k), z: lerp(A.z, B.z, k), yaw: lerpAngle(A.yaw, B.yaw, k), pitch: lerp(A.pitch, B.pitch, k) };
      }
    }
    return a[0];
  }
}
