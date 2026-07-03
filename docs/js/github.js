// Optional: commit the current map to <repo>/maps/<slug>.json via the
// GitHub contents API using a user-supplied fine-grained token.

import { slugify } from './util.js';

const CFG_KEY = 'tms.github';

export function loadGithubConfig() {
  try {
    return JSON.parse(localStorage.getItem(CFG_KEY)) ||
      { repo: 'aaronpwh33ler/too-many-snipers', branch: 'main', token: '' };
  } catch {
    return { repo: 'aaronpwh33ler/too-many-snipers', branch: 'main', token: '' };
  }
}

export function saveGithubConfig(cfg) {
  localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
}

export async function pushMapToGithub(map, cfg) {
  const repo = (cfg.repo || '').trim();
  const branch = (cfg.branch || 'main').trim();
  const token = (cfg.token || '').trim();
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Repo must look like owner/repo');
  if (!token) throw new Error('Paste a GitHub token first');

  const path = `maps/${slugify(map.name)}.json`;
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = {
    'Authorization': `Bearer ${token}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };

  // Need the existing file's sha (if any) to update it.
  let sha;
  const probe = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
  if (probe.status === 200) {
    sha = (await probe.json()).sha;
  } else if (probe.status !== 404) {
    throw new Error(`GitHub read failed (${probe.status}) — check repo/branch/token`);
  }

  const json = JSON.stringify(map, null, 1);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  const content = btoa(bin);

  const res = await fetch(apiUrl, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      message: `${sha ? 'Update' : 'Add'} map: ${map.name}`,
      content,
      branch,
      ...(sha ? { sha } : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`GitHub commit failed (${res.status}): ${body.message || 'unknown error'}`);
  }
  return path;
}
