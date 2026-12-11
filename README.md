# NanoDB — Zero-Dependency Node.js Document & KV Storage Engine

A lightweight, crash-safe embedded storage engine and HTTP REST server built with pure Node.js built-ins.

## Features
- **Write-Ahead Log (`engine.js`)**: Append-only JSONL durability with crash recovery and atomic snapshot compaction.
- **O(1) Secondary Indexes**: Inverted field indexes updated automatically across mutations and WAL replay.
- **Per-Key TTL Expiration**: Lazy read eviction plus background sweep cleanup.
- **HTTP REST API (`server.js`)**: Zero-dependency REST endpoints (`/kv/:key`, `/query`, `/stats`, `/compact`) on `127.0.0.1:5050`.
- **Interactive REPL (`repl.js`)**: Command-line shell for live queries and compaction.
- **Verified & Benchmarked (`db.test.js`, `benchmark.js`)**: Automated `node:test` regression suite and 50k-record throughput benchmark.
