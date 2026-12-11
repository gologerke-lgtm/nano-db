const fs = require('fs');

class NanoDB {
  constructor(walPath = 'data.wal.jsonl', autoCompactEvery = 1000) {
    this.walPath = walPath;
    this.autoCompactEvery = autoCompactEvery;
    this.store = new Map();
    this.opCount = 0;
    this.recover();
  }

  recover() {
    if (!fs.existsSync(this.walPath)) return;
    const lines = fs.readFileSync(this.walPath, 'utf8').split('\n').filter(Boolean);
    for (const line of lines) {
      const record = JSON.parse(line);
      if (record.op === 'SET') this.store.set(record.key, record.value);
      else if (record.op === 'DEL') this.store.delete(record.key);
    }
  }

  set(key, value) {
    fs.appendFileSync(this.walPath, JSON.stringify({ op: 'SET', key, value, ts: Date.now() }) + '\n', 'utf8');
    this.store.set(key, value);
    if (++this.opCount % this.autoCompactEvery === 0) this.compact();
  }

  get(key) {
    return this.store.has(key) ? this.store.get(key) : null;
  }

  delete(key) {
    if (!this.store.has(key)) return false;
    fs.appendFileSync(this.walPath, JSON.stringify({ op: 'DEL', key, ts: Date.now() }) + '\n', 'utf8');
    this.store.delete(key);
    if (++this.opCount % this.autoCompactEvery === 0) this.compact();
    return true;
  }

  batch(operations) {
    const lines = [];
    for (const item of operations) {
      if (item.op === 'SET') {
        lines.push(JSON.stringify({ op: 'SET', key: item.key, value: item.value, ts: Date.now() }));
        this.store.set(item.key, item.value);
      } else if (item.op === 'DEL' && this.store.has(item.key)) {
        lines.push(JSON.stringify({ op: 'DEL', key: item.key, ts: Date.now() }));
        this.store.delete(item.key);
      }
    }
    if (lines.length > 0) {
      fs.appendFileSync(this.walPath, lines.join('\n') + '\n', 'utf8');
      this.opCount += lines.length;
    }
  }

  scanPrefix(prefix) {
    const results = [];
    for (const [key, value] of this.store.entries()) {
      if (key.startsWith(prefix)) results.push({ key, value });
    }
    return results;
  }

  compact() {
    const tmpFile = `${this.walPath}.tmp`;
    const snapshotLines = [];
    for (const [key, value] of this.store.entries()) {
      snapshotLines.push(JSON.stringify({ op: 'SET', key, value, ts: Date.now() }));
    }
    fs.writeFileSync(tmpFile, snapshotLines.join('\n') + (snapshotLines.length ? '\n' : ''), 'utf8');
    fs.renameSync(tmpFile, this.walPath);
  }

  stats() {
    const walBytes = fs.existsSync(this.walPath) ? fs.statSync(this.walPath).size : 0;
    return { keys: this.store.size, totalOps: this.opCount, walBytes };
  }
}

if (require.main === module) {
  const db = new NanoDB();
  db.batch([
    { op: 'SET', key: 'user:101', value: { name: 'Alice', role: 'admin' } },
    { op: 'SET', key: 'user:102', value: { name: 'Bob', role: 'analyst' } },
    { op: 'SET', key: 'session:abc', value: { userId: 101, ip: '127.0.0.1' } },
  ]);

  console.log('Prefix scan ("user:"):', db.scanPrefix('user:'));
  console.log('Before compaction:', db.stats());
  db.compact();
  console.log('After compaction :', db.stats());

  const recovered = new NanoDB();
  console.log('Recovered user:101 after restart ->', recovered.get('user:101'));
}

module.exports = { NanoDB };
