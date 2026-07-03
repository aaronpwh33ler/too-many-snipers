// Local map library (localStorage) + JSON export/import/share.

import { toast, slugify } from './util.js';

const INDEX_KEY = 'tms.maps.index';
const MAP_PREFIX = 'tms.map.';
const CURRENT_KEY = 'tms.currentId';

export function loadIndex() {
  try { return JSON.parse(localStorage.getItem(INDEX_KEY)) || []; }
  catch { return []; }
}

function saveIndex(index) {
  localStorage.setItem(INDEX_KEY, JSON.stringify(index));
}

export function getCurrentId() { return localStorage.getItem(CURRENT_KEY); }
export function setCurrentId(id) { localStorage.setItem(CURRENT_KEY, id); }

export function loadMap(id) {
  try { return JSON.parse(localStorage.getItem(MAP_PREFIX + id)); }
  catch { return null; }
}

export function saveMap(map, thumb = null) {
  map.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(MAP_PREFIX + map.id, JSON.stringify(map));
  } catch (e) {
    toast('Storage full — delete old maps or export this one.', true, 4500);
    return false;
  }
  const index = loadIndex();
  const existing = index.find(m => m.id === map.id);
  if (existing) {
    existing.name = map.name;
    existing.updatedAt = map.updatedAt;
    if (thumb) existing.thumb = thumb;
  } else {
    index.unshift({ id: map.id, name: map.name, updatedAt: map.updatedAt, thumb });
  }
  index.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  saveIndex(index);
  return true;
}

export function deleteMap(id) {
  localStorage.removeItem(MAP_PREFIX + id);
  saveIndex(loadIndex().filter(m => m.id !== id));
}

export function exportMap(map) {
  const blob = new Blob([JSON.stringify(map, null, 1)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = slugify(map.name) + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function shareMap(map) {
  const file = new File([JSON.stringify(map, null, 1)], slugify(map.name) + '.json',
    { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: map.name });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  exportMap(map); // fallback
}

export function readMapFile(file) {
  return file.text().then(text => {
    const map = JSON.parse(text);
    if (map.format !== 'tms-map' || !map.terrain || !Array.isArray(map.terrain.heights)) {
      throw new Error('Not a Too Many Snipers map file');
    }
    return map;
  });
}
