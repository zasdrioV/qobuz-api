import { normalizeRegion } from './config.js';
import { QobuzApiError } from './qobuz-client.js';

const FAILOVER_KINDS = new Set(['auth', 'blocked', 'rate_limit', 'upstream']);

/**
 * Multi-region, multi-credential pool with automatic same-region failover
 * and optional cross-region fallback.
 */
export class CredentialPool {
  /**
   * @param {object} options
   * @param {import('./config.js').parseConfigFromEnv extends (...args: any) => infer R ? R : any} options.config
   * @param {import('./qobuz-client.js').QobuzClient} options.client
   * @param {import('./bundle.js').BundleCredentialProvider} options.bundleProvider
   * @param {() => number} [options.nowFn]
   */
  constructor({ config, client, bundleProvider, nowFn = () => Date.now() }) {
    this.config = config;
    this.client = client;
    this.bundleProvider = bundleProvider;
    this.nowFn = nowFn;

    /** @type {Map<string, any[]>} */
    this.regions = new Map();
    /** @type {Map<string, number>} */
    this.cursors = new Map();

    this.replaceCredentials(config.credentials || []);
  }

  /**
   * Hot-reload the credential pool from a normalized credential array.
   * Preserves health stats for unchanged slots and resets changed ones.
   * @param {any[]} credentials
   */
  replaceCredentials(credentials) {
    const previousById = new Map();
    for (const slots of this.regions.values()) {
      for (const slot of slots) {
        previousById.set(slot.id, slot);
      }
    }

    const nextRegions = new Map();
    const nextCursors = new Map();

    for (const cred of credentials || []) {
      const region = normalizeRegion(cred.region || this.config.defaultRegion || 'US');
      if (!nextRegions.has(region)) {
        nextRegions.set(region, []);
        nextCursors.set(region, this.cursors.get(region) || 0);
      }

      const prev = previousById.get(cred.id);
      const unchanged =
        prev &&
        prev.region === region &&
        prev.staticToken === (cred.token || null) &&
        prev.email === (cred.email || null) &&
        prev.passwordMd5 === (cred.passwordMd5 || null) &&
        prev.appId === (cred.appId || null) &&
        prev.appSecret === (cred.appSecret || null);

      if (unchanged) {
        nextRegions.get(region).push(prev);
      } else {
        nextRegions.get(region).push({
          id: cred.id,
          region,
          staticToken: cred.token || null,
          cachedToken: cred.token || null,
          email: cred.email || null,
          passwordMd5: cred.passwordMd5 || null,
          appId: cred.appId || null,
          appSecret: cred.appSecret || null,
          status: 'healthy',
          cooldownUntil: 0,
          lastFailureAt: 0,
          lastFailureKind: null,
          lastError: null,
          successCount: 0,
          failureCount: 0,
        });
      }
    }

    this.regions = nextRegions;
    this.cursors = nextCursors;
  }

  /**
   * Reset health / cooldown counters for a specific credential ID or all credentials.
   * @param {string | null} [id]
   */
  resetHealth(id = null) {
    let resetCount = 0;
    for (const slots of this.regions.values()) {
      for (const slot of slots) {
        if (id && slot.id !== id) continue;
        slot.status = 'healthy';
        slot.cooldownUntil = 0;
        slot.lastFailureAt = 0;
        slot.lastFailureKind = null;
        slot.lastError = null;
        if (!slot.staticToken) {
          slot.cachedToken = null;
        }
        resetCount += 1;
      }
    }
    return resetCount;
  }

  /**
   * Live-check a credential by ID or raw credential object against Qobuz API.
   * @param {string | Record<string, any>} idOrCred
   */
  async testCredential(idOrCred) {
    let slot = null;
    if (typeof idOrCred === 'string') {
      for (const slots of this.regions.values()) {
        const found = slots.find((s) => s.id === idOrCred);
        if (found) {
          slot = found;
          break;
        }
      }
      if (!slot) {
        throw new QobuzApiError(`Credential "${idOrCred}" not found.`, {
          status: 404,
          kind: 'not_found',
        });
      }
    } else {
      slot = {
        id: idOrCred.id || 'preview',
        region: normalizeRegion(idOrCred.region || this.config.defaultRegion || 'US'),
        staticToken: idOrCred.token || null,
        cachedToken: idOrCred.token || null,
        email: idOrCred.email || null,
        passwordMd5: idOrCred.passwordMd5 || null,
        appId: idOrCred.appId || null,
        appSecret: idOrCred.appSecret || null,
      };
    }

    const appCtx = await this.#resolveAppContext(slot, false);
    let userInfo = null;
    let token = slot.cachedToken;

    if (!token && slot.email && slot.passwordMd5) {
      const loginData = await this.client.login({
        email: slot.email,
        passwordMd5: slot.passwordMd5,
        appId: appCtx.appId,
      });
      token = loginData.user_auth_token;
      if (typeof idOrCred === 'string') {
        slot.cachedToken = token;
      }
      userInfo = loginData.user || null;
    }

    // Verify token works with a lightweight metadata query
    const checkData = await this.client.search(
      { query: 'Miles Davis', type: 'tracks', limit: 1 },
      { appId: appCtx.appId, userAuthToken: token },
    );

    if (typeof idOrCred === 'string') {
      slot.status = 'healthy';
      slot.cooldownUntil = 0;
      slot.lastFailureKind = null;
      slot.lastError = null;
      slot.successCount += 1;
    }

    return {
      ok: true,
      id: slot.id,
      region: slot.region,
      appId: appCtx.appId,
      tracksReturned: checkData?.tracks?.items?.length ?? 0,
      user: userInfo
        ? {
            id: userInfo.id,
            country: userInfo.country_code || userInfo.country || null,
            subscription: userInfo.credential?.label || userInfo.subscription?.offer || null,
          }
        : null,
    };
  }

  /**
   * List configured region codes.
   * @returns {string[]}
   */
  listRegions() {
    return Array.from(this.regions.keys());
  }

  /**
   * Execute an operation with multi-credential & multi-region failover.
   *
   * `operation` receives `({ auth, appSecret, credential, region })` where:
   * - `auth` = `{ appId, userAuthToken }`
   * - `appSecret` = active app secret (when `needsSecret` is true)
   *
   * @template T
   * @param {(ctx: { auth: { appId: string, userAuthToken: string }, appSecret: string | null, credential: { id: string, region: string }, region: string }) => Promise<T>} operation
   * @param {object} [options]
   * @param {string | null} [options.region] - Specific region code or 'AUTO'
   * @param {boolean} [options.fallback] - Allow falling back to other regions after exhausting target region
   * @param {boolean} [options.needsSecret] - Whether operation requires an app_secret (e.g., track/getFileUrl)
   * @returns {Promise<{ result: T, meta: { region: string, credentialId: string, attempts: any[] } }>}
   */
  async execute(operation, options = {}) {
    if (this.regions.size === 0) {
      throw new QobuzApiError(
        'No Qobuz credentials configured. Set QOBUZ_CREDENTIALS_JSON, QOBUZ_TOKENS_<REGION>, or QOBUZ_USER_AUTH_TOKEN.',
        { status: 503, kind: 'auth' },
      );
    }

    const rawRegion = options.region ? String(options.region).trim().toUpperCase() : '';
    const isAuto = rawRegion === 'AUTO';
    const targetRegion =
      !rawRegion || isAuto
        ? this.regions.has(this.config.defaultRegion)
          ? this.config.defaultRegion
          : this.listRegions()[0]
        : normalizeRegion(rawRegion);

    if (!this.regions.has(targetRegion)) {
      throw new QobuzApiError(
        `No credentials configured for region "${targetRegion}". Available regions: ${this.listRegions().join(', ')}.`,
        { status: 400, kind: 'validation' },
      );
    }

    const allowFallback =
      options.fallback !== undefined
        ? Boolean(options.fallback)
        : isAuto || this.config.allowRegionFallback;

    const regionOrder = [targetRegion];
    if (allowFallback) {
      for (const r of this.listRegions()) {
        if (r !== targetRegion) regionOrder.push(r);
      }
    }

    const attempts = [];
    let lastError = null;

    for (const region of regionOrder) {
      const slots = this.#orderedSlotsForRegion(region);

      for (const slot of slots) {
        try {
          const result = await this.#runWithSlot(slot, operation, Boolean(options.needsSecret));
          slot.status = 'healthy';
          slot.cooldownUntil = 0;
          slot.lastFailureKind = null;
          slot.lastError = null;
          slot.successCount += 1;
          this.#advanceCursor(region, slot.id);

          attempts.push({
            region,
            credentialId: slot.id,
            ok: true,
          });

          return {
            result,
            meta: {
              region,
              credentialId: slot.id,
              attempts,
            },
          };
        } catch (err) {
          const apiErr =
            err instanceof QobuzApiError
              ? err
              : new QobuzApiError(err?.message || 'Unknown error', {
                  status: 502,
                  kind: 'upstream',
                });

          lastError = apiErr;
          attempts.push({
            region,
            credentialId: slot.id,
            ok: false,
            kind: apiErr.kind,
            status: apiErr.status,
            error: apiErr.message,
          });

          // Validation / not_found errors belong to the request item, not the credential.
          if (!FAILOVER_KINDS.has(apiErr.kind) && apiErr.kind !== 'signature') {
            throw apiErr;
          }

          this.#markSlotFailure(slot, apiErr);
          this.#advanceCursor(region, slot.id);
        }
      }
    }

    throw new QobuzApiError(
      `All Qobuz credentials failed across region(s) [${regionOrder.join(', ')}]: ${lastError?.message || 'No working credentials'}`,
      {
        status: lastError?.status || 503,
        kind: lastError?.kind || 'auth',
        payload: { attempts },
      },
    );
  }

  /**
   * Return sanitized pool health per region (no tokens/passwords/secrets exposed).
   */
  getStatus() {
    const now = this.nowFn();
    const regions = {};

    for (const [region, slots] of this.regions.entries()) {
      let healthy = 0;
      let cooldown = 0;

      const items = slots.map((slot) => {
        const inCooldown = slot.status === 'cooldown' && slot.cooldownUntil > now;
        if (inCooldown) cooldown += 1;
        else healthy += 1;

        return {
          id: slot.id,
          region: slot.region,
          authType: slot.staticToken ? 'token' : 'email_password',
          status: inCooldown ? 'cooldown' : 'healthy',
          cooldownRemainingMs: inCooldown ? slot.cooldownUntil - now : 0,
          successCount: slot.successCount,
          failureCount: slot.failureCount,
          lastFailureKind: slot.lastFailureKind,
          lastError: slot.lastError,
        };
      });

      regions[region] = {
        total: slots.length,
        healthy,
        cooldown,
        credentials: items,
      };
    }

    return {
      defaultRegion: this.config.defaultRegion,
      allowRegionFallback: this.config.allowRegionFallback,
      cooldownMs: this.config.cooldownMs,
      regions,
    };
  }

  /**
   * Order slots in a region:
   * 1. Healthy (or expired cooldown) slots starting from the round-robin cursor
   * 2. Active cooldown slots ordered oldest-failure-first (so exhausted regions can still recover if needed)
   */
  #orderedSlotsForRegion(region) {
    const now = this.nowFn();
    const slots = this.regions.get(region) || [];
    if (slots.length <= 1) return [...slots];

    const cursor = (this.cursors.get(region) || 0) % slots.length;
    const rotated = [...slots.slice(cursor), ...slots.slice(0, cursor)];

    const healthy = [];
    const cooling = [];
    for (const slot of rotated) {
      if (slot.status === 'cooldown' && slot.cooldownUntil > now) {
        cooling.push(slot);
      } else {
        if (slot.status === 'cooldown' && slot.cooldownUntil <= now) {
          slot.status = 'healthy';
        }
        healthy.push(slot);
      }
    }

    cooling.sort((a, b) => a.lastFailureAt - b.lastFailureAt);
    return [...healthy, ...cooling];
  }

  #advanceCursor(region, usedSlotId) {
    const slots = this.regions.get(region) || [];
    if (slots.length <= 1) return;
    const idx = slots.findIndex((s) => s.id === usedSlotId);
    if (idx >= 0) {
      this.cursors.set(region, (idx + 1) % slots.length);
    }
  }

  #markSlotFailure(slot, err) {
    const now = this.nowFn();
    slot.failureCount += 1;
    slot.lastFailureAt = now;
    slot.lastFailureKind = err.kind;
    slot.lastError = err.message;
    slot.status = 'cooldown';
    slot.cooldownUntil = now + this.config.cooldownMs;

    // Clear cached dynamic login token on auth failure so next attempt re-authenticates
    if (!slot.staticToken && err.kind === 'auth') {
      slot.cachedToken = null;
    }
  }

  async #resolveAppContext(slot, forceRefresh = false) {
    if (slot.appId && slot.appSecret) {
      return { appId: slot.appId, secrets: [slot.appSecret] };
    }
    const bundle = await this.bundleProvider.getCredentials(forceRefresh);
    return {
      appId: slot.appId || bundle.appId,
      secrets: slot.appSecret ? [slot.appSecret] : bundle.secrets,
    };
  }

  async #ensureSlotToken(slot, appId, forceRelogin = false) {
    if (slot.cachedToken && !forceRelogin) {
      return slot.cachedToken;
    }
    if (!slot.email || !slot.passwordMd5) {
      if (slot.staticToken) return slot.staticToken;
      throw new QobuzApiError(`Credential "${slot.id}" has neither token nor email/password`, {
        status: 401,
        kind: 'auth',
      });
    }

    const loginData = await this.client.login({
      email: slot.email,
      passwordMd5: slot.passwordMd5,
      appId,
    });
    slot.cachedToken = loginData.user_auth_token;
    return slot.cachedToken;
  }

  async #runWithSlot(slot, operation, needsSecret) {
    let appCtx = await this.#resolveAppContext(slot, false);
    let token = await this.#ensureSlotToken(slot, appCtx.appId, false);

    const runWithSecretList = async (secrets, authToken, appId) => {
      if (!needsSecret) {
        return operation({
          auth: { appId, userAuthToken: authToken },
          appSecret: secrets[0] || null,
          credential: { id: slot.id, region: slot.region },
          region: slot.region,
        });
      }

      let lastSigErr = null;
      for (const secret of secrets) {
        try {
          return await operation({
            auth: { appId, userAuthToken: authToken },
            appSecret: secret,
            credential: { id: slot.id, region: slot.region },
            region: slot.region,
          });
        } catch (err) {
          if (err instanceof QobuzApiError && err.kind === 'signature') {
            lastSigErr = err;
            continue;
          }
          throw err;
        }
      }
      throw lastSigErr || new QobuzApiError('No valid Qobuz app secret available', {
        status: 400,
        kind: 'signature',
      });
    };

    try {
      return await runWithSecretList(appCtx.secrets, token, appCtx.appId);
    } catch (err) {
      // If email/password cached token expired, try re-logging in once before failing over
      if (
        err instanceof QobuzApiError &&
        err.kind === 'auth' &&
        !slot.staticToken &&
        slot.email &&
        slot.passwordMd5
      ) {
        token = await this.#ensureSlotToken(slot, appCtx.appId, true);
        return runWithSecretList(appCtx.secrets, token, appCtx.appId);
      }

      // If all cached app secrets failed signature check, refresh bundle once
      if (
        err instanceof QobuzApiError &&
        err.kind === 'signature' &&
        !slot.appSecret
      ) {
        appCtx = await this.#resolveAppContext(slot, true);
        return runWithSecretList(appCtx.secrets, token, appCtx.appId);
      }

      throw err;
    }
  }
}
