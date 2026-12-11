const fs = require('fs');

class NanoDB {
  constructor(walPath = 'data.wal.jsonl', autoCompactEvery = 1000) {
    this.walPath = walPath;
    this.autoCompactEvery = autoCompactEvery;
    this.store = new Map(); // key -> { value, expiresAt }
    this.indexes = new Map(); // field -> Map(fieldVal -> Set(keys))
    this.opCount = 0;
    this.recover();
  }

  createIndex(field) {
    if (this.indexes.has(field)) return;
    const bucketMap = new Map();
    for (const [key, entry] of this.store.entries()) {
      if (this._isExpired(entry)) continue;
      this._addToIndexMap(bucketMap, key, entry.value, field);
    }
    this.indexes.set(field, bucketMap);
  }

  _isExpired(entry) {
    return entry.expiresAt !== null && Date.now() >= entry.expiresAt;
  }

  _addToIndexMap(bucketMap, key, value, fieldName) {
    if (!value || typeof value !== 'object') return;
    const val = value[fieldName];
    if (val === undefined) return;
    if (!bucketMap.has(val)) bucketMap.set(val, new Set());
    bucketMap.get(val).add(key);
  }

  _indexKey(key, value) {
    for (const [field, bucketMap] of this.indexes.entries()) {
      this._addToIndexMap(bucketMap, key, value, field);
    }
  }

  _deindexKey(key, oldEntry) {
    if (!oldEntry || !oldEntry.value || typeof oldEntry.value !== 'object') return;
    for (const [field, bucketMap] of this.indexes.entries()) {
      const oldVal = oldEntry.value[field];
      if (oldVal !== undefined && bucketMap.has(oldVal)) {
        bucketMap.get(oldVal).delete(key);
        if (bucketMap.get(oldVal).size === 0) bucketMap.delete(oldVal);
      }
    }
  }

  _applySet(key, value, expiresAt) {
    if (this.store.has(key)) this._deindexKey(key, this.store.get(key));
    const entry = { value, expiresAt };
    this.store.set(key, entry);
    this._indexKey(key, value);
  }

  _applyDelete(key) {
    if (!this.store.has(key)) return false;
    this._deindexKey(key, this.store.get(key));
    this.store.delete(key);
    return true;
  }

  recover() {
    if (!fs.existsSync(this.walPath)) return;
    const lines = fs.readFileSync(this.walPath, 'utf8').split('\n').filter(Boolean);
    for (const line of lines) {
      const record = JSON.parse(line);
      if (record.op === 'SET') {
        if (record.expiresAt && Date.now() >= record.expiresAt) {
          this._applyDelete(record.key);
        } else {
          this._applySet(record.key, record.value, record.expiresAt ?? null);
        }
      } else if (record.op === 'DEL') {
        this._applyDelete(record.key);
      }
    }
  }

  set(key, value, { ttlMs = null } = {}) {
    const expiresAt = ttlMs ? Date.now() + ttlMs : null;
    fs.appendFileSync(this.walPath, JSON.stringify({ op: 'SET', key, value, expiresAt, ts: Date.now() }) + '\n', 'utf8');
    this._applySet(key, value, expiresAt);
    if (++this.opCount % this.autoCompactEvery === 0) this.compact();
  }

  get(key) {
    if (!this.store.has(key)) return null;
    const entry = this.store.get(key);
    if (this._isExpired(entry)) {
      this.delete(key);
      return null;
    }
    return entry.value;
  }

  delete(key) {
    if (!this._applyDelete(key)) return false;
    fs.appendFileSync(this.walPath, JSON.stringify({ op: 'DEL', key, ts: Date.now() }) + '\n', 'utf8');
    if (++this.opCount % this.autoCompactEvery === 0) this.compact();
    return true;
  }

  find(field, targetValue) {
    const results = [];
    if (this.indexes.has(field)) {
      const matchingKeys = this.indexes.get(field).get(targetValue);
      if (!matchingKeys) return [];
      for (const key of Array.from(matchingKeys)) {
        const val = this.get(key);
        if (val !== null) results.push({ key, value: val });
      }
      return results;
    }

    for (const [key, entry] of this.store.entries()) {
      if (this._isExpired(entry)) {
        this.delete(key);
        continue;
      }
      if (entry.value && typeof entry.value === 'object' && entry.value[field] === targetValue) {
        results.push({ key, value: entry.value });
      }
    }
    return results;
  }

  sweepExpired() {
    let evicted = 0;
    for (const [key, entry] of Array.from(this.store.entries())) {
      if (this._isExpired(entry)) {
        this.delete(key);
        evicted++;
      }
    }
    return evicted;
  }

  scanPrefix(prefix) {
    const results = [];
    for (const [key] of this.store.entries()) {
      if (key.startsWith(prefix)) {
        const val = this.get(key);
        if (val !== null) results.push({ key, value: val });
      }
    }
    return results;
  }

  compact() {
    this.sweepExpired();
    const tmpFile = `${this.walPath}.tmp`;
    const snapshotLines = [];
    for (const [key, entry] of this.store.entries()) {
      snapshotLines.push(JSON.stringify({ op: 'SET', key, value: entry.value, expiresAt: entry.expiresAt, ts: Date.now() }));
    }
    fs.writeFileSync(tmpFile, snapshotLines.join('\n') + (snapshotLines.length ? '\n' : ''), 'utf8');
    fs.renameSync(tmpFile, this.walPath);
  }

  stats() {
    const walBytes = fs.existsSync(this.walPath) ? fs.statSync(this.walPath).size : 0;
    return { keys: this.store.size, indexes: Array.from(this.indexes.keys()), totalOps: this.opCount, walBytes };
  }
}

if (require.main === module) {
  const db = new NanoDB();
  db.createIndex('role');
  db.set('user:201', { name: 'Grace', role: 'engineer' });
  db.set('user:202', { name: 'Linus', role: 'admin' });
  db.set('otp:991', { code: '849201' }, { ttlMs: 150 });

  console.log('Indexed query role="admin":', db.find('role', 'admin'));
  console.log('Immediate OTP read       :', db.get('otp:991'));

  setTimeout(() => {
    console.log('OTP read after 200ms TTL :', db.get('otp:991'));
    console.log('Final DB stats           :', db.stats());
  }, 200);
}

module.exports = { NanoDB };
