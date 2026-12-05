import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Compute lowercase hexadecimal MD5 digest for a string.
 * @param {string} value
 * @returns {string}
 */
export function md5(value) {
  return crypto.createHash('md5').update(String(value), 'utf8').digest('hex');
}

/**
 * Normalize a password into a 32-char lowercase MD5 hash.
 * If already a 32-char hex MD5 string, returns it lowercased as-is.
 * @param {string} password
 * @returns {string}
 */
export function normalizePasswordMd5(password) {
  const trimmed = String(password || '').trim();
  if (/^[a-f0-9]{32}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return md5(trimmed);
}

/**
 * Normalize a region code (e.g. "us" -> "US", "UK" -> "GB").
 * @param {string | undefined | null} region
 * @returns {string}
 */
export function normalizeRegion(region) {
  const clean = String(region || '').trim().toUpperCase();
  if (clean === 'UK') return 'GB';
  return clean;
}

/**
 * Load `.env` file into `process.env` (for local runs without external dotenv).
 * Does not overwrite existing environment variables.
 * @param {string} [cwd]
 */
export function loadLocalEnvFile(cwd = process.cwd()) {
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(cwd, filename);
    if (!fs.existsSync(filePath)) continue;

    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined || process.env[key] === '') {
        process.env[key] = val;
      }
    }
  }
}

/**
 * Parse a JSON credential entry into a normalized credential object.
 * @param {Record<string, any>} raw
 * @param {number} index
 * @param {string} defaultRegion
 */
export function normalizeCredentialEntry(raw, index, defaultRegion) {
  const region = normalizeRegion(raw.region || raw.country || defaultRegion || 'US');
  const token = raw.token || raw.user_auth_token || raw.userAuthToken || '';
  const email = raw.email || raw.username || '';
  const passwordMd5 = raw.passwordMd5
    ? normalizePasswordMd5(raw.passwordMd5)
    : raw.password
      ? normalizePasswordMd5(raw.password)
      : '';

  if (!token && (!email || !passwordMd5)) {
    return null;
  }

  return {
    id: String(raw.id || raw.label || `${region.toLowerCase()}-${index + 1}`),
    region,
    token: String(token).trim() || null,
    email: String(email).trim() || null,
    passwordMd5: passwordMd5 || null,
    appId: raw.appId || raw.app_id ? String(raw.appId || raw.app_id).trim() : null,
    appSecret:
      raw.appSecret || raw.app_secret
        ? String(raw.appSecret || raw.app_secret).trim()
        : null,
  };
}

/**
 * Parse all Qobuz credentials and API settings from environment variables.
 * Supports:
 * - QOBUZ_CREDENTIALS_JSON (JSON array of credential objects)
 * - QOBUZ_TOKENS_<REGION> (comma-separated auth tokens)
 * - QOBUZ_ACCOUNTS_<REGION> (comma-separated email:password pairs)
 * - QOBUZ_USER_AUTH_TOKEN / QOBUZ_EMAIL + QOBUZ_PASSWORD (single fallback)
 *
 * @param {NodeJS.ProcessEnv} [env]
 */
export function parseConfigFromEnv(env = process.env) {
  const defaultRegion = normalizeRegion(env.QOBUZ_DEFAULT_REGION || 'US') || 'US';
  const allowRegionFallback =
    String(env.QOBUZ_ALLOW_REGION_FALLBACK || '').toLowerCase() === 'true';
  const cooldownMs = Math.max(
    1000,
    Number.parseInt(env.QOBUZ_CREDENTIAL_COOLDOWN_MS || '300000', 10) || 300000,
  );

  const credentials = [];
  const seenKeys = new Set();

  const pushUnique = (entry) => {
    if (!entry) return;
    const dedupeKey = `${entry.region}|${entry.token || ''}|${entry.email || ''}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    credentials.push(entry);
  };

  // 1. QOBUZ_CREDENTIALS_JSON
  if (env.QOBUZ_CREDENTIALS_JSON && env.QOBUZ_CREDENTIALS_JSON.trim()) {
    let parsed;
    try {
      parsed = JSON.parse(env.QOBUZ_CREDENTIALS_JSON);
    } catch (err) {
      throw new Error(`Invalid QOBUZ_CREDENTIALS_JSON: ${err.message}`);
    }
    if (!Array.isArray(parsed)) {
      throw new Error('QOBUZ_CREDENTIALS_JSON must be a JSON array');
    }
    parsed.forEach((item, idx) => {
      if (item && typeof item === 'object') {
        pushUnique(normalizeCredentialEntry(item, idx, defaultRegion));
      }
    });
  }

  // 2. QOBUZ_TOKENS_<REGION> and QOBUZ_ACCOUNTS_<REGION>
  const envKeys = Object.keys(env).sort();
  for (const key of envKeys) {
    const tokenMatch = /^QOBUZ_TOKENS_([A-Za-z0-9_-]+)$/.exec(key);
    if (tokenMatch && env[key]) {
      const region = normalizeRegion(tokenMatch[1]);
      const tokens = env[key]
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      tokens.forEach((token, idx) => {
        pushUnique(
          normalizeCredentialEntry(
            { id: `${region.toLowerCase()}-tok-${idx + 1}`, region, token },
            idx,
            region,
          ),
        );
      });
    }

    const acctMatch = /^QOBUZ_ACCOUNTS_([A-Za-z0-9_-]+)$/.exec(key);
    if (acctMatch && env[key]) {
      const region = normalizeRegion(acctMatch[1]);
      const pairs = env[key]
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean);
      pairs.forEach((pair, idx) => {
        const sep = pair.indexOf(':');
        if (sep <= 0) return;
        const email = pair.slice(0, sep).trim();
        const password = pair.slice(sep + 1).trim();
        if (!email || !password) return;
        pushUnique(
          normalizeCredentialEntry(
            { id: `${region.toLowerCase()}-acct-${idx + 1}`, region, email, password },
            idx,
            region,
          ),
        );
      });
    }
  }

  // 3. Single-credential fallback
  if (env.QOBUZ_USER_AUTH_TOKEN || (env.QOBUZ_EMAIL && (env.QOBUZ_PASSWORD || env.QOBUZ_PASSWORD_MD5))) {
    pushUnique(
      normalizeCredentialEntry(
        {
          id: `${defaultRegion.toLowerCase()}-default`,
          region: defaultRegion,
          token: env.QOBUZ_USER_AUTH_TOKEN,
          email: env.QOBUZ_EMAIL,
          password: env.QOBUZ_PASSWORD,
          passwordMd5: env.QOBUZ_PASSWORD_MD5,
        },
        0,
        defaultRegion,
      ),
    );
  }

  const appSecrets = [];
  if (env.QOBUZ_APP_SECRET) appSecrets.push(env.QOBUZ_APP_SECRET.trim());
  if (env.QOBUZ_APP_SECRETS) {
    for (const s of env.QOBUZ_APP_SECRETS.split(',')) {
      const clean = s.trim();
      if (clean && !appSecrets.includes(clean)) appSecrets.push(clean);
    }
  }

  return {
    apiAccessKey: env.API_ACCESS_KEY ? env.API_ACCESS_KEY.trim() : null,
    adminKey: env.ADMIN_KEY ? env.ADMIN_KEY.trim() : null,
    appId: env.QOBUZ_APP_ID ? env.QOBUZ_APP_ID.trim() : null,
    appSecrets,
    defaultRegion,
    allowRegionFallback,
    cooldownMs,
    credentials,
  };
}
