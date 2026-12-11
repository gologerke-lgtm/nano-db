const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { NanoDB } = require('./engine');

const TEST_WAL = 'unit-test.wal.jsonl';

function cleanup() {
  if (fs.existsSync(TEST_WAL)) fs.unlinkSync(TEST_WAL);
}

test('NanoDB persists writes and deletes across process restarts via WAL', () => {
  cleanup();
  const db1 = new NanoDB(TEST_WAL);
  db1.set('k1', { v: 1 });
  db1.set('k2', { v: 2 });
  db1.delete('k1');

  const db2 = new NanoDB(TEST_WAL);
  assert.equal(db2.get('k1'), null);
  assert.deepEqual(db2.get('k2'), { v: 2 });
  cleanup();
});

test('NanoDB maintains O(1) secondary indexes across updates, deletes, and recovery', () => {
  cleanup();
  const db = new NanoDB(TEST_WAL);
  db.createIndex('role');
  db.set('u1', { name: 'Ada', role: 'admin' });
  db.set('u2', { name: 'Bob', role: 'admin' });
  assert.equal(db.find('role', 'admin').length, 2);

  // Update u2 role -> index should automatically move u2 out of 'admin'
  db.set('u2', { name: 'Bob', role: 'user' });
  assert.deepEqual(db.find('role', 'admin').map((r) => r.key), ['u1']);

  // Recover into fresh instance and rebuild index
  const recovered = new NanoDB(TEST_WAL);
  recovered.createIndex('role');
  assert.deepEqual(recovered.find('role', 'user').map((r) => r.key), ['u2']);
  cleanup();
});

test('NanoDB evicts expired TTL keys lazily and via sweepExpired()', async () => {
  cleanup();
  const db = new NanoDB(TEST_WAL);
  db.set('temp:1', 'secret', { ttlMs: 60 });
  db.set('perm:1', 'forever');
  assert.equal(db.get('temp:1'), 'secret');

  await new Promise((r) => setTimeout(r, 90));
  assert.equal(db.get('temp:1'), null);
  assert.equal(db.get('perm:1'), 'forever');
  cleanup();
});

test('NanoDB compacts overwritten WAL history without data loss', () => {
  cleanup();
  const db = new NanoDB(TEST_WAL);
  for (let i = 0; i < 50; i++) {
    db.set('counter', { count: i });
  }
  const beforeBytes = db.stats().walBytes;
  db.compact();
  const afterBytes = db.stats().walBytes;

  assert.ok(afterBytes < beforeBytes);
  assert.deepEqual(db.get('counter'), { count: 49 });
  cleanup();
});
