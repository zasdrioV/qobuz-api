/**
 * Render the self-contained Owner Credential Manager web UI (/admin).
 * Never embeds secrets; authenticates browser requests via `x-admin-key`.
 * @returns {string}
 */
export function renderAdminDashboardHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Qobuz API — Owner Credential Manager</title>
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
      --accent-hover: #2563eb;
      --ok: #22c55e;
      --warn: #f59e0b;
      --err: #ef4444;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 24px 16px 64px; }
    header {
      display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between;
      margin-bottom: 20px;
    }
    h1 { margin: 0; font-size: 1.4rem; }
    .sub { color: var(--muted); font-size: 0.9rem; margin-top: 2px; }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 16px;
      margin-bottom: 16px;
    }
    .grid { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); }
    .stat {
      background: var(--panel-2); border: 1px solid var(--border); border-radius: 8px; padding: 12px;
    }
    .stat-title { font-size: 0.8rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .stat-val { font-size: 1.35rem; font-weight: 700; margin-top: 4px; }
    .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    input, select, textarea {
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 7px; padding: 8px 10px; font-size: 0.92rem; width: 100%;
    }
    input:focus, select:focus, textarea:focus { outline: 1px solid var(--accent); border-color: var(--accent); }
    label { display: block; font-size: 0.82rem; color: var(--muted); margin-bottom: 4px; }
    .field { flex: 1 1 180px; min-width: 160px; }
    button {
      background: var(--accent); color: #fff; border: 0; border-radius: 7px;
      padding: 8px 14px; font-size: 0.88rem; font-weight: 600; cursor: pointer;
    }
    button:hover { background: var(--accent-hover); }
    button.sec { background: var(--panel-2); border: 1px solid var(--border); color: var(--text); }
    button.sec:hover { border-color: var(--accent); }
    button.danger { background: rgba(239, 68, 68, 0.16); border: 1px solid rgba(239, 68, 68, 0.4); color: #fca5a5; }
    button.danger:hover { background: rgba(239, 68, 68, 0.28); }
    button.sm { padding: 5px 9px; font-size: 0.8rem; }
    .badge {
      display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 0.76rem; font-weight: 600;
    }
    .b-ok { background: rgba(34,197,94,0.16); color: #86efac; }
    .b-warn { background: rgba(245,158,11,0.18); color: #fcd34d; }
    .b-err { background: rgba(239,68,68,0.18); color: #fca5a5; }
    .b-reg { background: rgba(59,130,246,0.18); color: #93c5fd; }
    table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
    th, td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { color: var(--muted); font-weight: 600; font-size: 0.78rem; text-transform: uppercase; }
    .table-wrap { overflow-x: auto; }
    .banner {
      padding: 10px 12px; border-radius: 8px; font-size: 0.88rem; margin-bottom: 16px;
      border: 1px solid var(--border); background: var(--panel-2);
    }
    .banner.warn { border-color: rgba(245,158,11,0.45); background: rgba(245,158,11,0.1); color: #fde68a; }
    .banner.ok { border-color: rgba(34,197,94,0.4); background: rgba(34,197,94,0.08); color: #bbf7d0; }
    .banner.err { border-color: rgba(239,68,68,0.45); background: rgba(239,68,68,0.12); color: #fecaca; }
    .hidden { display: none !important; }
    code { background: var(--bg); padding: 1px 5px; border-radius: 4px; font-size: 0.84em; }
    .muted { color: var(--muted); font-size: 0.82rem; }
  </style>
</head>
<body>
  <div class="wrap">
    <header>
      <div>
        <h1>Qobuz API — Owner Credential Manager</h1>
        <div class="sub">Check, add, edit, test, and remove multi-region Qobuz credentials</div>
      </div>
      <div class="row">
        <a href="/" style="color: var(--muted); text-decoration: none; font-size: 0.88rem;">API Directory</a>
        <button id="logoutBtn" class="sec sm hidden">Lock / Sign Out</button>
      </div>
    </header>

    <div id="toast" class="banner hidden"></div>

    <!-- Login Gate -->
    <section id="authCard" class="card" style="max-width: 460px; margin: 48px auto;">
      <h2 style="margin-top: 0; font-size: 1.1rem;">Owner Authentication</h2>
      <p class="muted">Enter your <code>ADMIN_KEY</code> environment variable to manage Qobuz credentials.</p>
      <form id="authForm">
        <div class="field" style="margin-bottom: 12px;">
          <label for="adminKeyInput">Admin Key</label>
          <input id="adminKeyInput" type="password" placeholder="Enter ADMIN_KEY" required />
        </div>
        <button type="submit" style="width: 100%;">Unlock Dashboard</button>
      </form>
    </section>

    <!-- Main Dashboard -->
    <main id="dashboard" class="hidden">
      <div id="persistenceBanner" class="banner"></div>

      <div id="regionStats" class="grid" style="margin-bottom: 16px;"></div>

      <!-- Add / Edit Form -->
      <section class="card">
        <div class="row" style="justify-content: space-between; margin-bottom: 10px;">
          <h2 id="formTitle" style="margin: 0; font-size: 1.05rem;">Add Qobuz Credential</h2>
          <button id="cancelEditBtn" class="sec sm hidden" type="button">Cancel Edit</button>
        </div>
        <form id="credForm">
          <input type="hidden" id="editingId" />
          <div class="row" style="margin-bottom: 10px;">
            <div class="field" style="max-width: 130px;">
              <label for="credRegion">Region *</label>
              <input id="credRegion" placeholder="US, GB, FR, DE..." required />
            </div>
            <div class="field" style="max-width: 180px;">
              <label for="credId">ID / Label (optional)</label>
              <input id="credId" placeholder="e.g. us-1" />
            </div>
            <div class="field">
              <label for="credToken">User Auth Token (<code>X-User-Auth-Token</code>)</label>
              <input id="credToken" placeholder="Leave blank if using email + password" />
            </div>
          </div>
          <div class="row" style="margin-bottom: 10px;">
            <div class="field">
              <label for="credEmail">Or Qobuz Email</label>
              <input id="credEmail" type="email" placeholder="user@example.com" />
            </div>
            <div class="field">
              <label for="credPassword">Password (plaintext or 32-char MD5)</label>
              <input id="credPassword" type="password" placeholder="Leave blank to keep unchanged on edit" />
            </div>
            <div class="field" style="max-width: 160px;">
              <label for="credAppId">App ID (optional)</label>
              <input id="credAppId" placeholder="Auto-detected" />
            </div>
            <div class="field" style="max-width: 190px;">
              <label for="credAppSecret">App Secret (optional)</label>
              <input id="credAppSecret" placeholder="Auto-detected" />
            </div>
          </div>
          <div class="row">
            <button type="submit" id="saveBtn">Add Credential</button>
            <button type="button" id="testInputBtn" class="sec">Test Before Saving</button>
          </div>
        </form>
      </section>

      <!-- Credentials Table -->
      <section class="card">
        <div class="row" style="justify-content: space-between; margin-bottom: 10px;">
          <h2 style="margin: 0; font-size: 1.05rem;">Configured Credentials</h2>
          <div class="row">
            <button id="refreshBtn" class="sec sm" type="button">Refresh</button>
            <button id="resetAllBtn" class="sec sm" type="button">Reset All Health</button>
            <button id="exportBtn" class="sec sm" type="button">Import / Export JSON</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>ID</th>
                <th>Region</th>
                <th>Auth</th>
                <th>Credential</th>
                <th>Status</th>
                <th>Stats</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody id="credRows"></tbody>
          </table>
        </div>
      </section>

      <!-- Import / Export Drawer -->
      <section id="jsonPanel" class="card hidden">
        <div class="row" style="justify-content: space-between; margin-bottom: 8px;">
          <h2 style="margin: 0; font-size: 1.05rem;">Import / Export <code>QOBUZ_CREDENTIALS_JSON</code></h2>
          <button id="closeJsonBtn" class="sec sm" type="button">Close</button>
        </div>
        <p class="muted">Copy the one-line JSON below into Vercel's <code>QOBUZ_CREDENTIALS_JSON</code> env var, or paste a JSON array to import.</p>
        <textarea id="jsonBox" rows="6" style="font-family: ui-monospace, monospace; font-size: 0.82rem;"></textarea>
        <div class="row" style="margin-top: 10px;">
          <button id="copyJsonBtn" class="sec sm" type="button">Copy One-Line Env Value</button>
          <button id="importReplaceBtn" class="sm" type="button">Import (Replace All)</button>
          <button id="importMergeBtn" class="sec sm" type="button">Import (Merge by ID)</button>
        </div>
      </section>
    </main>
  </div>

  <script>
    const STORAGE_KEY = 'qobuz_admin_key';
    const $ = (id) => document.getElementById(id);

    let adminKey = sessionStorage.getItem(STORAGE_KEY) || '';
    let latestExportJson = [];

    function showToast(msg, type = 'ok') {
      const el = $('toast');
      el.textContent = msg;
      el.className = 'banner ' + type;
      el.classList.remove('hidden');
      clearTimeout(showToast._t);
      showToast._t = setTimeout(() => el.classList.add('hidden'), 6000);
    }

    async function apiFetch(path, opts = {}) {
      const headers = Object.assign({ 'x-admin-key': adminKey }, opts.headers || {});
      if (opts.body && typeof opts.body !== 'string') {
        headers['Content-Type'] = 'application/json';
        opts.body = JSON.stringify(opts.body);
      }
      const res = await fetch(path, { ...opts, headers });
      const data = await res.json().catch(() => ({ ok: false, error: 'Invalid response' }));
      if (!res.ok) {
        const err = new Error(data.error || ('HTTP ' + res.status));
        err.status = res.status;
        throw err;
      }
      return data;
    }

    function setUnlocked(unlocked) {
      $('authCard').classList.toggle('hidden', unlocked);
      $('dashboard').classList.toggle('hidden', !unlocked);
      $('logoutBtn').classList.toggle('hidden', !unlocked);
    }

    async function loadCredentials() {
      const data = await apiFetch('/api/admin/credentials');
      latestExportJson = data.exportJson || [];

      const p = data.persistence || {};
      const banner = $('persistenceBanner');
      if (p.mode === 'kv') {
        banner.className = 'banner ok';
        banner.innerHTML = '<strong>Persistent Storage Active (KV / Upstash Redis):</strong> Changes here apply immediately and persist across all Vercel serverless instances.';
      } else if (p.mode === 'file') {
        banner.className = 'banner ok';
        banner.innerHTML = '<strong>Local File Storage Active:</strong> Changes persist to <code>' + escapeHtml(p.filePath || '.qobuz-credentials.json') + '</code>.';
      } else {
        banner.className = 'banner warn';
        banner.innerHTML = '<strong>Ephemeral Vercel Mode:</strong> Changes work immediately on this warm instance, but will reset on cold starts unless you connect <code>KV_REST_API_URL</code> + <code>KV_REST_API_TOKEN</code> (Upstash/Vercel KV) or copy the exported JSON into <code>QOBUZ_CREDENTIALS_JSON</code>.';
      }

      const statsEl = $('regionStats');
      const regionEntries = Object.entries(data.regions || {});
      statsEl.innerHTML = regionEntries.length
        ? regionEntries.map(([reg, info]) =>
            '<div class="stat">' +
              '<div class="stat-title">Region ' + escapeHtml(reg) + '</div>' +
              '<div class="stat-val">' + info.healthy + ' / ' + info.total + ' <span class="muted">healthy</span></div>' +
            '</div>'
          ).join('')
        : '<div class="stat"><div class="stat-title">Regions</div><div class="stat-val">0 configured</div></div>';

      const tbody = $('credRows');
      if (!data.credentials || data.credentials.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="muted">No credentials configured yet. Add one above.</td></tr>';
        return;
      }

      tbody.innerHTML = data.credentials.map((c) => {
        const statusBadge = c.status === 'healthy'
          ? '<span class="badge b-ok">healthy</span>'
          : '<span class="badge b-warn">cooldown (' + Math.ceil((c.cooldownRemainingMs || 0) / 1000) + 's)</span>';

        const credPreview = c.maskedToken
          ? '<code>' + escapeHtml(c.maskedToken) + '</code>'
          : '<code>' + escapeHtml(c.maskedEmail || 'email') + '</code>';

        const lastErr = c.lastError ? '<div class="muted" style="color:#fca5a5;">' + escapeHtml(c.lastError) + '</div>' : '';

        return '<tr>' +
          '<td><strong>' + escapeHtml(c.id) + '</strong></td>' +
          '<td><span class="badge b-reg">' + escapeHtml(c.region) + '</span></td>' +
          '<td>' + escapeHtml(c.authType) + '</td>' +
          '<td>' + credPreview + lastErr + '</td>' +
          '<td>' + statusBadge + '</td>' +
          '<td>' + (c.successCount || 0) + ' ok / ' + (c.failureCount || 0) + ' fail</td>' +
          '<td><div class="row">' +
            '<button class="sec sm" data-act="test" data-id="' + escapeAttr(c.id) + '">Test</button>' +
            '<button class="sec sm" data-act="edit" data-id="' + escapeAttr(c.id) + '">Edit</button>' +
            '<button class="sec sm" data-act="reset" data-id="' + escapeAttr(c.id) + '">Reset</button>' +
            '<button class="danger sm" data-act="delete" data-id="' + escapeAttr(c.id) + '">Remove</button>' +
          '</div></td>' +
        '</tr>';
      }).join('');
    }

    function escapeHtml(s) {
      return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
    }
    function escapeAttr(s) { return escapeHtml(s); }

    function clearForm() {
      $('editingId').value = '';
      $('credRegion').value = '';
      $('credId').value = '';
      $('credId').disabled = false;
      $('credToken').value = '';
      $('credEmail').value = '';
      $('credPassword').value = '';
      $('credAppId').value = '';
      $('credAppSecret').value = '';
      $('formTitle').textContent = 'Add Qobuz Credential';
      $('saveBtn').textContent = 'Add Credential';
      $('cancelEditBtn').classList.add('hidden');
    }

    $('authForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      adminKey = $('adminKeyInput').value.trim();
      try {
        await loadCredentials();
        sessionStorage.setItem(STORAGE_KEY, adminKey);
        setUnlocked(true);
        showToast('Unlocked owner dashboard.');
      } catch (err) {
        sessionStorage.removeItem(STORAGE_KEY);
        showToast(err.message, 'err');
      }
    });

    $('logoutBtn').addEventListener('click', () => {
      adminKey = '';
      sessionStorage.removeItem(STORAGE_KEY);
      setUnlocked(false);
    });

    $('cancelEditBtn').addEventListener('click', clearForm);

    $('credForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const editingId = $('editingId').value;
      const payload = {
        region: $('credRegion').value.trim(),
        id: $('credId').value.trim() || undefined,
        token: $('credToken').value.trim() || undefined,
        email: $('credEmail').value.trim() || undefined,
        password: $('credPassword').value.trim() || undefined,
        appId: $('credAppId').value.trim() || undefined,
        appSecret: $('credAppSecret').value.trim() || undefined,
      };
      try {
        if (editingId) {
          await apiFetch('/api/admin/credentials?id=' + encodeURIComponent(editingId), {
            method: 'PATCH',
            body: {
              region: payload.region,
              token: $('credToken').value.trim(),
              email: $('credEmail').value.trim(),
              password: $('credPassword').value.trim() || undefined,
              appId: $('credAppId').value.trim(),
              appSecret: $('credAppSecret').value.trim(),
            },
          });
          showToast('Updated credential "' + editingId + '".');
        } else {
          const res = await apiFetch('/api/admin/credentials', {
            method: 'POST',
            body: payload,
          });
          showToast('Added credential "' + res.credential.id + '" (' + res.credential.region + ').');
        }
        clearForm();
        await loadCredentials();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('testInputBtn').addEventListener('click', async () => {
      try {
        showToast('Testing credential against Qobuz...', 'ok');
        const res = await apiFetch('/api/admin/credentials/test', {
          method: 'POST',
          body: {
            region: $('credRegion').value.trim() || 'US',
            token: $('credToken').value.trim() || undefined,
            email: $('credEmail').value.trim() || undefined,
            password: $('credPassword').value.trim() || undefined,
            appId: $('credAppId').value.trim() || undefined,
            appSecret: $('credAppSecret').value.trim() || undefined,
          },
        });
        showToast('Valid! Region: ' + res.result.region + (res.result.user?.subscription ? ' • Plan: ' + res.result.user.subscription : ''));
      } catch (err) {
        showToast('Test failed: ' + err.message, 'err');
      }
    });

    $('credRows').addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      const id = btn.dataset.id;

      try {
        if (act === 'test') {
          showToast('Testing "' + id + '" against Qobuz...');
          const res = await apiFetch('/api/admin/credentials/test', { method: 'POST', body: { id } });
          showToast('Credential "' + id + '" is valid! (tracks returned: ' + res.result.tracksReturned + ')');
          await loadCredentials();
        } else if (act === 'reset') {
          await apiFetch('/api/admin/credentials/reset', { method: 'POST', body: { id } });
          showToast('Reset health for "' + id + '".');
          await loadCredentials();
        } else if (act === 'delete') {
          if (!confirm('Remove credential "' + id + '"?')) return;
          await apiFetch('/api/admin/credentials?id=' + encodeURIComponent(id), { method: 'DELETE' });
          showToast('Removed credential "' + id + '".');
          await loadCredentials();
        } else if (act === 'edit') {
          const revealed = await apiFetch('/api/admin/credentials?reveal=true');
          const found = (revealed.credentials || []).find((c) => c.id === id);
          if (!found) return;
          $('editingId').value = found.id;
          $('credRegion').value = found.region;
          $('credId').value = found.id;
          $('credId').disabled = true;
          $('credToken').value = found.token || '';
          $('credEmail').value = found.email || '';
          $('credPassword').value = '';
          $('credAppId').value = found.appId || '';
          $('credAppSecret').value = found.appSecret || '';
          $('formTitle').textContent = 'Edit Credential: ' + found.id;
          $('saveBtn').textContent = 'Save Changes';
          $('cancelEditBtn').classList.remove('hidden');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('refreshBtn').addEventListener('click', () => loadCredentials().catch((e) => showToast(e.message, 'err')));
    $('resetAllBtn').addEventListener('click', async () => {
      try {
        await apiFetch('/api/admin/credentials/reset', { method: 'POST', body: {} });
        showToast('Reset health for all credentials.');
        await loadCredentials();
      } catch (err) {
        showToast(err.message, 'err');
      }
    });

    $('exportBtn').addEventListener('click', async () => {
      const data = await apiFetch('/api/admin/credentials?reveal=true');
      latestExportJson = data.exportJson || [];
      $('jsonBox').value = JSON.stringify(latestExportJson, null, 2);
      $('jsonPanel').classList.remove('hidden');
    });
    $('closeJsonBtn').addEventListener('click', () => $('jsonPanel').classList.add('hidden'));
    $('copyJsonBtn').addEventListener('click', async () => {
      const parsed = JSON.parse($('jsonBox').value || '[]');
      await navigator.clipboard.writeText(JSON.stringify(parsed));
      showToast('Copied one-line QOBUZ_CREDENTIALS_JSON to clipboard.');
    });
    async function runImport(mode) {
      try {
        const items = JSON.parse($('jsonBox').value || '[]');
        await apiFetch('/api/admin/credentials/import', {
          method: 'POST',
          body: { credentials: items, mode },
        });
        showToast('Imported ' + items.length + ' credential(s) (' + mode + ').');
        await loadCredentials();
      } catch (err) {
        showToast('Import failed: ' + err.message, 'err');
      }
    }
    $('importReplaceBtn').addEventListener('click', () => runImport('replace'));
    $('importMergeBtn').addEventListener('click', () => runImport('merge'));

    if (adminKey) {
      loadCredentials()
        .then(() => setUnlocked(true))
        .catch(() => {
          sessionStorage.removeItem(STORAGE_KEY);
          setUnlocked(false);
        });
    }
  </script>
</body>
</html>`;
}
