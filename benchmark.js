const fs = require('fs');
const { NanoDB } = require('./engine');

const BENCH_WAL = 'bench.wal.jsonl';
if (fs.existsSync(BENCH_WAL)) fs.unlinkSync(BENCH_WAL);

const TOTAL_RECORDS = 50000;
const db = new NanoDB(BENCH_WAL, 100000);
db.createIndex('tier');

console.log(`Running NanoDB Throughput Benchmark (${TOTAL_RECORDS.toLocaleString()} records)...\n`);

// 1. Sequential WAL Writes + Secondary Index Updates
const tWriteStart = performance.now();
for (let i = 0; i < TOTAL_RECORDS; i++) {
  db.set(`acct:${i}`, { id: i, tier: i % 10 === 0 ? 'enterprise' : 'standard' });
}
const writeMs = performance.now() - tWriteStart;

// 2. Direct Key Lookups
const tReadStart = performance.now();
for (let i = 0; i < TOTAL_RECORDS; i++) {
  db.get(`acct:${i}`);
}
const readMs = performance.now() - tReadStart;

// 3. O(1) Secondary Index Query
const tQueryStart = performance.now();
const enterpriseMatches = db.find('tier', 'enterprise');
const queryMs = performance.now() - tQueryStart;

// 4. WAL Compaction
const tCompactStart = performance.now();
db.compact();
const compactMs = performance.now() - tCompactStart;

console.table([
  {
    operation: 'WAL Append + Index Write',
    records: TOTAL_RECORDS.toLocaleString(),
    timeMs: writeMs.toFixed(1) + ' ms',
    throughput: Math.round(TOTAL_RECORDS / (writeMs / 1000)).toLocaleString() + ' ops/sec',
  },
  {
    operation: 'In-Memory Key Lookup (get)',
    records: TOTAL_RECORDS.toLocaleString(),
    timeMs: readMs.toFixed(1) + ' ms',
    throughput: Math.round(TOTAL_RECORDS / (readMs / 1000)).toLocaleString() + ' ops/sec',
  },
  {
    operation: 'Indexed Field Query (find)',
    records: enterpriseMatches.length.toLocaleString() + ' matches',
    timeMs: queryMs.toFixed(2) + ' ms',
    throughput: Math.round(enterpriseMatches.length / (queryMs / 1000)).toLocaleString() + ' docs/sec',
  },
  {
    operation: 'Atomic WAL Snapshot Compact',
    records: TOTAL_RECORDS.toLocaleString(),
    timeMs: compactMs.toFixed(1) + ' ms',
    throughput: (db.stats().walBytes / (1024 * 1024)).toFixed(2) + ' MB on disk',
  },
]);

if (fs.existsSync(BENCH_WAL)) fs.unlinkSync(BENCH_WAL);
