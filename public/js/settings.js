// Player settings kept on this device: look speed and volume (0 is muted).
const read = (k, d) => { try { const v = parseFloat(localStorage.getItem(k)); return Number.isFinite(v) ? v : d; } catch (e) { return d; } };
export const settings = { look: read('tms_look', 1), volume: read('tms_vol', 0.8) };
export function saveSetting(k, v) {
  settings[k] = v;
  try { localStorage.setItem({ look: 'tms_look', volume: 'tms_vol' }[k], v); } catch (e) { /* private mode */ }
}
