const fs = require('fs');
const http = require('http');
const { NanoDB } = require('./engine');

const LEADER_WAL = 'nano-studio.wal.jsonl';
const REPLICA_PORT = 5052;
const replicaDb = new NanoDB('nano-replica.wal.jsonl');
replicaDb.createIndex('role');

let offset = fs.existsSync(LEADER_WAL) ? fs.statSync(LEADER_WAL).size : 0;

// Initial catch-up sync if leader WAL already has records
if (offset > 0) {
  const initialLines = fs.readFileSync(LEADER_WAL, 'utf8').split('\n').filter(Boolean);
  for (const line of initialLines) {
    const rec = JSON.parse(line);
    if (rec.op === 'SET') replicaDb.set(rec.key, rec.value);
    else if (rec.op === 'DEL') replicaDb.delete(rec.key);
  }
  console.log(`Initial catch-up complete: synced ${initialLines.length} WAL records.`);
}

// Tail leader WAL in real time
fs.watchFile(LEADER_WAL, { interval: 300 }, (curr) => {
  if (curr.size < offset) {
    // Leader compacted its WAL -> reset offset and re-sync
    offset = 0;
  }
  if (curr.size > offset) {
    const stream = fs.createReadStream(LEADER_WAL, { start: offset, end: curr.size - 1, encoding: 'utf8' });
    let chunk = '';
    stream.on('data', (d) => { chunk += d; });
    stream.on('end', () => {
      offset = curr.size;
      const lines = chunk.split('\n').filter(Boolean);
      for (const line of lines) {
        const rec = JSON.parse(line);
        if (rec.op === 'SET') replicaDb.set(rec.key, rec.value);
        else if (rec.op === 'DEL') replicaDb.delete(rec.key);
      }
      console.log(`[REPLICA SYNC] Applied ${lines.length} mutation(s) | Replica stats:`, replicaDb.stats());
    });
  }
});

// Read-only replica HTTP endpoint
http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${REPLICA_PORT}`);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  if (url.pathname === '/stats') {
    return res.end(JSON.stringify({ role: 'READ_REPLICA', stats: replicaDb.stats() }));
  }
  res.end(JSON.stringify({ role: 'READ_REPLICA', records: replicaDb.scanPrefix('') }));
}).listen(REPLICA_PORT, '127.0.0.1', () => {
  console.log(`NanoDB Read Replica listening on http://127.0.0.1:${REPLICA_PORT} (tailing ${LEADER_WAL})`);
});
