const http = require('http');
const { NanoDB } = require('./engine');

const PORT = 5051;
const HOST = '127.0.0.1';
const db = new NanoDB('nano-studio.wal.jsonl');
db.createIndex('role');
db.createIndex('type');

const HTML = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><title>NanoDB Query Studio</title>
<style>
  body { font-family: system-ui, monospace; background: #0d1117; color: #c9d1d9; margin: 0; padding: 24px; }
  h1 { color: #58a6ff; margin-bottom: 4px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; margin: 14px 0; }
  input, button { background: #161b22; color: #c9d1d9; border: 1px solid #30363d; padding: 9px 12px; border-radius: 6px; font-family: monospace; }
  button { background: #21262d; color: #58a6ff; cursor: pointer; font-weight: 600; }
  button:hover { border-color: #58a6ff; background: #30363d; }
  pre { background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 16px; color: #7ee787; min-height: 240px; overflow-x: auto; }
</style></head>
<body>
  <h1>NanoDB Browser Admin & Query Studio</h1>
  <p id="stats">Loading engine metrics...</p>
  <div class="row">
    <input id="k" placeholder="Key (e.g. user:101)" />
    <input id="v" placeholder='JSON Value (e.g. {"name":"Ada","role":"admin"})' size="38" />
    <input id="ttl" placeholder="TTL ms (optional)" size="14" />
    <button onclick="putKey()">PUT Record</button>
  </div>
  <div class="row">
    <input id="q" placeholder="Prefix (user:) or field=val (role=admin)" size="36" />
    <button onclick="runQuery()">Query / Scan</button>
    <button onclick="compactWal()">Compact WAL</button>
  </div>
  <pre id="out">Ready.</pre>
  <script>
    async function refreshStats() {
      const s = await (await fetch('/api/stats')).json();
      document.getElementById('stats').textContent = 'Keys: ' + s.keys + ' | Indexes: [' + s.indexes.join(', ') + '] | Total Ops: ' + s.totalOps + ' | WAL Size: ' + s.walBytes + ' bytes';
    }
    async function putKey() {
      const key = document.getElementById('k').value.trim();
      const raw = document.getElementById('v').value.trim();
      const ttl = parseInt(document.getElementById('ttl').value, 10) || null;
      const res = await (await fetch('/api/set', { method: 'POST', body: JSON.stringify({ key, raw, ttlMs: ttl }) })).json();
      document.getElementById('out').textContent = JSON.stringify(res, null, 2);
      refreshStats();
    }
    async function runQuery() {
      const q = document.getElementById('q').value.trim();
      const res = await (await fetch('/api/query?q=' + encodeURIComponent(q))).json();
      document.getElementById('out').textContent = JSON.stringify(res, null, 2);
      refreshStats();
    }
    async function compactWal() {
      const res = await (await fetch('/api/compact', { method: 'POST' })).json();
      document.getElementById('out').textContent = JSON.stringify(res, null, 2);
      refreshStats();
    }
    refreshStats();
  </script>
</body></html>`;

http.createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(HTML);
  }
  if (url.pathname === '/api/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(db.stats()));
  }
  if (url.pathname === '/api/compact') {
    db.compact();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ compacted: true, stats: db.stats() }));
  }
  if (url.pathname === '/api/query') {
    const q = url.searchParams.get('q') || '';
    const results = q.includes('=')
      ? db.find(q.split('=')[0].trim(), q.split('=').slice(1).join('=').trim())
      : db.scanPrefix(q);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ query: q, count: results.length, results }));
  }
  if (url.pathname === '/api/set' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const { key, raw, ttlMs } = JSON.parse(body);
      let parsed;
      try { parsed = JSON.parse(raw); } catch { parsed = raw; }
      db.set(key, parsed, { ttlMs });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ saved: true, key, value: parsed, ttlMs }));
    });
    return;
  }
  res.writeHead(404);
  res.end();
}).listen(PORT, HOST, () => {
  console.log(`NanoDB Query Studio live at http://${HOST}:${PORT}`);
});
