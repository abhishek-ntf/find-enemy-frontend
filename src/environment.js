// Change only this switch:
// true  -> Render + Vercel production URLs
// false -> localhost/LAN development URLs
export const PRODUCTION = true;

export const LOCAL_SERVER_URL = 'ws://localhost:2567';
export const PRODUCTION_SERVER_URL = 'wss://find-enemy.onrender.com';

export const SERVER_URL = PRODUCTION
  ? PRODUCTION_SERVER_URL
  : LOCAL_SERVER_URL;
