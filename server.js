const http = require('http');
const { NanoDB } = require('./engine');

const PORT = 5050;
const HOST = '127.0.0.1';
const db = new NanoDB('nano-server.wal.jsonl');
db.createIndex('role');
db.createIndex('type');

const sweeper = setInterval(() => db.sweepExpired(), 5000);

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1024 * 1024) reject(new Error('Payload exceeds 1MB limit'));
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);

  try {
    // GET /stats
    if (req.method === 'GET' && url.pathname === '/stats') {
      return sendJson(res, 200, { ok: true, stats: db.stats() });
    }

    // POST /compact
    if (req.method === 'POST' && url.pathname === '/compact') {
      db.compact();
      return sendJson(res, 200, { ok: true, message: 'WAL compacted', stats: db.stats() });
    }

    // GET /query?field=role&value=admin  OR  /query?prefix=user:
    if (req.method === 'GET' && url.pathname === '/query') {
      const prefix = url.searchParams.get('prefix');
      if (prefix !== null) {
        return sendJson(res, 200, { ok: true, results: db.scanPrefix(prefix) });
      }
      const field = url.searchParams.get('field');
      const value = url.searchParams.get('value');
      if (!field || value === null) {
        return sendJson(res, 400, { ok: false, error: 'Provide ?prefix= or ?field=&value=' });
      }
      return sendJson(res, 200, { ok: true, results: db.find(field, value) });
    }

    // /kv/:key routes
    if (url.pathname.startsWith('/kv/')) {
      const key = decodeURIComponent(url.pathname.slice(4));
      if (!key) return sendJson(res, 400, { ok: false, error: 'Key required' });

      if (req.method === 'GET') {
        const val = db.get(key);
        if (val === null) return sendJson(res, 404, { ok: false, error: 'Key not found or expired' });
        return sendJson(res, 200, { ok: true, key, value: val });
      }

      if (req.method === 'PUT' || req.method === 'POST') {
        const body = await readJsonBody(req);
        if (body.value === undefined) return sendJson(res, 400, { ok: false, error: 'Missing "value" in JSON body' });
        db.set(key, body.value, { ttlMs: body.ttlMs || null });
        return sendJson(res, 201, { ok: true, key, ttlMs: body.ttlMs || null });
      }

      if (req.method === 'DELETE') {
        const deleted = db.delete(key);
        return sendJson(res, deleted ? 200 : 404, { ok: deleted, key });
      }
    }

    sendJson(res, 404, { ok: false, error: 'Route not found' });
  } catch (err) {
    sendJson(res, 400, { ok: false, error: err.message });
  }
});

function shutdown() {
  clearInterval(sweeper);
  db.compact();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`NanoDB HTTP REST Server listening on http://${HOST}:${PORT}`);
});
