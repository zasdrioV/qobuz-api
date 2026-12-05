# Standalone Qobuz API (Vercel-Deployable)

A zero-dependency, standalone Node.js REST API for Qobuz metadata, search, streaming, downloading, and share-URL resolution—built for **Vercel Serverless Functions** with **multi-region support**, **automatic per-region credential failover**, and a built-in **Owner Credential Manager (`/admin`)**.

---

## One-Click Deploy to Vercel

> Make sure this code is pushed to `https://github.com/zasdrioV/qobuz-api` first (public repo or accessible to your Vercel GitHub integration). If you name your repository something else, replace `qobuz-api` in the button link below.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FzasdrioV%2Fqobuz-api&project-name=qobuz-api&env=ADMIN_KEY,QOBUZ_DEFAULT_REGION,QOBUZ_CREDENTIALS_JSON&envDefaults=%7B%22QOBUZ_DEFAULT_REGION%22%3A%22US%22%2C%22QOBUZ_CREDENTIALS_JSON%22%3A%22%5B%5D%22%7D&envDescription=ADMIN_KEY%20unlocks%20the%20%2Fadmin%20owner%20dashboard.%20Leave%20QOBUZ_CREDENTIALS_JSON%20as%20%5B%5D%20to%20add%20credentials%20later%20in%20%2Fadmin.%20You%20can%20optionally%20add%20API_ACCESS_KEY%20in%20Vercel%20Settings.)

### Recommended for Persistent `/admin` Changes on Vercel
Vercel serverless containers are stateless by default. To make credentials you **add, edit, or remove** in `/admin` persist permanently across cold starts and all serverless instances without redeploying:
1. In your Vercel project dashboard, go to **Storage / Marketplace → Upstash Redis (or Vercel KV)** and connect a free database to your project.
2. Vercel automatically adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
3. Any changes made in `/admin` immediately sync across all serverless instances.

*(Without KV attached, changes still work in warm memory/tmp and you can use the **Import / Export JSON** button in `/admin` to copy your updated `QOBUZ_CREDENTIALS_JSON`.)*

---

## Features

- **Owner Credential Dashboard (`/admin`):** Check live credential status, test accounts against Qobuz, add new tokens/accounts, edit existing ones, reset cooldowns, remove blocked credentials, and import/export JSON directly from your deployed website.
- **Multi-Region Credentials:** Store credentials per region (`US`, `GB`, `FR`, `DE`, `JP`, etc.) and select region per request via `?region=US`.
- **Multi-Credential Failover (Same Region):** Add multiple tokens or accounts for the same region. If one credential returns `401` (invalid/expired), `403` (blocked/subscription inactive/sample-only), or `429` (rate-limited), it is placed on cooldown and the API automatically retries with the next credential in **that same region**.
- **Optional Cross-Region Fallback:** Keep region selection strict by default, or allow fallback across regions with `?region=auto` or `?fallback=true`.
- **Automatic App ID / Secret Extraction:** Extracts & caches `app_id` and `app_secret` from Qobuz's web player (`play.qobuz.com`), or uses your `QOBUZ_APP_ID` / `QOBUZ_APP_SECRET` overrides. Automatically rotates candidate secrets on `"Invalid Request Signature"`.
- **Bot & Downloader Friendly:**
  - Direct CDN URLs, `302` download redirects, and `proxy` file streaming
  - Batch album & playlist download URL resolution (`/api/album-download`, `/api/playlist-download`)
  - Universal Qobuz link resolver (`/api/resolve?url=https://open.qobuz.com/...`)
  - Optional `API_ACCESS_KEY` protection (`Authorization: Bearer <key>`, `x-api-key`, or `?apikey=`)
- **Zero External NPM Dependencies:** Uses Node 20+ built-in `fetch`, `crypto`, and Web Standard `Request`/`Response`.

---

## Configuration

Copy `.env.example` to `.env` for local testing, or configure Environment Variables in Vercel.

### Option A: `QOBUZ_CREDENTIALS_JSON` (Recommended)
```env
QOBUZ_CREDENTIALS_JSON=[{"id":"us-1","region":"US","token":"YOUR_US_TOKEN_1"},{"id":"us-2","region":"US","token":"YOUR_US_TOKEN_2"},{"id":"gb-1","region":"GB","token":"YOUR_GB_TOKEN_1"},{"id":"fr-1","region":"FR","email":"user@example.com","password":"YOUR_PASSWORD"}]
```
Each object supports:
- `region` (e.g. `"US"`, `"GB"`, `"FR"`, `"DE"`, `"JP"`)
- `token` (`user_auth_token`) **or** `email` + `password` (plaintext or 32-char MD5)
- Optional: `id`, `appId`, `appSecret`

### Option B: Per-Region Env Vars
```env
QOBUZ_TOKENS_US=token_us_1,token_us_2
QOBUZ_TOKENS_GB=token_gb_1
QOBUZ_ACCOUNTS_FR=user1@example.com:pass1,user2@example.com:pass2
```

### Environment Variables Reference
| Variable | Default | Description |
| --- | --- | --- |
| `ADMIN_KEY` | *(required for `/admin`)* | Owner secret key to unlock `/admin` and `/api/admin/*`. |
| `API_ACCESS_KEY` | *(empty)* | Protects `/api/*` bot/client endpoints when set. |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | *(optional)* | Upstash / Vercel KV REST credentials for persistent `/admin` updates on Vercel. |
| `QOBUZ_DEFAULT_REGION` | `US` | Default region when `?region=` is omitted. |
| `QOBUZ_ALLOW_REGION_FALLBACK` | `false` | If `true`, falls back to other regions if all credentials in the requested region fail. |
| `QOBUZ_CREDENTIAL_COOLDOWN_MS` | `300000` | Cooldown duration (ms) for failed credentials in warm containers. |
| `QOBUZ_APP_ID` / `QOBUZ_APP_SECRET` | *(auto)* | Optional static overrides (skips web-player scraping). |

---

## Owner Credential Management (`/admin` & `/api/admin/*`)

Open `https://your-app.vercel.app/admin` in your browser and unlock with your `ADMIN_KEY`.

Or manage credentials programmatically using `x-admin-key: <ADMIN_KEY>`:

| Method & Path | Description |
| --- | --- |
| `GET /api/admin/credentials` | List credentials, masked tokens, region counts, and health (`?reveal=true` includes raw values for editing). |
| `POST /api/admin/credentials` | Add a new credential (`{ region, id?, token?, email?, password?, appId?, appSecret? }`). |
| `PATCH /api/admin/credentials?id=<id>` | Update region, token, email/password, or app overrides for an existing credential. |
| `DELETE /api/admin/credentials?id=<id>` | Remove a credential by ID. |
| `POST /api/admin/credentials/test` | Live-test a saved credential (`{ id }`) or unsaved credential object against Qobuz. |
| `POST /api/admin/credentials/reset` | Clear cooldown/failure counters (`{ id }` or `{}` for all). |
| `POST /api/admin/credentials/import` | Import a JSON array (`{ credentials: [...], mode: "replace" \| "merge" }`). |

### Curl Examples for Owner Management
```bash
# Check all credentials & health
curl -H "x-admin-key: YOUR_ADMIN_KEY" \
  "https://your-app.vercel.app/api/admin/credentials"

# Add a new US credential
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" -H "Content-Type: application/json" \
  -d '{"id":"us-3","region":"US","token":"NEW_USER_AUTH_TOKEN"}' \
  "https://your-app.vercel.app/api/admin/credentials"

# Update an existing credential's token or region
curl -X PATCH -H "x-admin-key: YOUR_ADMIN_KEY" -H "Content-Type: application/json" \
  -d '{"token":"UPDATED_TOKEN"}' \
  "https://your-app.vercel.app/api/admin/credentials?id=us-3"

# Live-test a credential
curl -X POST -H "x-admin-key: YOUR_ADMIN_KEY" -H "Content-Type: application/json" \
  -d '{"id":"us-3"}' \
  "https://your-app.vercel.app/api/admin/credentials/test"

# Remove a credential
curl -X DELETE -H "x-admin-key: YOUR_ADMIN_KEY" \
  "https://your-app.vercel.app/api/admin/credentials?id=us-3"
```

---

## Local Development & Testing

```bash
# Run unit & integration tests
npm test

# Start local server (http://localhost:3000)
npm run dev
```

---

## Public / Bot API Reference

All endpoints accept `?region=<CODE>` (e.g. `US`, `GB`, `FR`, or `auto`) and `?fallback=true|false`.

| Endpoint | Description |
| --- | --- |
| `GET /` | API overview and configured regions |
| `GET /api/health` / `/api/regions` | Credential pool health per region (tokens never exposed) |
| `GET /api/search?q=<query>&type=all\|albums\|tracks\|artists\|playlists&limit=20&offset=0` | Search Qobuz catalog |
| `GET /api/track?id=<track_id>` | Track metadata |
| `GET /api/album?id=<album_id>&extra=albumsFromSameArtist` | Album metadata & tracklist |
| `GET /api/artist?id=<artist_id>` | Artist metadata, discography, playlists |
| `GET /api/playlist?id=<playlist_id>&limit=100` | Playlist metadata & tracks |
| `GET /api/label?id=<label_id>` | Label metadata |
| `GET /api/stream?id=<track_id>&quality=max` | Signed streaming URL + track metadata |
| `GET /api/download?id=<track_id>&quality=max&mode=url\|redirect\|proxy` | Download URL JSON, `302` redirect, or proxied file stream |
| `GET /api/album-download?id=<album_id>&quality=flac` | Batch resolve download URLs for every track in an album |
| `GET /api/playlist-download?id=<playlist_id>&quality=flac` | Batch resolve download URLs for playlist tracks |
| `GET /api/resolve?url=<qobuz_url>&quality=max&download=true` | Resolve any `open.qobuz.com` / `play.qobuz.com` link |

### Quality Values (`quality` or `format_id`)
- `5` / `mp3` / `320` — MP3 320 kbps
- `6` / `flac` / `cd` / `lossless` — FLAC 16-bit / 44.1 kHz
- `7` / `hires` / `24_96` — FLAC 24-bit / <= 96 kHz
- `27` / `max` / `24_192` — FLAC 24-bit / <= 192 kHz (default)

> **Vercel Payload Limit Note:** Vercel serverless responses are capped at 4.5 MB. For lossless FLAC downloads on Vercel, use `mode=url` (JSON) or `mode=redirect` (`302` to Qobuz CDN) so your bot or browser downloads directly from Qobuz CDN. Use `mode=proxy` for small files or self-hosted `node server.js`.
