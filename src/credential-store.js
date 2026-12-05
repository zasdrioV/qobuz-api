import fs from 'node:fs';
import path from 'node:path';
import { normalizeCredentialEntry, normalizeRegion } from './config.js';

const KV_KEY = 'qobuz_api:credentials:v1';
const DEFAULT_SYNC_TTL_MS = 10_000;

/**
 * Mask a sensitive string for safe display in admin tables.
 * @param {string | null | undefined} value
 * @returns {string | null}
 */
export function maskSecret(value) {
  if (!value) return null;
  const s = String(value);
  if (s.length <= 8) return '*'.repeat(s.length);
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

/**
 * Persistent credential store supporting:
 * 1. Upstash / Vercel KV REST API (`KV_REST_API_URL` + `KV_REST_API_TOKEN`, or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`)
 * 2. Local JSON file (`CREDENTIALS_FILE`, `.qobuz-credentials.json` locally, or `/tmp/qobuz-credentials.json` on Vercel)
 *
 * Falls back gracefully to seeded environment credentials on first load.
 */
export class CredentialStore {
  /**
   * @param {object} options
   * @param {ReturnType<import('./config.js').parseConfigFromEnv>} options.config
   * @param {typeof fetch} [options.fetchImpl]
   * @param {NodeJS.ProcessEnv} [options.env]
   * @param {number} [options.syncTtlMs]
   */
  constructor({ config, fetchImpl = fetch, env = process.env, syncTtlMs = DEFAULT_SYNC_TTL_MS }) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.syncTtlMs = syncTtlMs;

    const kvUrl = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '';
    const kvToken = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '';

    this.kvUrl = kvUrl ? kvUrl.replace(/\/+$/, '') : null;
    this.kvToken = kvToken || null;
    this.isVercel = Boolean(env.VERCEL);

    if (env.CREDENTIALS_FILE) {
      this.filePath = path.resolve(env.CREDENTIALS_FILE);
    } else if (this.isVercel) {
      this.filePath = '/tmp/qobuz-credentials.json';
    } else {
      this.filePath = path.resolve(process.cwd(), '.qobuz-credentials.json');
    }

    this.mode = this.kvUrl && this.kvToken
      ? 'kv'
      : this.isVercel
        ? 'memory-tmp'
        : 'file';

    this.credentials = (config.credentials || []).map((c, idx) =>
      normalizeCredentialEntry(c, idx, config.defaultRegion),
    ).filter(Boolean);

    this.initialized = false;
    this.lastSyncAt = 0;
    this.version = 0;
  }

  getPersistenceInfo() {
    return {
      mode: this.mode,
      persistentAcrossColdStarts: this.mode === 'kv' || this.mode === 'file',
      kvConfigured: Boolean(this.kvUrl && this.kvToken),
      filePath: this.mode !== 'kv' ? this.filePath : null,
      version: this.version,
    };
  }

  /**
   * Ensure credentials are loaded from the backing store (with short TTL cache for KV).
   * @param {boolean} [force]
   * @returns {Promise<{ credentials: any[], changed: boolean }>}
   */
  async sync(force = false) {
    const now = Date.now();
    if (!force && this.initialized && now - this.lastSyncAt < this.syncTtlMs) {
      return { credentials: this.credentials, changed: false };
    }

    let loaded = null;
    if (this.mode === 'kv') {
      loaded = await this.#readFromKv();
    } else {
      loaded = this.#readFromFile();
    }

    this.initialized = true;
    this.lastSyncAt = now;

    if (loaded && Array.isArray(loaded.credentials)) {
      const normalized = loaded.credentials
        .map((item, idx) =>
          normalizeCredentialEntry(item, idx, this.config.defaultRegion),
        )
        .filter(Boolean);

      const nextVersion = Number(loaded.version || 1);
      const changed = nextVersion !== this.version || this.credentials.length !== normalized.length;
      this.credentials = normalized;
      this.version = nextVersion;
      return { credentials: this.credentials, changed };
    }

    return { credentials: this.credentials, changed: false };
  }

  /**
   * Save the full credentials list to the backing store.
   * @param {any[]} nextCredentials
   */
  async saveAll(nextCredentials) {
    const normalized = nextCredentials
      .map((item, idx) =>
        normalizeCredentialEntry(item, idx, this.config.defaultRegion),
      )
      .filter(Boolean);

    this.credentials = normalized;
    this.version += 1;
    this.initialized = true;
    this.lastSyncAt = Date.now();

    const payload = {
      version: this.version,
      updatedAt: new Date().toISOString(),
      credentials: normalized.map((c) => this.#serializeForStorage(c)),
    };

    if (this.mode === 'kv') {
      await this.#writeToKv(payload);
    } else {
      this.#writeToFile(payload);
    }

    return this.credentials;
  }

  /**
   * Add a new credential entry.
   * @param {Record<string, any>} rawInput
   */
  async addCredential(rawInput) {
    await this.sync(true);

    const region = normalizeRegion(
      rawInput.region || rawInput.country || this.config.defaultRegion || 'US',
    );
    if (!region) {
      throw new Error('Region is required (e.g. US, GB, FR).');
    }

    const baseId =
      String(rawInput.id || rawInput.label || '').trim() ||
      this.#generateId(region);

    if (this.credentials.some((c) => c.id === baseId)) {
      throw new Error(`Credential ID "${baseId}" already exists.`);
    }

    const normalized = normalizeCredentialEntry(
      { ...rawInput, id: baseId, region },
      this.credentials.length,
      region,
    );
    if (!normalized) {
      throw new Error(
        'Credential must include either `token` (`user_auth_token`) or both `email` and `password`.',
      );
    }

    await this.saveAll([...this.credentials, normalized]);
    return normalized;
  }

  /**
   * Update an existing credential by ID.
   * @param {string} id
   * @param {Record<string, any>} patch
   */
  async updateCredential(id, patch) {
    await this.sync(true);

    const idx = this.credentials.findIndex((c) => c.id === id);
    if (idx === -1) {
      throw new Error(`Credential "${id}" not found.`);
    }

    const existing = this.credentials[idx];
    const nextRegion = patch.region !== undefined
      ? normalizeRegion(patch.region)
      : existing.region;

    const merged = {
      id: patch.newId ? String(patch.newId).trim() : existing.id,
      region: nextRegion || existing.region,
      token:
        patch.token !== undefined
          ? String(patch.token).trim() || null
          : existing.token,
      email:
        patch.email !== undefined
          ? String(patch.email).trim() || null
          : existing.email,
      password:
        patch.password !== undefined && String(patch.password).trim() !== ''
          ? String(patch.password).trim()
          : undefined,
      passwordMd5:
        patch.passwordMd5 !== undefined
          ? patch.passwordMd5
          : patch.password !== undefined
            ? undefined
            : existing.passwordMd5,
      appId:
        patch.appId !== undefined
          ? String(patch.appId).trim() || null
          : existing.appId,
      appSecret:
        patch.appSecret !== undefined
          ? String(patch.appSecret).trim() || null
          : existing.appSecret,
    };

    if (merged.id !== existing.id && this.credentials.some((c) => c.id === merged.id)) {
      throw new Error(`Credential ID "${merged.id}" already exists.`);
    }

    const normalized = normalizeCredentialEntry(merged, idx, this.config.defaultRegion);
    if (!normalized) {
      throw new Error(
        'Updated credential must retain either `token` or `email` + `password`.',
      );
    }

    const copy = [...this.credentials];
    copy[idx] = normalized;
    await this.saveAll(copy);
    return normalized;
  }

  /**
   * Remove a credential by ID.
   * @param {string} id
   */
  async removeCredential(id) {
    await this.sync(true);
    const idx = this.credentials.findIndex((c) => c.id === id);
    if (idx === -1) {
      throw new Error(`Credential "${id}" not found.`);
    }
    const [removed] = this.credentials.splice(idx, 1);
    await this.saveAll(this.credentials);
    return removed;
  }

  /**
   * Import an array of credential objects (merge or replace).
   * @param {any[]} items
   * @param {'replace' | 'merge'} [mode]
   */
  async importCredentials(items, mode = 'replace') {
    if (!Array.isArray(items)) {
      throw new Error('Credentials payload must be a JSON array.');
    }
    await this.sync(true);

    const incoming = items
      .map((item, idx) =>
        normalizeCredentialEntry(item, idx, this.config.defaultRegion),
      )
      .filter(Boolean);

    if (mode === 'replace') {
      await this.saveAll(incoming);
      return this.credentials;
    }

    const map = new Map(this.credentials.map((c) => [c.id, c]));
    for (const item of incoming) {
      map.set(item.id, item);
    }
    await this.saveAll(Array.from(map.values()));
    return this.credentials;
  }

  /**
   * Export storage-safe JSON array suitable for `QOBUZ_CREDENTIALS_JSON`.
   */
  exportForEnv() {
    return this.credentials.map((c) => this.#serializeForStorage(c));
  }

  #serializeForStorage(c) {
    const out = {
      id: c.id,
      region: c.region,
    };
    if (c.token) out.token = c.token;
    if (c.email) out.email = c.email;
    if (c.passwordMd5) out.passwordMd5 = c.passwordMd5;
    if (c.appId) out.appId = c.appId;
    if (c.appSecret) out.appSecret = c.appSecret;
    return out;
  }

  #generateId(region) {
    const prefix = region.toLowerCase();
    let n = 1;
    while (this.credentials.some((c) => c.id === `${prefix}-${n}`)) {
      n += 1;
    }
    return `${prefix}-${n}`;
  }

  async #readFromKv() {
    try {
      const res = await this.fetchImpl(`${this.kvUrl}/get/${encodeURIComponent(KV_KEY)}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.kvToken}`,
        },
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      if (!data || data.result === null || data.result === undefined) return null;
      return typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
    } catch {
      return null;
    }
  }

  async #writeToKv(payload) {
    const res = await this.fetchImpl(this.kvUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.kvToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(['SET', KV_KEY, JSON.stringify(payload)]),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Failed to persist credentials to KV (${res.status}): ${text}`);
    }
  }

  #readFromFile() {
    try {
      if (!fs.existsSync(this.filePath)) return null;
      const raw = fs.readFileSync(this.filePath, 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  #writeToFile(payload) {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.filePath, JSON.stringify(payload, null, 2), 'utf8');
  }
}
