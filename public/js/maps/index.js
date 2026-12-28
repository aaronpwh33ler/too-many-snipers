// Every battlefield. Each belongs to one operative (`home`, an id from
// soldier.js) and they are listed in the operatives' order.
import highlands from './highlands.js';
import canyon from './canyon.js';
import quarry from './quarry.js';
import rooftops from './rooftops.js';
import foundry from './foundry.js';
import outpost from './outpost.js';
import neon from './neon.js';
import highsteel from './highsteel.js';
import frontier from './frontier.js';

export const MAPS = [highlands, canyon, quarry, rooftops, foundry, outpost, neon, highsteel, frontier];
const byId = new Map(MAPS.map((m) => [m.id, m]));
export const mapById = (id) => byId.get(id) || byId.get('canyon');
export const isMap = (id) => byId.has(id);
/** The map an operative comes from. */
export const homeOf = (operative) => MAPS.find((m) => m.home === operative) || MAPS[0];
