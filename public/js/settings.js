// Player settings kept on this device: look speed, volume and music (0 is muted).
const read = (k, d) => { try { const v = parseFloat(localStorage.getItem(k)); return Number.isFinite(v) ? v : d; } catch (e) { return d; } };
export const settings = { look: read('tms_look', 1), volume: read('tms_vol', 0.8), music: read('tms_music', 0.6), invert: read('tms_invert', 0), rumble: read('tms_rumble', 1) };
export function saveSetting(k, v) {
  settings[k] = v;
  try { localStorage.setItem({ look: 'tms_look', volume: 'tms_vol', music: 'tms_music', invert: 'tms_invert', rumble: 'tms_rumble' }[k], v); } catch (e) { /* private mode */ }
}
