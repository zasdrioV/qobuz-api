import { md5 } from './config.js';

export const QOBUZ_API_BASE = 'https://www.qobuz.com/api.json/0.2';

export const QUALITY_MAP = Object.freeze({
  '5': 5,
  mp3: 5,
  '320': 5,
  '6': 6,
  flac: 6,
  cd: 6,
  lossless: 6,
  '7': 7,
  hires: 7,
  '24_96': 7,
  '96': 7,
  '27': 27,
  max: 27,
  hires_max: 27,
  '24_192': 27,
  '192': 27,
});

export const QUALITY_LABELS = Object.freeze({
  5: 'MP3 320 kbps',
  6: 'FLAC 16-bit / 44.1 kHz',
  7: 'FLAC 24-bit / <= 96 kHz',
  27: 'FLAC 24-bit / <= 192 kHz',
});

/**
 * Resolve friendly quality name or numeric ID into a valid Qobuz format_id.
 * @param {string | number | undefined | null} quality
 * @param {number} [fallback]
 * @returns {number}
 */
export function resolveFormatId(quality, fallback = 27) {
  if (quality === undefined || quality === null || quality === '') {
    return fallback;
  }
  const key = String(quality).trim().toLowerCase();
  if (key in QUALITY_MAP) {
    return QUALITY_MAP[key];
  }
  const num = Number.parseInt(key, 10);
  if ([5, 6, 7, 27].includes(num)) {
    return num;
  }
  throw new QobuzApiError(
    `Unsupported quality/format_id "${quality}". Valid values: 5 (mp3), 6 (flac/cd), 7 (hires/24_96), 27 (max/24_192).`,
    { status: 400, kind: 'validation' },
  );
}

/**
 * Parse a Qobuz web/share URL into `{ type, id }`.
 * Supports open.qobuz.com, play.qobuz.com, www.qobuz.com/<locale>/...
 *
 * @param {string} rawUrl
 * @returns {{ type: 'track' | 'album' | 'artist' | 'playlist' | 'label', id: string } | null}
 */
export function parseQobuzUrl(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl).trim());
  } catch {
    return null;
  }

  if (!url.hostname.endsWith('qobuz.com')) {
    return null;
  }

  const segments = url.pathname.split('/').filter(Boolean);
  const validTypes = new Set(['track', 'album', 'artist', 'playlist', 'label']);

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i].toLowerCase();
    if (validTypes.has(seg)) {
      // Handle both `/album/<id>` and `/<locale>/album/<slug>/<id>`
      const remaining = segments.slice(i + 1);
      if (remaining.length === 0) return null;
      const id = remaining[remaining.length - 1];
      if (!id) return null;
      return { type: /** @type {any} */ (seg), id };
    }
  }

  return null;
}

/**
 * Build MD5 signature for `track/getFileUrl`.
 * @param {{ trackId: string | number, formatId: number, intent: string, requestTs: number | string, appSecret: string }} params
 * @returns {string}
 */
export function signTrackFileUrl({
  trackId,
  formatId,
  intent = 'stream',
  requestTs,
  appSecret,
}) {
  const payload = `trackgetFileUrlformat_id${formatId}intent${intent}track_id${trackId}${requestTs}${appSecret}`;
  return md5(payload);
}

/**
 * Sanitize a string for safe download filenames.
 * @param {string} input
 * @returns {string}
 */
export function sanitizeFilename(input) {
  return String(input || 'track')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
}

export class QobuzApiError extends Error {
  /**
   * @param {string} message
   * @param {object} [opts]
   * @param {number} [opts.status]
   * @param {string} [opts.kind] - 'auth' | 'blocked' | 'rate_limit' | 'signature' | 'not_found' | 'validation' | 'upstream'
   * @param {any} [opts.payload]
   */
  constructor(message, opts = {}) {
    super(message);
    this.name = 'QobuzApiError';
    this.status = opts.status || 502;
    this.kind = opts.kind || 'upstream';
    this.payload = opts.payload ?? null;
  }
}

/**
 * Classify a Qobuz HTTP error status + JSON payload into an actionable failure kind.
 * @param {number} status
 * @param {any} body
 * @returns {QobuzApiError}
 */
export function classifyQobuzError(status, body) {
  const message =
    (body && typeof body === 'object' && (body.message || body.error)) ||
    (typeof body === 'string' && body) ||
    `Qobuz API error (HTTP ${status})`;
  const lower = String(message).toLowerCase();

  if (lower.includes('invalid request signature') || lower.includes('signature')) {
    return new QobuzApiError(message, { status, kind: 'signature', payload: body });
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('too many')) {
    return new QobuzApiError(message, { status: 429, kind: 'rate_limit', payload: body });
  }
  if (
    status === 401 ||
    lower.includes('user authentication') ||
    lower.includes('user_auth_token') ||
    lower.includes('invalid credentials') ||
    lower.includes('invalid user') ||
    lower.includes('token')
  ) {
    return new QobuzApiError(message, { status: 401, kind: 'auth', payload: body });
  }
  if (
    status === 403 ||
    lower.includes('blocked') ||
    lower.includes('forbidden') ||
    lower.includes('subscription') ||
    lower.includes('ineligible') ||
    lower.includes('not eligible') ||
    lower.includes('account')
  ) {
    return new QobuzApiError(message, { status: 403, kind: 'blocked', payload: body });
  }
  if (status === 404) {
    return new QobuzApiError(message, { status: 404, kind: 'not_found', payload: body });
  }
  if (status === 400) {
    return new QobuzApiError(message, { status: 400, kind: 'validation', payload: body });
  }
  return new QobuzApiError(message, { status, kind: 'upstream', payload: body });
}

/**
 * Low-level Qobuz v0.2 REST API HTTP client.
 */
export class QobuzClient {
  /**
   * @param {object} [options]
   * @param {typeof fetch} [options.fetchImpl]
   * @param {string} [options.baseUrl]
   * @param {number} [options.timeoutMs]
   */
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl || fetch;
    this.baseUrl = (options.baseUrl || QOBUZ_API_BASE).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs || 15000;
  }

  /**
   * Perform a GET request against a Qobuz v0.2 endpoint.
   * @param {string} endpoint
   * @param {Record<string, string | number | boolean | undefined | null>} params
   * @param {{ appId: string, userAuthToken?: string | null }} auth
   */
  async request(endpoint, params = {}, auth) {
    const cleanEndpoint = endpoint.replace(/^\/+/, '');
    const url = new URL(`${this.baseUrl}/${cleanEndpoint}`);

    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }

    const headers = {
      Accept: 'application/json',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    };

    if (auth?.appId) {
      headers['X-App-Id'] = auth.appId;
    }
    if (auth?.userAuthToken) {
      headers['X-User-Auth-Token'] = auth.userAuthToken;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(url.toString(), {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      const body = contentType.includes('application/json')
        ? await res.json().catch(() => null)
        : await res.text().catch(() => '');

      if (!res.ok) {
        throw classifyQobuzError(res.status, body);
      }

      if (body && typeof body === 'object' && body.status === 'error') {
        throw classifyQobuzError(res.status || 400, body);
      }

      return body;
    } catch (err) {
      if (err instanceof QobuzApiError) throw err;
      if (err?.name === 'AbortError') {
        throw new QobuzApiError(`Qobuz request timed out (${cleanEndpoint})`, {
          status: 504,
          kind: 'upstream',
        });
      }
      throw new QobuzApiError(err?.message || 'Network error calling Qobuz API', {
        status: 502,
        kind: 'upstream',
      });
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Authenticate with email/username + MD5 password.
   * @param {{ email: string, passwordMd5: string, appId: string }} opts
   */
  async login({ email, passwordMd5, appId }) {
    const data = await this.request(
      'user/login',
      {
        email,
        password: passwordMd5,
        app_id: appId,
      },
      { appId },
    );

    if (!data?.user_auth_token) {
      throw new QobuzApiError('Qobuz login succeeded without user_auth_token', {
        status: 401,
        kind: 'auth',
        payload: data,
      });
    }

    return data;
  }

  getTrack(trackId, auth) {
    return this.request('track/get', { track_id: trackId }, auth);
  }

  getAlbum(albumId, { extra = 'albumsFromSameArtist', limit = 50, offset = 0 } = {}, auth) {
    return this.request(
      'album/get',
      { album_id: albumId, extra, limit, offset },
      auth,
    );
  }

  getArtist(
    artistId,
    { extra = 'albums,playlists,tracks_appears_on', limit = 50, offset = 0 } = {},
    auth,
  ) {
    return this.request(
      'artist/get',
      { artist_id: artistId, extra, limit, offset },
      auth,
    );
  }

  getPlaylist(playlistId, { extra = 'tracks', limit = 100, offset = 0 } = {}, auth) {
    return this.request(
      'playlist/get',
      { playlist_id: playlistId, extra, limit, offset },
      auth,
    );
  }

  getLabel(labelId, { extra = 'albums', limit = 50, offset = 0 } = {}, auth) {
    return this.request(
      'label/get',
      { label_id: labelId, extra, limit, offset },
      auth,
    );
  }

  search({ query, type = 'all', limit = 20, offset = 0 }, auth) {
    const cleanType = String(type || 'all').trim().toLowerCase();
    const allowed = new Set(['all', 'albums', 'tracks', 'artists', 'playlists']);
    if (!allowed.has(cleanType)) {
      throw new QobuzApiError(
        `Invalid search type "${type}". Valid values: all, albums, tracks, artists, playlists.`,
        { status: 400, kind: 'validation' },
      );
    }

    return this.request(
      'catalog/search',
      {
        query,
        type: cleanType === 'all' ? undefined : cleanType,
        limit,
        offset,
      },
      auth,
    );
  }

  /**
   * Fetch signed streaming/download file URL for a track.
   */
  async getTrackFileUrl(
    { trackId, formatId = 27, intent = 'stream', appSecret, allowSample = false },
    auth,
  ) {
    const requestTs = Math.floor(Date.now() / 1000);
    const requestSig = signTrackFileUrl({
      trackId,
      formatId,
      intent,
      requestTs,
      appSecret,
    });

    const result = await this.request(
      'track/getFileUrl',
      {
        track_id: trackId,
        format_id: formatId,
        intent,
        request_ts: requestTs,
        request_sig: requestSig,
      },
      auth,
    );

    if (!result?.url) {
      throw new QobuzApiError(
        'Qobuz did not return a playable URL (track may be restricted or account ineligible for requested quality)',
        {
          status: 403,
          kind: 'blocked',
          payload: result,
        },
      );
    }

    if (!allowSample && result.sample === true) {
      throw new QobuzApiError(
        'Qobuz returned a 30s sample preview (credential subscription may be inactive or restricted)',
        {
          status: 403,
          kind: 'blocked',
          payload: result,
        },
      );
    }

    return result;
  }
}
