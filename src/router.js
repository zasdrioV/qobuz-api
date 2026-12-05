import crypto from 'node:crypto';
import { renderAdminDashboardHtml } from './admin-ui.js';
import { BundleCredentialProvider } from './bundle.js';
import { normalizePasswordMd5, parseConfigFromEnv } from './config.js';
import { CredentialPool } from './credential-pool.js';
import { CredentialStore, maskSecret } from './credential-store.js';
import { API_ENDPOINTS, renderApiDocsHtml } from './docs-ui.js';
import {
  QobuzApiError,
  QobuzClient,
  QUALITY_LABELS,
  parseQobuzUrl,
  resolveFormatId,
  sanitizeFilename,
} from './qobuz-client.js';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-API-Key, X-Admin-Key',
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

function timingSafeMatch(expected, actual) {
  if (!expected || !actual) return false;
  const a = Buffer.from(String(expected), 'utf8');
  const b = Buffer.from(String(actual), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractApiKey(request, url) {
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const headerKey = request.headers.get('x-api-key');
  if (headerKey) return headerKey.trim();
  const queryKey = url.searchParams.get('apikey') || url.searchParams.get('api_key');
  return queryKey ? queryKey.trim() : '';
}

function extractAdminKey(request, url) {
  const headerKey = request.headers.get('x-admin-key');
  if (headerKey) return headerKey.trim();
  const authHeader = request.headers.get('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const queryKey = url.searchParams.get('admin_key');
  return queryKey ? queryKey.trim() : '';
}

async function readJsonBody(request) {
  try {
    const text = await request.text();
    if (!text.trim()) return {};
    return JSON.parse(text);
  } catch {
    throw new QobuzApiError('Invalid JSON request body.', {
      status: 400,
      kind: 'validation',
    });
  }
}

function parseBool(value, defaultValue = false) {
  if (value === null || value === undefined || value === '') return defaultValue;
  const lower = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(lower)) return true;
  if (['0', 'false', 'no', 'off'].includes(lower)) return false;
  return defaultValue;
}

function parseIntParam(value, defaultValue, min = 0, max = 500) {
  if (value === null || value === undefined || value === '') return defaultValue;
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed)) return defaultValue;
  return Math.min(max, Math.max(min, parsed));
}

function buildFilename(track, formatId, mimeType) {
  const ext =
    formatId === 5 || String(mimeType).includes('mpeg') ? 'mp3' : 'flac';
  const artist =
    track?.performer?.name ||
    track?.album?.artist?.name ||
    track?.composer?.name ||
    'Unknown Artist';
  const title = track?.title || `Track ${track?.id || ''}`.trim();
  const base = sanitizeFilename(`${artist} - ${title}`);
  return { filename: `${base}.${ext}`, ext };
}

/**
 * Run async tasks over `items` with bounded concurrency.
 * @template T, R
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T, index: number) => Promise<R>} worker
 * @returns {Promise<R[]>}
 */
async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function runWorker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), items.length || 1) },
    () => runWorker(),
  );
  await Promise.all(workers);
  return results;
}

/**
 * Create a standalone request handler bound to a config/client/pool instance.
 * Accepting dependencies makes testing and warm Vercel reuse clean.
 *
 * @param {object} [deps]
 * @param {ReturnType<typeof parseConfigFromEnv>} [deps.config]
 * @param {typeof fetch} [deps.fetchImpl]
 * @param {QobuzClient} [deps.client]
 * @param {BundleCredentialProvider} [deps.bundleProvider]
 * @param {CredentialPool} [deps.pool]
 * @param {CredentialStore} [deps.store]
 */
export function createApp(deps = {}) {
  const config = deps.config || parseConfigFromEnv(process.env);
  const fetchImpl = deps.fetchImpl || fetch;
  const bundleProvider =
    deps.bundleProvider ||
    new BundleCredentialProvider({
      appId: config.appId,
      appSecrets: config.appSecrets,
      fetchImpl,
    });
  const client = deps.client || new QobuzClient({ fetchImpl });
  const store =
    deps.store ||
    new CredentialStore({
      config,
      fetchImpl,
    });
  const pool =
    deps.pool ||
    new CredentialPool({
      config,
      client,
      bundleProvider,
    });

  async function ensureSynced(force = false) {
    const { credentials, changed } = await store.sync(force);
    if (changed) {
      pool.replaceCredentials(credentials);
    }
  }

  /**
   * Fetch signed file URL + optional track details using multi-credential failover.
   */
  async function resolveTrackStream({
    trackId,
    formatId,
    intent,
    allowSample,
    region,
    fallback,
    includeTrack = true,
  }) {
    const exec = await pool.execute(
      async ({ auth, appSecret }) => {
        const [stream, track] = await Promise.all([
          client.getTrackFileUrl(
            { trackId, formatId, intent, appSecret, allowSample },
            auth,
          ),
          includeTrack ? client.getTrack(trackId, auth) : Promise.resolve(null),
        ]);
        return { stream, track };
      },
      { region, fallback, needsSecret: true },
    );

    const { stream, track } = exec.result;
    const effectiveFormat = stream.format_id || formatId;
    const { filename, ext } = buildFilename(
      track || { id: trackId },
      effectiveFormat,
      stream.mime_type,
    );

    return {
      stream,
      track,
      filename,
      ext,
      qualityLabel: QUALITY_LABELS[effectiveFormat] || `Format ${effectiveFormat}`,
      meta: exec.meta,
    };
  }

  async function handleAdminRoute(request, url, route) {
    if (!config.adminKey) {
      return jsonResponse(
        {
          ok: false,
          error:
            'ADMIN_KEY is not configured. Set ADMIN_KEY in your environment variables to manage credentials.',
        },
        503,
      );
    }

    const providedAdmin = extractAdminKey(request, url);
    if (!timingSafeMatch(config.adminKey, providedAdmin)) {
      return jsonResponse(
        {
          ok: false,
          error: 'Unauthorized. Provide a valid ADMIN_KEY via x-admin-key or Authorization: Bearer.',
        },
        401,
      );
    }

    await ensureSynced(true);

    if (route === '/admin/credentials' && request.method === 'GET') {
      const reveal = parseBool(url.searchParams.get('reveal'), false);
      const status = pool.getStatus();
      const statusById = new Map();
      for (const regInfo of Object.values(status.regions)) {
        for (const item of regInfo.credentials) {
          statusById.set(item.id, item);
        }
      }

      const credentials = store.credentials.map((c) => {
        const health = statusById.get(c.id) || {};
        const base = {
          id: c.id,
          region: c.region,
          authType: c.token ? 'token' : 'email_password',
          maskedToken: maskSecret(c.token),
          maskedEmail: c.email ? maskSecret(c.email) : null,
          hasAppOverride: Boolean(c.appId || c.appSecret),
          status: health.status || 'healthy',
          cooldownRemainingMs: health.cooldownRemainingMs || 0,
          successCount: health.successCount || 0,
          failureCount: health.failureCount || 0,
          lastFailureKind: health.lastFailureKind || null,
          lastError: health.lastError || null,
        };
        if (reveal) {
          base.token = c.token || null;
          base.email = c.email || null;
          base.appId = c.appId || null;
          base.appSecret = c.appSecret || null;
        }
        return base;
      });

      return jsonResponse({
        ok: true,
        persistence: store.getPersistenceInfo(),
        defaultRegion: config.defaultRegion,
        regions: status.regions,
        credentials,
        exportJson: reveal ? store.exportForEnv() : undefined,
      });
    }

    if (route === '/admin/credentials' && request.method === 'POST') {
      const body = await readJsonBody(request);
      try {
        const added = await store.addCredential(body);
        pool.replaceCredentials(store.credentials);
        return jsonResponse(
          {
            ok: true,
            persistence: store.getPersistenceInfo(),
            credential: {
              id: added.id,
              region: added.region,
              authType: added.token ? 'token' : 'email_password',
              maskedToken: maskSecret(added.token),
              maskedEmail: added.email ? maskSecret(added.email) : null,
            },
          },
          201,
        );
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 400);
      }
    }

    if (
      route === '/admin/credentials' &&
      (request.method === 'PATCH' || request.method === 'PUT')
    ) {
      const body = await readJsonBody(request);
      const id = (url.searchParams.get('id') || body.id || '').trim();
      if (!id) {
        return jsonResponse({ ok: false, error: 'Missing credential "id".' }, 400);
      }
      try {
        const updated = await store.updateCredential(id, body);
        pool.replaceCredentials(store.credentials);
        return jsonResponse({
          ok: true,
          persistence: store.getPersistenceInfo(),
          credential: {
            id: updated.id,
            region: updated.region,
            authType: updated.token ? 'token' : 'email_password',
            maskedToken: maskSecret(updated.token),
            maskedEmail: updated.email ? maskSecret(updated.email) : null,
          },
        });
      } catch (err) {
        const status = err.message.includes('not found') ? 404 : 400;
        return jsonResponse({ ok: false, error: err.message }, status);
      }
    }

    if (route === '/admin/credentials' && request.method === 'DELETE') {
      const id = (url.searchParams.get('id') || '').trim();
      let targetId = id;
      if (!targetId) {
        const body = await readJsonBody(request);
        targetId = String(body.id || '').trim();
      }
      if (!targetId) {
        return jsonResponse({ ok: false, error: 'Missing credential "id".' }, 400);
      }
      try {
        const removed = await store.removeCredential(targetId);
        pool.replaceCredentials(store.credentials);
        return jsonResponse({
          ok: true,
          persistence: store.getPersistenceInfo(),
          removed: { id: removed.id, region: removed.region },
        });
      } catch (err) {
        const status = err.message.includes('not found') ? 404 : 400;
        return jsonResponse({ ok: false, error: err.message }, status);
      }
    }

    if (route === '/admin/credentials/test' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const target = body.id
        ? String(body.id).trim()
        : {
            region: body.region || config.defaultRegion,
            token: body.token ? String(body.token).trim() : null,
            email: body.email ? String(body.email).trim() : null,
            passwordMd5: body.passwordMd5
              ? normalizePasswordMd5(body.passwordMd5)
              : body.password
                ? normalizePasswordMd5(body.password)
                : null,
            appId: body.appId ? String(body.appId).trim() : null,
            appSecret: body.appSecret ? String(body.appSecret).trim() : null,
          };

      const result = await pool.testCredential(target);
      return jsonResponse({ ok: true, result });
    }

    if (route === '/admin/credentials/reset' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const id = body.id ? String(body.id).trim() : null;
      const resetCount = pool.resetHealth(id);
      return jsonResponse({ ok: true, resetCount });
    }

    if (route === '/admin/credentials/import' && request.method === 'POST') {
      const body = await readJsonBody(request);
      const mode = body.mode === 'merge' ? 'merge' : 'replace';
      try {
        const saved = await store.importCredentials(body.credentials, mode);
        pool.replaceCredentials(saved);
        return jsonResponse({
          ok: true,
          persistence: store.getPersistenceInfo(),
          count: saved.length,
        });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 400);
      }
    }

    return jsonResponse({ ok: false, error: `Unknown admin route "${route}".` }, 404);
  }

  /**
   * Handle an incoming Web Standard Request and return a Web Standard Response.
   * @param {Request} request
   * @returns {Promise<Response>}
   */
  async function handleRequest(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    let route = url.pathname.replace(/\/+$/, '') || '/';
    if (route === '/api') route = '/';
    else if (route.startsWith('/api/')) route = route.slice(4);

    // Owner web dashboard UI (/admin or /dashboard)
    if ((route === '/admin' || route === '/dashboard') && (request.method === 'GET' || request.method === 'HEAD')) {
      return new Response(renderAdminDashboardHtml(), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    // Owner Admin API routes (/api/admin/*)
    if (route.startsWith('/admin/')) {
      try {
        return await handleAdminRoute(request, url, route);
      } catch (err) {
        if (err instanceof QobuzApiError) {
          return jsonResponse(
            { ok: false, error: err.message, kind: err.kind, details: err.payload },
            err.status || 502,
          );
        }
        return jsonResponse(
          { ok: false, error: err?.message || 'Internal Server Error' },
          500,
        );
      }
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse(
        { ok: false, error: `Method ${request.method} not allowed. Use GET.` },
        405,
      );
    }

    await ensureSynced(false);

    // Public root & help endpoint (HTML docs for browsers, detailed JSON for bots/CLI)
    if (route === '/' || route === '/help' || route === '/docs') {
      const format = (url.searchParams.get('format') || '').toLowerCase();
      const accept = (request.headers.get('accept') || '').toLowerCase();
      const wantsHtml =
        format === 'html' ||
        route === '/help' ||
        route === '/docs' ||
        (format !== 'json' && accept.includes('text/html'));

      if (wantsHtml && format !== 'json') {
        const baseUrl = `${url.protocol}//${url.host}`;
        return new Response(
          renderApiDocsHtml({
            baseUrl,
            authRequired: Boolean(config.apiAccessKey),
            configuredRegions: pool.listRegions(),
            defaultRegion: config.defaultRegion,
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-store',
            },
          },
        );
      }

      return jsonResponse({
        ok: true,
        name: 'Standalone Qobuz API',
        version: '1.0.0',
        description:
          'Standalone multi-region Qobuz REST API with automatic per-region credential failover.',
        helpPage: `${url.protocol}//${url.host}/help`,
        adminDashboard: `${url.protocol}//${url.host}/admin`,
        authRequired: Boolean(config.apiAccessKey),
        authMethods: config.apiAccessKey
          ? ['Authorization: Bearer <API_ACCESS_KEY>', 'x-api-key: <API_ACCESS_KEY>', '?apikey=<API_ACCESS_KEY>']
          : [],
        configuredRegions: pool.listRegions(),
        defaultRegion: config.defaultRegion,
        qualities: QUALITY_LABELS,
        endpoints: API_ENDPOINTS,
      });
    }

    // Optional API access key protection for all /api/* routes
    if (config.apiAccessKey) {
      const provided = extractApiKey(request, url);
      if (!timingSafeMatch(config.apiAccessKey, provided)) {
        return jsonResponse(
          {
            ok: false,
            error:
              'Unauthorized. Provide a valid API key via Authorization: Bearer <key>, x-api-key header, or ?apikey= query param.',
          },
          401,
        );
      }
    }

    const region = url.searchParams.get('region') || null;
    const fallbackParam = url.searchParams.get('fallback');
    const fallback =
      fallbackParam !== null ? parseBool(fallbackParam, false) : undefined;

    try {
      if (route === '/health' || route === '/regions') {
        const status = pool.getStatus();
        return jsonResponse({
          ok: true,
          bundleCache: {
            hasStaticAppId: Boolean(config.appId),
            hasStaticSecrets: config.appSecrets.length > 0,
            cachedInMemory: Boolean(bundleProvider.cache),
          },
          ...status,
        });
      }

      if (route === '/search') {
        const query = (
          url.searchParams.get('q') ||
          url.searchParams.get('query') ||
          ''
        ).trim();
        if (!query) {
          return jsonResponse(
            { ok: false, error: 'Missing required query parameter "q".' },
            400,
          );
        }
        const type = url.searchParams.get('type') || 'all';
        const limit = parseIntParam(url.searchParams.get('limit'), 20, 1, 100);
        const offset = parseIntParam(url.searchParams.get('offset'), 0, 0, 10000);

        const exec = await pool.execute(
          ({ auth }) => client.search({ query, type, limit, offset }, auth),
          { region, fallback },
        );
        return jsonResponse({ ok: true, meta: exec.meta, data: exec.result });
      }

      if (route === '/track') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          return jsonResponse({ ok: false, error: 'Missing required "id".' }, 400);
        }
        const exec = await pool.execute(({ auth }) => client.getTrack(id, auth), {
          region,
          fallback,
        });
        return jsonResponse({ ok: true, meta: exec.meta, data: exec.result });
      }

      if (route === '/album') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          return jsonResponse({ ok: false, error: 'Missing required "id".' }, 400);
        }
        const extra = url.searchParams.get('extra') || 'albumsFromSameArtist';
        const limit = parseIntParam(url.searchParams.get('limit'), 50, 1, 500);
        const offset = parseIntParam(url.searchParams.get('offset'), 0, 0, 10000);
        const exec = await pool.execute(
          ({ auth }) => client.getAlbum(id, { extra, limit, offset }, auth),
          { region, fallback },
        );
        return jsonResponse({ ok: true, meta: exec.meta, data: exec.result });
      }

      if (route === '/artist') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          return jsonResponse({ ok: false, error: 'Missing required "id".' }, 400);
        }
        const extra =
          url.searchParams.get('extra') || 'albums,playlists,tracks_appears_on';
        const limit = parseIntParam(url.searchParams.get('limit'), 50, 1, 500);
        const offset = parseIntParam(url.searchParams.get('offset'), 0, 0, 10000);
        const exec = await pool.execute(
          ({ auth }) => client.getArtist(id, { extra, limit, offset }, auth),
          { region, fallback },
        );
        return jsonResponse({ ok: true, meta: exec.meta, data: exec.result });
      }

      if (route === '/playlist') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          return jsonResponse({ ok: false, error: 'Missing required "id".' }, 400);
        }
        const extra = url.searchParams.get('extra') || 'tracks';
        const limit = parseIntParam(url.searchParams.get('limit'), 100, 1, 500);
        const offset = parseIntParam(url.searchParams.get('offset'), 0, 0, 10000);
        const exec = await pool.execute(
          ({ auth }) => client.getPlaylist(id, { extra, limit, offset }, auth),
          { region, fallback },
        );
        return jsonResponse({ ok: true, meta: exec.meta, data: exec.result });
      }

      if (route === '/label') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          return jsonResponse({ ok: false, error: 'Missing required "id".' }, 400);
        }
        const extra = url.searchParams.get('extra') || 'albums';
        const limit = parseIntParam(url.searchParams.get('limit'), 50, 1, 500);
        const offset = parseIntParam(url.searchParams.get('offset'), 0, 0, 10000);
        const exec = await pool.execute(
          ({ auth }) => client.getLabel(id, { extra, limit, offset }, auth),
          { region, fallback },
        );
        return jsonResponse({ ok: true, meta: exec.meta, data: exec.result });
      }

      if (route === '/stream' || route === '/download') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          return jsonResponse({ ok: false, error: 'Missing required "id".' }, 400);
        }
        const formatId = resolveFormatId(
          url.searchParams.get('quality') || url.searchParams.get('format_id'),
          27,
        );
        const intent =
          url.searchParams.get('intent') ||
          (route === '/download' ? 'download' : 'stream');
        const allowSample = parseBool(url.searchParams.get('allow_sample'), false);
        const includeTrack = parseBool(url.searchParams.get('include_track'), true);
        const mode = (url.searchParams.get('mode') || 'url').trim().toLowerCase();

        const resolved = await resolveTrackStream({
          trackId: id,
          formatId,
          intent,
          allowSample,
          region,
          fallback,
          includeTrack: includeTrack || mode === 'proxy',
        });

        if (route === '/download' && mode === 'redirect') {
          return new Response(null, {
            status: 302,
            headers: {
              Location: resolved.stream.url,
              'Cache-Control': 'no-store',
              ...CORS_HEADERS,
            },
          });
        }

        if (route === '/download' && mode === 'proxy') {
          const upstream = await fetchImpl(resolved.stream.url);
          if (!upstream.ok) {
            return jsonResponse(
              {
                ok: false,
                error: `Failed to fetch audio from Qobuz CDN (HTTP ${upstream.status})`,
              },
              502,
            );
          }

          const headers = new Headers(CORS_HEADERS);
          headers.set(
            'Content-Type',
            resolved.stream.mime_type ||
              upstream.headers.get('content-type') ||
              'application/octet-stream',
          );
          const contentLength = upstream.headers.get('content-length');
          if (contentLength) headers.set('Content-Length', contentLength);
          headers.set(
            'Content-Disposition',
            `attachment; filename="${resolved.filename.replace(/"/g, '')}"`,
          );
          headers.set('Cache-Control', 'no-store');

          return new Response(upstream.body, {
            status: 200,
            headers,
          });
        }

        return jsonResponse({
          ok: true,
          meta: resolved.meta,
          data: {
            track_id: resolved.stream.track_id || id,
            format_id: resolved.stream.format_id || formatId,
            quality: resolved.qualityLabel,
            mime_type: resolved.stream.mime_type,
            bit_depth: resolved.stream.bit_depth,
            sampling_rate: resolved.stream.sampling_rate,
            sample: Boolean(resolved.stream.sample),
            filename: resolved.filename,
            extension: resolved.ext,
            url: resolved.stream.url,
            download_url: resolved.stream.url,
            track: resolved.track,
          },
        });
      }

      if (route === '/album-download' || route === '/playlist-download') {
        const id = (url.searchParams.get('id') || '').trim();
        if (!id) {
          return jsonResponse({ ok: false, error: 'Missing required "id".' }, 400);
        }
        const formatId = resolveFormatId(
          url.searchParams.get('quality') || url.searchParams.get('format_id'),
          27,
        );
        const allowSample = parseBool(url.searchParams.get('allow_sample'), false);
        const limit = parseIntParam(url.searchParams.get('limit'), 50, 1, 200);
        const offset = parseIntParam(url.searchParams.get('offset'), 0, 0, 10000);

        const isAlbum = route === '/album-download';
        const collectionExec = await pool.execute(
          ({ auth }) =>
            isAlbum
              ? client.getAlbum(id, { extra: 'tracks', limit, offset }, auth)
              : client.getPlaylist(id, { extra: 'tracks', limit, offset }, auth),
          { region, fallback },
        );

        const collection = collectionExec.result;
        const items = collection?.tracks?.items || [];

        const tracks = await mapWithConcurrency(items, 4, async (track) => {
          try {
            const streamExec = await pool.execute(
              ({ auth, appSecret }) =>
                client.getTrackFileUrl(
                  {
                    trackId: track.id,
                    formatId,
                    intent: 'download',
                    appSecret,
                    allowSample,
                  },
                  auth,
                ),
              {
                region: collectionExec.meta.region,
                fallback,
                needsSecret: true,
              },
            );
            const stream = streamExec.result;
            const effectiveFormat = stream.format_id || formatId;
            const { filename, ext } = buildFilename(
              track,
              effectiveFormat,
              stream.mime_type,
            );
            return {
              id: track.id,
              title: track.title,
              track_number: track.track_number,
              disc_number: track.media_number,
              duration: track.duration,
              ok: true,
              format_id: effectiveFormat,
              mime_type: stream.mime_type,
              bit_depth: stream.bit_depth,
              sampling_rate: stream.sampling_rate,
              filename,
              extension: ext,
              url: stream.url,
              credentialId: streamExec.meta.credentialId,
              region: streamExec.meta.region,
            };
          } catch (err) {
            return {
              id: track.id,
              title: track.title,
              track_number: track.track_number,
              ok: false,
              error: err?.message || 'Failed to resolve track URL',
            };
          }
        });

        return jsonResponse({
          ok: true,
          meta: collectionExec.meta,
          data: {
            type: isAlbum ? 'album' : 'playlist',
            collection,
            tracks,
          },
        });
      }

      if (route === '/resolve') {
        const rawUrl = (url.searchParams.get('url') || '').trim();
        const parsed = parseQobuzUrl(rawUrl);
        if (!parsed) {
          return jsonResponse(
            {
              ok: false,
              error:
                'Invalid or unsupported Qobuz URL. Expected open.qobuz.com or play.qobuz.com track/album/artist/playlist/label URL.',
            },
            400,
          );
        }

        const wantDownload = parseBool(url.searchParams.get('download'), true);
        const formatId = resolveFormatId(
          url.searchParams.get('quality') || url.searchParams.get('format_id'),
          27,
        );
        const allowSample = parseBool(url.searchParams.get('allow_sample'), false);

        if (parsed.type === 'track') {
          if (wantDownload) {
            const resolved = await resolveTrackStream({
              trackId: parsed.id,
              formatId,
              intent: 'download',
              allowSample,
              region,
              fallback,
              includeTrack: true,
            });
            return jsonResponse({
              ok: true,
              resolved: parsed,
              meta: resolved.meta,
              data: {
                ...resolved.stream,
                filename: resolved.filename,
                extension: resolved.ext,
                track: resolved.track,
              },
            });
          }
          const exec = await pool.execute(
            ({ auth }) => client.getTrack(parsed.id, auth),
            { region, fallback },
          );
          return jsonResponse({
            ok: true,
            resolved: parsed,
            meta: exec.meta,
            data: exec.result,
          });
        }

        if (parsed.type === 'album') {
          const exec = await pool.execute(
            ({ auth }) => client.getAlbum(parsed.id, { extra: 'tracks' }, auth),
            { region, fallback },
          );
          if (!wantDownload) {
            return jsonResponse({
              ok: true,
              resolved: parsed,
              meta: exec.meta,
              data: exec.result,
            });
          }
          const items = exec.result?.tracks?.items || [];
          const tracks = await mapWithConcurrency(items, 4, async (track) => {
            try {
              const streamExec = await pool.execute(
                ({ auth, appSecret }) =>
                  client.getTrackFileUrl(
                    {
                      trackId: track.id,
                      formatId,
                      intent: 'download',
                      appSecret,
                      allowSample,
                    },
                    auth,
                  ),
                { region: exec.meta.region, fallback, needsSecret: true },
              );
              const stream = streamExec.result;
              const { filename, ext } = buildFilename(
                track,
                stream.format_id || formatId,
                stream.mime_type,
              );
              return {
                id: track.id,
                title: track.title,
                track_number: track.track_number,
                ok: true,
                filename,
                extension: ext,
                ...stream,
              };
            } catch (err) {
              return {
                id: track.id,
                title: track.title,
                ok: false,
                error: err?.message || 'Failed to resolve track URL',
              };
            }
          });
          return jsonResponse({
            ok: true,
            resolved: parsed,
            meta: exec.meta,
            data: { album: exec.result, tracks },
          });
        }

        if (parsed.type === 'artist') {
          const exec = await pool.execute(
            ({ auth }) => client.getArtist(parsed.id, {}, auth),
            { region, fallback },
          );
          return jsonResponse({
            ok: true,
            resolved: parsed,
            meta: exec.meta,
            data: exec.result,
          });
        }

        if (parsed.type === 'playlist') {
          const exec = await pool.execute(
            ({ auth }) => client.getPlaylist(parsed.id, {}, auth),
            { region, fallback },
          );
          return jsonResponse({
            ok: true,
            resolved: parsed,
            meta: exec.meta,
            data: exec.result,
          });
        }

        if (parsed.type === 'label') {
          const exec = await pool.execute(
            ({ auth }) => client.getLabel(parsed.id, {}, auth),
            { region, fallback },
          );
          return jsonResponse({
            ok: true,
            resolved: parsed,
            meta: exec.meta,
            data: exec.result,
          });
        }
      }

      return jsonResponse(
        { ok: false, error: `Unknown endpoint "${url.pathname}".` },
        404,
      );
    } catch (err) {
      if (err instanceof QobuzApiError) {
        return jsonResponse(
          {
            ok: false,
            error: err.message,
            kind: err.kind,
            details: err.payload,
          },
          err.status || 502,
        );
      }
      return jsonResponse(
        {
          ok: false,
          error: err?.message || 'Internal Server Error',
        },
        500,
      );
    }
  }

  return {
    handleRequest,
    pool,
    store,
    client,
    bundleProvider,
    config,
  };
}
