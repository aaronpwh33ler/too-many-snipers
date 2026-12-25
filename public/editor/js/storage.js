// Local level library (localStorage) + JSON export/import/share.
// The game menu (../js/main.js) reads the same keys to list custom maps.

import { toast, slugify } from './util.js';

const INDEX_KEY = 'tms.levels.index';
const LEVEL_PREFIX = 'tms.level.';
const CURRENT_KEY = 'tms.currentLevelId';

export function loadIndex() {
  try { return JSON.parse(localStorage.getItem(INDEX_KEY)) || []; }
  catch { return []; }
}

function saveIndex(index) {
  localStorage.setItem(INDEX_KEY, JSON.stringify(index));
}

export function getCurrentId() { return localStorage.getItem(CURRENT_KEY); }
export function setCurrentId(id) { localStorage.setItem(CURRENT_KEY, id); }

export function loadLevel(id) {
  try { return JSON.parse(localStorage.getItem(LEVEL_PREFIX + id)); }
  catch { return null; }
}

export function saveLevel(level, thumb = null) {
  level.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(LEVEL_PREFIX + level.id, JSON.stringify(level));
  } catch (e) {
    toast('Storage full — delete old maps or export this one.', true, 4500);
    return false;
  }
  const index = loadIndex();
  const existing = index.find(m => m.id === level.id);
  if (existing) {
    existing.name = level.name;
    existing.biome = level.mapId;
    existing.updatedAt = level.updatedAt;
    if (thumb) existing.thumb = thumb;
  } else {
    index.unshift({ id: level.id, name: level.name, biome: level.mapId, updatedAt: level.updatedAt, thumb });
  }
  index.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  saveIndex(index);
  return true;
}

export function deleteLevel(id) {
  localStorage.removeItem(LEVEL_PREFIX + id);
  saveIndex(loadIndex().filter(m => m.id !== id));
}

export function exportLevel(level) {
  const blob = new Blob([JSON.stringify(level, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = slugify(level.name) + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function shareLevel(level) {
  const file = new File([JSON.stringify(level, null, 1)], slugify(level.name) + '.json',
    { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: level.name });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  exportLevel(level); // fallback
}

export function readLevelFile(file) {
  return file.text().then(text => {
    const level = JSON.parse(text);
    if (level.format !== 'tms-level-v1' || !Array.isArray(level.props)) {
      throw new Error('Not a Too Many Snipers level file (tms-level-v1)');
    }
    return level;
  });
}
