/** Pure helpers for room browsing, invite links and error wording (no DOM, no networking). */
export const CAPACITY = 20;

/** Accepts a bare Room ID or a pasted invite link (…?join=ID) and returns the ID. */
export function parseRoomId(input) {
  const s = String(input ?? '').trim(); if (!s) return '';
  try { const j = new URL(s).searchParams.get('join'); if (j) return j.trim(); } catch { /* not a URL */ }
  const m = s.match(/[?&]join=([^&#\s]+)/); if (m) return decodeURIComponent(m[1]).trim();
  return s.replace(/[^\w-]/g, '');
}
export const inviteLink = (roomId, loc = globalThis.location) => `${loc.origin}${loc.pathname}?join=${encodeURIComponent(roomId)}`;

/** Turn a Colyseus/network error into wording a player can act on. */
export function friendlyError(err) {
  if (err?.friendly) return err.friendly;   // ConfigError carries its own wording
  const message = typeof err === 'string' ? err : (typeof err?.message === 'string' ? err.message : '');
  const dumped = String(message || err || '');
  const raw = (/\[object \w+Event\]/.test(dumped) ? '' : dumped).trim();
  if (/locked|full|maxclients/i.test(raw)) return { title: 'Room is full', message: 'That room has no free slots (20/20) or is no longer accepting players. Try another room or create your own.' };
  if (/not found|invalid room|room id|expired|no rooms/i.test(raw)) return { title: 'Room not found', message: 'No room with that ID exists. Check the ID, or it may have closed.' };
  if (/failed to fetch|network|websocket|refused|timeout|timed out|load failed|connection|unreachable|abort/i.test(raw) || !raw)
    return { title: 'Cannot reach the server', message: 'The game server did not respond. It may be offline, or waking up (free hosting can take up to a minute). Try again shortly.' };
  return { title: 'Could not join', message: raw };
}

export const phaseLabel = p => (p === 'playing' ? 'Match in progress' : p === 'ended' ? 'Match over' : 'In lobby');

/** Normalise one Colyseus room listing for display. */
export function describeRoom(r) {
  const md = r.metadata || {}, max = r.maxClients || CAPACITY, players = r.clients ?? 0, full = players >= max;
  return {
    id: r.roomId, name: md.name || 'Find Enemy', players, max, full, phase: md.phase || 'lobby', phaseLabel: phaseLabel(md.phase),
    minutes: md.duration ? Math.round(md.duration / 60) : null, joinable: !full && !r.locked, private: !!(md.isPrivate || r.isPrivate),
  };
}
/** Joinable public rooms first, then joinable private rooms, then full ones. Busiest first within each group. */
export const sortRooms = rooms => rooms.map(describeRoom).sort((a, b) => (b.joinable - a.joinable) || (a.private - b.private) || (b.players - a.players) || a.name.localeCompare(b.name));

/** Thrown when the build/page is configured so that online play cannot work; carries a ready-made message for the UI. */
export class ConfigError extends Error { constructor(friendly) { super(friendly.message); this.friendly = friendly; } }
/**
 * Detect a misconfigured game-server URL before trying to connect.
 * Returns null when fine, else { title, message }. Catches the two classic deployment mistakes: ws:// from an https page
 * (browsers block it) and a production build still pointing at localhost.
 */
const LAN = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|[^.]+\.local)$/i;
/** True for localhost and private/LAN addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x, *.local): i.e. a developer's own network. */
export const isLanHost = h => LAN.test(String(h || ''));
/**
 * Decide the game-server URL. Order: explicit VITE_GAME_SERVER_URL wins, EXCEPT that a localhost URL is rewritten to the page's own
 * host when the page is opened via a LAN address (so phones / other PCs on the network reach the server on the dev machine).
 * With no env var, a page on localhost/LAN uses `<same host>:2567`; a public site gets '' (= "not configured").
 */
export function resolveServerUrl(envUrl, { protocol = 'http:', host = 'localhost' } = {}) {
  const scheme = protocol === 'https:' ? 'wss' : 'ws';
  if (!envUrl) return isLanHost(host) ? `${scheme}://${host}:2567` : '';
  if (isLanHost(host) && /^(wss?|https?):\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(envUrl)) return envUrl.replace(/\/\/(localhost|127\.0\.0\.1|\[::1\])/i, `//${host}`);
  return envUrl;
}
export function checkServerUrl(url, { protocol = 'http:', host = 'localhost' } = {}) {
  if (!url) return { title: 'Game server not configured', message: 'Set VITE_GAME_SERVER_URL to your server address (wss://…) and redeploy the frontend.' };
  const local = /^(wss?|https?):\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url), pageLocal = isLanHost(host);
  if (protocol === 'https:' && /^(ws|http):\/\//i.test(url) && !local)
    return { title: 'Server address must be secure', message: `This page uses HTTPS, so browsers block ${url}. Set VITE_GAME_SERVER_URL to a wss:// address and redeploy.` };
  if (local && !pageLocal)
    return { title: 'Server address points to localhost', message: 'This build is configured to use a game server on localhost, which only works on the developer’s own machine. Set VITE_GAME_SERVER_URL to the hosted server (wss://…) and redeploy.' };
  return null;
}
