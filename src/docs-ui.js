import { QUALITY_LABELS } from './qobuz-client.js';

/**
 * Single source of truth for all API endpoints (used by both JSON and HTML docs).
 */
export const API_ENDPOINTS = [
  {
    category: 'Catalog & Metadata',
    method: 'GET',
    path: '/api/search',
    description: 'Search Qobuz catalog across tracks, albums, artists, and playlists.',
    params: [
      { name: 'q', required: true, desc: 'Search query text (alias: query).' },
      { name: 'type', required: false, desc: 'all (default), albums, tracks, artists, or playlists.' },
      { name: 'limit', required: false, desc: 'Results per page (1-100, default 20).' },
      { name: 'offset', required: false, desc: 'Pagination offset (default 0).' },
      { name: 'region', required: false, desc: 'Target credential region (e.g. US, GB, FR, or auto).' },
      { name: 'fallback', required: false, desc: 'true/false — fallback to other regions if target region fails.' },
    ],
    example: '/api/search?q=Miles+Davis&type=albums&limit=10&region=US',
  },
  {
    category: 'Catalog & Metadata',
    method: 'GET',
    path: '/api/track',
    description: 'Fetch full metadata for a single track (artist, album, duration, ISRC, audio specs).',
    params: [
      { name: 'id', required: true, desc: 'Qobuz track ID.' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/track?id=123456&region=US',
  },
  {
    category: 'Catalog & Metadata',
    method: 'GET',
    path: '/api/album',
    description: 'Fetch album metadata and its tracklist.',
    params: [
      { name: 'id', required: true, desc: 'Qobuz album ID.' },
      { name: 'extra', required: false, desc: 'Comma-separated extras (default: albumsFromSameArtist).' },
      { name: 'limit', required: false, desc: 'Tracklist limit (default 50).' },
      { name: 'offset', required: false, desc: 'Tracklist offset (default 0).' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/album?id=0088644374123&region=US',
  },
  {
    category: 'Catalog & Metadata',
    method: 'GET',
    path: '/api/artist',
    description: 'Fetch artist biography, discography albums, playlists, and appearances.',
    params: [
      { name: 'id', required: true, desc: 'Qobuz artist ID.' },
      { name: 'extra', required: false, desc: 'Default: albums,playlists,tracks_appears_on.' },
      { name: 'limit', required: false, desc: 'Pagination limit (default 50).' },
      { name: 'offset', required: false, desc: 'Pagination offset (default 0).' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/artist?id=64758&region=US',
  },
  {
    category: 'Catalog & Metadata',
    method: 'GET',
    path: '/api/playlist',
    description: 'Fetch playlist metadata and tracks.',
    params: [
      { name: 'id', required: true, desc: 'Qobuz playlist ID.' },
      { name: 'extra', required: false, desc: 'Default: tracks.' },
      { name: 'limit', required: false, desc: 'Track limit (default 100).' },
      { name: 'offset', required: false, desc: 'Track offset (default 0).' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/playlist?id=123456&region=US',
  },
  {
    category: 'Catalog & Metadata',
    method: 'GET',
    path: '/api/label',
    description: 'Fetch record label details and releases.',
    params: [
      { name: 'id', required: true, desc: 'Qobuz label ID.' },
      { name: 'extra', required: false, desc: 'Default: albums.' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/label?id=12345&region=US',
  },
  {
    category: 'Streaming & Downloading',
    method: 'GET',
    path: '/api/stream',
    description: 'Get a signed Qobuz CDN streaming URL, audio specs (bit depth, sample rate), and track metadata.',
    params: [
      { name: 'id', required: true, desc: 'Qobuz track ID.' },
      { name: 'quality', required: false, desc: '5/mp3, 6/flac, 7/hires, or 27/max (default 27). Alias: format_id.' },
      { name: 'intent', required: false, desc: 'stream (default) or download.' },
      { name: 'include_track', required: false, desc: 'true (default) or false to omit extra track metadata.' },
      { name: 'allow_sample', required: false, desc: 'false (default) — fails over if account returns 30s preview.' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/stream?id=123456&quality=flac&region=US',
  },
  {
    category: 'Streaming & Downloading',
    method: 'GET',
    path: '/api/download',
    description: 'Download a track via JSON CDN URL, 302 direct redirect, or proxied audio stream.',
    params: [
      { name: 'id', required: true, desc: 'Qobuz track ID.' },
      { name: 'quality', required: false, desc: '5/mp3, 6/flac, 7/hires, or 27/max (default 27).' },
      { name: 'mode', required: false, desc: 'url (default JSON), redirect (HTTP 302 to CDN), or proxy (file stream; Vercel 4.5MB limit applies).' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/download?id=123456&quality=max&mode=url&region=US',
  },
  {
    category: 'Streaming & Downloading',
    method: 'GET',
    path: '/api/album-download',
    description: 'Fetch album metadata and resolve signed download URLs for all tracks in one call (for bots/downloaders).',
    params: [
      { name: 'id', required: true, desc: 'Qobuz album ID.' },
      { name: 'quality', required: false, desc: '5/mp3, 6/flac, 7/hires, or 27/max (default 27).' },
      { name: 'limit', required: false, desc: 'Max tracks to resolve (default 50, max 200).' },
      { name: 'offset', required: false, desc: 'Track offset (default 0).' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/album-download?id=0088644374123&quality=flac&region=US',
  },
  {
    category: 'Streaming & Downloading',
    method: 'GET',
    path: '/api/playlist-download',
    description: 'Fetch playlist metadata and resolve signed download URLs for its tracks.',
    params: [
      { name: 'id', required: true, desc: 'Qobuz playlist ID.' },
      { name: 'quality', required: false, desc: '5/mp3, 6/flac, 7/hires, or 27/max (default 27).' },
      { name: 'limit', required: false, desc: 'Max tracks to resolve (default 50, max 200).' },
      { name: 'offset', required: false, desc: 'Track offset (default 0).' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/playlist-download?id=123456&quality=flac&region=US',
  },
  {
    category: 'Utilities',
    method: 'GET',
    path: '/api/resolve',
    description: 'Paste any open.qobuz.com, play.qobuz.com, or www.qobuz.com link to auto-detect type and fetch details/download URLs.',
    params: [
      { name: 'url', required: true, desc: 'Full Qobuz track/album/artist/playlist/label URL.' },
      { name: 'quality', required: false, desc: '5/mp3, 6/flac, 7/hires, or 27/max (default 27).' },
      { name: 'download', required: false, desc: 'true (default) to include signed download URLs for tracks/albums.' },
      { name: 'region', required: false, desc: 'Target credential region.' },
    ],
    example: '/api/resolve?url=https%3A%2F%2Fopen.qobuz.com%2Ftrack%2F123456&quality=flac',
  },
  {
    category: 'Health & Owner Admin',
    method: 'GET',
    path: '/api/health',
    description: 'Inspect configured regions and healthy vs. cooldown credential counts (alias: /api/regions).',
    params: [],
    example: '/api/health',
  },
  {
    category: 'Health & Owner Admin',
    method: 'GET',
    path: '/admin',
    description: 'Owner Credential Manager web dashboard (protected by ADMIN_KEY) to check, add, edit, test, and remove credentials.',
    params: [],
    example: '/admin',
  },
];

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[m]));
}

/**
 * Render a readable, interactive API Help & Entry Points page for browsers.
 * @param {object} ctx
 * @param {string} ctx.baseUrl
 * @param {boolean} ctx.authRequired
 * @param {string[]} ctx.configuredRegions
 * @param {string} ctx.defaultRegion
 */
export function renderApiDocsHtml({
  baseUrl,
  authRequired,
  configuredRegions,
  defaultRegion,
}) {
  const categories = [...new Set(API_ENDPOINTS.map((e) => e.category))];
  const regionsText = configuredRegions.length
    ? configuredRegions.join(', ')
    : 'None configured yet (add in /admin or Vercel env)';

  const qualityRows = Object.entries(QUALITY_LABELS)
    .map(([id, label]) => `<tr><td><code>${escapeHtml(id)}</code></td><td>${escapeHtml(label)}</td></tr>`)
    .join('');

  const sectionsHtml = categories
    .map((cat) => {
      const items = API_ENDPOINTS.filter((e) => e.category === cat);
      const cards = items
        .map((ep) => {
          const paramsHtml = ep.params.length
            ? `<ul class="params">${ep.params
                .map(
                  (p) =>
                    `<li><code>${escapeHtml(p.name)}</code>${
                      p.required ? ' <span class="req">required</span>' : ''
                    } — ${escapeHtml(p.desc)}</li>`,
                )
                .join('')}</ul>`
            : '<p class="muted" style="margin:6px 0 0;">No parameters required.</p>';

          return `<div class="ep">
            <div class="ep-head">
              <div><span class="method">${escapeHtml(ep.method)}</span> <code class="path">${escapeHtml(ep.path)}</code></div>
              <button class="btn-sm" data-try="${escapeHtml(ep.example)}">Load in Tester</button>
            </div>
            <p class="desc">${escapeHtml(ep.description)}</p>
            ${paramsHtml}
            <div class="example">Example: <code>${escapeHtml(baseUrl + ep.example)}</code></div>
          </div>`;
        })
        .join('');

      return `<section class="card"><h2>${escapeHtml(cat)}</h2>${cards}</section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Standalone Qobuz API — Endpoints & Docs</title>
  <style>
    :root {
      color-scheme: dark;
      --bg: #0b0f17;
      --panel: #131a26;
      --panel-2: #192232;
      --border: #273247;
      --text: #e6edf7;
      --muted: #93a3bd;
      --accent: #3b82f6;
      --ok: #22c55e;
      --warn: #f59e0b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .wrap { max-width: 1040px; margin: 0 auto; padding: 24px 16px 64px; }
    header { display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; align-items: center; margin-bottom: 18px; }
    h1 { margin: 0; font-size: 1.45rem; }
    h2 { margin: 0 0 12px; font-size: 1.1rem; color: #bfdbfe; }
    .sub { color: var(--muted); font-size: 0.92rem; }
    .card { background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin-bottom: 16px; }
    .meta-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); margin-bottom: 16px; }
    .stat { background: var(--panel-2); border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; }
    .stat-k { font-size: 0.76rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .stat-v { font-weight: 600; margin-top: 3px; word-break: break-word; }
    .ep { border-top: 1px solid var(--border); padding: 12px 0; }
    .ep:first-of-type { border-top: 0; padding-top: 0; }
    .ep:last-of-type { padding-bottom: 0; }
    .ep-head { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; align-items: center; }
    .method { display: inline-block; background: rgba(59,130,246,0.2); color: #93c5fd; font-weight: 700; font-size: 0.75rem; padding: 2px 7px; border-radius: 5px; }
    .path { font-size: 0.96rem; font-weight: 600; }
    .desc { margin: 6px 0; font-size: 0.92rem; }
    .params { margin: 6px 0 0 18px; padding: 0; font-size: 0.86rem; color: var(--muted); }
    .params li { margin: 2px 0; }
    .req { color: #fcd34d; font-size: 0.75rem; font-weight: 600; }
    .example { margin-top: 8px; font-size: 0.82rem; color: var(--muted); word-break: break-all; }
    code { background: var(--bg); padding: 1px 5px; border-radius: 4px; font-family: ui-monospace, monospace; font-size: 0.86em; color: #dbeafe; }
    a.btn, button {
      background: var(--accent); color: #fff; border: 0; border-radius: 7px;
      padding: 7px 12px; font-size: 0.84rem; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-block;
    }
    a.btn.sec, button.sec { background: var(--panel-2); border: 1px solid var(--border); color: var(--text); }
    button.btn-sm { background: var(--panel-2); border: 1px solid var(--border); color: var(--text); padding: 4px 9px; font-size: 0.78rem; }
    button.btn-sm:hover, a.btn.sec:hover { border-color: var(--accent); }
    input {
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 7px; padding: 8px 10px; font-size: 0.9rem; width: 100%;
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--border); }
    th { color: var(--muted); font-size: 0.78rem; text-transform: uppercase; }
    pre {
      background: var(--bg); border: 1px solid var(--border); border-radius: 8px;
      padding: 12px; overflow: auto; max-height: 320px; font-size: 0.82rem; margin: 10px 0 0;
    }
    .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .muted { color: var(--muted); font-size: 0.86rem; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Standalone Qobuz API</h1>
        <div class="sub">Multi-region Qobuz metadata, streaming, and download API</div>
      </div>
      <div class="row">
        <a class="btn sec" href="/?format=json">JSON Spec</a>
        <a class="btn" href="/admin">Owner Admin (/admin)</a>
      </div>
    </header>

    <div class="meta-grid">
      <div class="stat">
        <div class="stat-k">Base URL</div>
        <div class="stat-v"><code>${escapeHtml(baseUrl)}</code></div>
      </div>
      <div class="stat">
        <div class="stat-k">Configured Regions</div>
        <div class="stat-v">${escapeHtml(regionsText)}</div>
      </div>
      <div class="stat">
        <div class="stat-k">Default Region</div>
        <div class="stat-v">${escapeHtml(defaultRegion)}</div>
      </div>
      <div class="stat">
        <div class="stat-k">API Access Key</div>
        <div class="stat-v">${authRequired ? 'Required (Bearer / x-api-key / ?apikey=)' : 'Public (no API_ACCESS_KEY set)'}</div>
      </div>
    </div>

    <section class="card">
      <h2>Quick Endpoint Tester</h2>
      <div class="row">
        <input id="tryPath" value="/api/health" style="flex: 2 1 300px;" />
        <input id="tryKey" placeholder="Optional API_ACCESS_KEY" style="flex: 1 1 160px;" />
        <button id="runTryBtn">Send GET</button>
      </div>
      <pre id="tryOut">Click "Load in Tester" on any endpoint below or click "Send GET".</pre>
    </section>

    <section class="card">
      <h2>Audio Quality Codes (<code>?quality=</code> or <code>?format_id=</code>)</h2>
      <table>
        <thead><tr><th>Format ID</th><th>Audio Quality</th></tr></thead>
        <tbody>${qualityRows}</tbody>
      </table>
      <p class="muted" style="margin: 10px 0 0;">
        Aliases supported: <code>mp3</code> / <code>320</code> (=5), <code>flac</code> / <code>cd</code> / <code>lossless</code> (=6),
        <code>hires</code> / <code>24_96</code> (=7), <code>max</code> / <code>24_192</code> (=27).
      </p>
    </section>

    ${sectionsHtml}
  </div>

  <script>
    const tryPath = document.getElementById('tryPath');
    const tryKey = document.getElementById('tryKey');
    const tryOut = document.getElementById('tryOut');

    document.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-try]');
      if (!btn) return;
      tryPath.value = btn.dataset.try;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    document.getElementById('runTryBtn').addEventListener('click', async () => {
      const path = tryPath.value.trim() || '/api/health';
      const headers = {};
      if (tryKey.value.trim()) headers['x-api-key'] = tryKey.value.trim();
      tryOut.textContent = 'Loading ' + path + ' ...';
      try {
        const res = await fetch(path, { headers });
        const text = await res.text();
        tryOut.textContent = 'HTTP ' + res.status + '\\n\\n' + text;
      } catch (err) {
        tryOut.textContent = 'Error: ' + err.message;
      }
    });
  </script>
</body>
</html>`;
}
