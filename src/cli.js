#!/usr/bin/env node
const http = require("node:http");
const path = require("node:path");
const { NanoDB } = require("./engine");

const port = Number(process.env.PORT || 5300);
const walFile = process.env.NANO_DB_WAL || path.resolve("data/nanodb.wal");
const db = new NanoDB({ walFile });

if (db.find("ledger").length === 0) {
  db.createIndex("ledger", "category");
  db.insert("ledger", { item: "Kahawa -> CBD Fare", amount: 70, category: "Transport" });
  db.insert("ledger", { item: "Daily Groceries", amount: 90, category: "Food" });
  db.insert("ledger", { item: "Wi-Fi Monthly", amount: 1000, category: "Utilities" });
}

const UI_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NanoDB Studio — Embedded WAL Document Engine</title>
  <style>
    :root { --bg: #0f172a; --card: #1e293b; --accent: #06b6d4; --ok: #10b981; --text: #f8fafc; --muted: #94a3b8; }
    * { box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    body { margin: 0; background: var(--bg); color: var(--text); padding: 20px; max-width: 980px; margin-inline: auto; }
    header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
    h1 { margin: 0; font-size: 1.25rem; color: var(--accent); }
    .card { background: var(--card); border: 1px solid #334155; border-radius: 12px; padding: 14px; margin-bottom: 14px; }
    .label { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; margin-bottom: 8px; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
    input, textarea, button { padding: 9px 12px; border-radius: 8px; border: 1px solid #334155; background: #020617; color: var(--text); font-size: 0.84rem; }
    input { flex: 1; min-width: 170px; }
    textarea { width: 100%; min-height: 70px; }
    button { background: var(--accent); color: #083344; font-weight: 700; border: none; cursor: pointer; }
    button.sec { background: #334155; color: var(--text); }
    pre { margin: 8px 0 0; background: #020617; padding: 12px; border-radius: 8px; overflow-x: auto; font-size: 0.8rem; color: #e2e8f0; }
  </style>
</head>
<body>
  <header>
    <h1>NanoDB Studio</h1>
    <span style="font-size:0.8rem;color:var(--muted);">Append-Only WAL + Secondary Indexes</span>
  </header>

  <div class="card">
    <div class="label">Insert Document</div>
    <div class="row">
      <input id="colName" value="ledger" placeholder="Collection name" />
      <button class="sec" onclick="compactWal()">Compact WAL</button>
    </div>
    <textarea id="docBody">{"item": "Lunch", "amount": 150, "category": "Food"}</textarea>
    <div class="row" style="margin-top:8px;">
      <button onclick="insertDoc()">Insert Document</button>
    </div>
  </div>

  <div class="card">
    <div class="label">Query Collection (JSON Filter)</div>
    <div class="row">
      <input id="qFilter" value='{"amount": {"$gte": 80}}' placeholder='{"category": "Transport"}' />
      <button onclick="runQuery()">Run Query</button>
    </div>
    <pre id="qOut">Loading documents...</pre>
  </div>

  <div class="card">
    <div class="label">Engine & WAL Stats</div>
    <pre id="statsOut">Loading stats...</pre>
  </div>

  <script>
    async function refreshStats() {
      const s = await fetch("/api/stats").then(r => r.json());
      document.getElementById("statsOut").textContent = JSON.stringify(s, null, 2);
    }

    async function runQuery() {
      const col = document.getElementById("colName").value.trim() || "ledger";
      const filter = JSON.parse(document.getElementById("qFilter").value || "{}");
      const res = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ col, filter })
      }).then(r => r.json());
      document.getElementById("qOut").textContent = JSON.stringify(res, null, 2);
      refreshStats();
    }

    async function insertDoc() {
      const col = document.getElementById("colName").value.trim() || "ledger";
      const doc = JSON.parse(document.getElementById("docBody").value);
      await fetch("/api/insert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ col, doc })
      });
      document.getElementById("qFilter").value = "{}";
      runQuery();
    }

    async function compactWal() {
      await fetch("/api/compact", { method: "POST" });
      refreshStats();
    }

    runQuery();
  </script>
</body>
</html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(UI_HTML);
  }
  if (req.method === "GET" && url.pathname === "/api/stats") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify(db.stats()));
  }

  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");

  try {
    if (req.method === "POST" && url.pathname === "/api/insert") {
      const created = db.insert(body.col || "default", body.doc || {});
      res.writeHead(201, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(created));
    }
    if (req.method === "POST" && url.pathname === "/api/query") {
      const rows = db.find(body.col || "default", body.filter || {}, body.options || {});
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(rows));
    }
    if (req.method === "POST" && url.pathname === "/api/compact") {
      db.compact();
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true, stats: db.stats() }));
    }
  } catch (err) {
    res.writeHead(400, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: err.message }));
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

server.listen(port, () => console.log(`NanoDB Studio running on http://localhost:${port}`));
