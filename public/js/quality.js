// Graphics tier. `LOW` is a live binding: phones default to it, and the menu
// can override either way before a match is built.
const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const read = () => { try { return localStorage.getItem('tms_gfx'); } catch (e) { return null; } };
const decide = (m) => (m === 'fast' ? true : m === 'high' ? false : touch);
export let LOW = decide(read());
export const quality = () => (LOW ? 'fast' : 'high');
export function setQuality(mode) {
  LOW = decide(mode);
  try { localStorage.setItem('tms_gfx', mode); } catch (e) { /* private mode */ }
}
