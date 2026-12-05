import http from 'node:http';
import { Readable } from 'node:stream';
import { loadLocalEnvFile } from './src/config.js';
import { createApp } from './src/router.js';

loadLocalEnvFile();

const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const host = process.env.HOST || '0.0.0.0';
const app = createApp();

const server = http.createServer(async (req, res) => {
  try {
    const protocol = req.headers['x-forwarded-proto'] || 'http';
    const hostHeader = req.headers.host || `localhost:${port}`;
    const requestUrl = `${protocol}://${hostHeader}${req.url || '/'}`;

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        for (const v of value) headers.append(key, v);
      } else if (value !== undefined) {
        headers.set(key, value);
      }
    }

    const method = req.method || 'GET';
    const hasBody = method !== 'GET' && method !== 'HEAD';
    let body = undefined;
    if (hasBody) {
      const chunks = [];
      for await (const chunk of req) {
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }

    const webRequest = new Request(requestUrl, {
      method,
      headers,
      body,
    });

    const webResponse = await app.handleRequest(webRequest);

    res.statusCode = webResponse.status;
    webResponse.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    if (req.method === 'HEAD' || !webResponse.body) {
      res.end();
      return;
    }

    Readable.fromWeb(webResponse.body).pipe(res);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ ok: false, error: err?.message || 'Internal Server Error' }));
  }
});

server.listen(port, host, () => {
  console.log(`Qobuz API listening on http://${host}:${port}`);
  console.log(`Configured regions: ${app.pool.listRegions().join(', ') || '(none)'}`);
});
