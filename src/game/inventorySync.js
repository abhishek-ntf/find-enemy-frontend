/**
 * Reconcile the locally predicted inventory with the server's authoritative one (pure function).
 * local: {pistol:{mag,reserve}|null, rifle:...}; server: {cur, slots}. Returns the new slots and what to do with the equipped weapon.
 */
export function diffInventory(local, localCur, reloading, server) {
  const next = {}; let finishReload = false;
  for (const id of Object.keys(local)) {
    const s = server.slots[id], l = local[id];
    if (!s) { next[id] = null; continue; }
    if (reloading && id === localCur && l) {
      // Local reload prediction is still running: only accept the server's numbers once it has finished there
      // (avoids deducting the reserve twice when the local timer completes later).
      if (s.mag > l.mag) { next[id] = { mag: s.mag, reserve: s.reserve }; finishReload = true; } else next[id] = { mag: l.mag, reserve: l.reserve };
    } else next[id] = { mag: s.mag, reserve: s.reserve };
  }
  let action = 'none';
  if (server.cur && server.cur !== localCur) action = 'select';
  else if (!server.cur && localCur) action = 'unequip';
  return { next, action, to: server.cur, finishReload };
}
