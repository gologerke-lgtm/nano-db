# NanoDB — Zero-Dependency Node.js Document & KV Storage Engine

A lightweight, crash-safe embedded storage engine, HTTP REST server, browser query studio, and leader-follower WAL replica built with pure Node.js built-ins.

## Architecture & Modules
- **Storage Engine (`engine.js`)**: Append-only JSONL Write-Ahead Log (WAL) with crash recovery, atomic snapshot compaction, per-key TTL expiration, and O(1) secondary field indexes.
- **HTTP REST Server (`server.js`)**: Zero-dependency REST API (`/kv/:key`, `/query`, `/stats`, `/compact`) on `127.0.0.1:5050`.
- **Browser Query Studio (`studio.js`)**: Dark-mode web admin UI on `127.0.0.1:5051` for live inserts, indexed queries, and WAL compaction.
- **Leader-Follower WAL Replica (`replica.js`)**: Real-time WAL tailing read-replica server on `127.0.0.1:5052`.
- **Interactive REPL (`repl.js`)**: Command-line shell for live queries and compaction.
- **Tests & Benchmark (`db.test.js`, `benchmark.js`)**: Automated `node:test` regression suite and 50k-record throughput benchmark (`~788k` reads/sec, `~832k` indexed docs/sec).
