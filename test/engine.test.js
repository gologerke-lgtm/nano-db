const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { NanoDB } = require("../src/engine");

test("NanoDB supports indexed lookups, operator queries, WAL replay, and compaction", () => {
  const walPath = path.join(os.tmpdir(), `nanodb-${Date.now()}.wal`);
  try {
    const db1 = new NanoDB({ walFile: walPath });
    db1.createIndex("orders", "status");

    const a = db1.insert("orders", { item: "Cable", amount: 300, status: "paid" });
    const b = db1.insert("orders", { item: "Monitor", amount: 15000, status: "pending" });
    db1.update("orders", b._id, { status: "paid" });
    db1.remove("orders", a._id);
    db1.compact();

    // Reload from compacted WAL
    const db2 = new NanoDB({ walFile: walPath });
    db2.createIndex("orders", "status");
    const paidHigh = db2.find("orders", { status: "paid", amount: { $gte: 10000 } });
    assert.equal(paidHigh.length, 1);
    assert.equal(paidHigh[0].item, "Monitor");
  } finally {
    fs.rmSync(walPath, { force: true });
  }
});
