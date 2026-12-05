const LOGIN_URL = 'https://play.qobuz.com/login';
const BASE_PLAYER_URL = 'https://play.qobuz.com';
const DEFAULT_BUNDLE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

/**
 * Parse `appId` and candidate `appSecrets` directly from Qobuz `bundle.js` source text.
 * Extracted into a pure function so it is easy to unit test without network calls.
 *
 * @param {string} bundleText
 * @returns {{ appId: string, secrets: string[] }}
 */
export function parseSecretsFromBundle(bundleText) {
  const appIdMatch =
    /production\s*:\s*\{\s*api\s*:\s*\{\s*appId\s*:\s*["'](\d+)["']/.exec(bundleText) ||
    /appId\s*:\s*["'](\d+)["']/.exec(bundleText);

  if (!appIdMatch) {
    throw new Error('Could not locate Qobuz appId in bundle.js');
  }
  const appId = appIdMatch[1];

  // Match initialSeed("...", window.utimezone.<tz>)
  const seedRegex =
    /[a-zA-Z0-9_$]\.initialSeed\(\s*["']([^"']+)["']\s*,\s*window\.utimezone\.([a-zA-Z0-9_]+)\s*\)/g;
  const seeds = [];
  let match;
  while ((match = seedRegex.exec(bundleText)) !== null) {
    seeds.push({ seed: match[1], timezone: match[2].toLowerCase() });
  }

  const secrets = [];
  for (const { seed, timezone } of seeds) {
    const escapedTz = timezone.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Match localized timezone entry: name:".../Berlin",info:"...",extras:"..."
    const infoRegex = new RegExp(
      `name\\s*:\\s*["'][^"']*\\/${escapedTz}["']\\s*,\\s*info\\s*:\\s*["']([^"']+)["']\\s*,\\s*extras\\s*:\\s*["']([^"']+)["']`,
      'i',
    );
    const infoMatch = infoRegex.exec(bundleText);
    if (!infoMatch) continue;

    const combined = `${seed}${infoMatch[1]}${infoMatch[2]}`;
    if (combined.length <= 44) continue;

    const trimmedBase64 = combined.slice(0, -44);
    try {
      const decoded = Buffer.from(trimmedBase64, 'base64').toString('utf8').trim();
      if (/^[a-zA-Z0-9]{16,64}$/.test(decoded) && !secrets.includes(decoded)) {
        secrets.push(decoded);
      }
    } catch {
      // Ignore malformed candidate and try remaining timezones
    }
  }

  if (secrets.length === 0) {
    throw new Error('Could not extract any Qobuz app secrets from bundle.js');
  }

  return { appId, secrets };
}

/**
 * Extract bundle script URL path from play.qobuz.com/login HTML.
 * @param {string} html
 * @returns {string}
 */
export function parseBundlePathFromHtml(html) {
  const match =
    /<script[^>]+src=["'](\/resources\/[\d.]+\-[a-z0-9]+\/bundle\.js)["']/i.exec(html) ||
    /(\/resources\/[^\s"']+\/bundle\.js)/i.exec(html);

  if (!match) {
    throw new Error('Could not find Qobuz bundle.js path in login page HTML');
  }
  return match[1];
}

/**
 * Manages Qobuz app_id and app_secret resolution with in-memory caching.
 */
export class BundleCredentialProvider {
  /**
   * @param {object} [options]
   * @param {string | null} [options.appId]
   * @param {string[]} [options.appSecrets]
   * @param {typeof fetch} [options.fetchImpl]
   * @param {number} [options.ttlMs]
   */
  constructor(options = {}) {
    this.staticAppId = options.appId || null;
    this.staticSecrets = Array.isArray(options.appSecrets)
      ? options.appSecrets.filter(Boolean)
      : [];
    this.fetchImpl = options.fetchImpl || fetch;
    this.ttlMs = options.ttlMs || DEFAULT_BUNDLE_TTL_MS;
    this.cache = null;
    this.inflight = null;
  }

  /**
   * Return `{ appId, secrets }`, using static overrides if fully configured,
   * otherwise fetching and caching from play.qobuz.com.
   *
   * @param {boolean} [forceRefresh]
   * @returns {Promise<{ appId: string, secrets: string[], source: string }>}
   */
  async getCredentials(forceRefresh = false) {
    if (this.staticAppId && this.staticSecrets.length > 0) {
      return {
        appId: this.staticAppId,
        secrets: [...this.staticSecrets],
        source: 'env',
      };
    }

    const now = Date.now();
    if (!forceRefresh && this.cache && now < this.cache.expiresAt) {
      return {
        appId: this.staticAppId || this.cache.appId,
        secrets:
          this.staticSecrets.length > 0
            ? [...this.staticSecrets]
            : [...this.cache.secrets],
        source: 'cache',
      };
    }

    if (!this.inflight) {
      this.inflight = this.#fetchAndParse().finally(() => {
        this.inflight = null;
      });
    }

    const parsed = await this.inflight;
    return {
      appId: this.staticAppId || parsed.appId,
      secrets:
        this.staticSecrets.length > 0 ? [...this.staticSecrets] : [...parsed.secrets],
      source: 'bundle',
    };
  }

  async #fetchAndParse() {
    const loginRes = await this.fetchImpl(LOGIN_URL, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!loginRes.ok) {
      throw new Error(`Failed to fetch Qobuz login page (${loginRes.status})`);
    }
    const html = await loginRes.text();
    const bundlePath = parseBundlePathFromHtml(html);

    const bundleRes = await this.fetchImpl(`${BASE_PLAYER_URL}${bundlePath}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!bundleRes.ok) {
      throw new Error(`Failed to fetch Qobuz bundle.js (${bundleRes.status})`);
    }
    const bundleText = await bundleRes.text();
    const parsed = parseSecretsFromBundle(bundleText);

    this.cache = {
      appId: parsed.appId,
      secrets: parsed.secrets,
      expiresAt: Date.now() + this.ttlMs,
    };

    return parsed;
  }
    }
