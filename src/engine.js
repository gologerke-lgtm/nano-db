const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

function matchesFilter(doc, filter = {}) {
  for (const [key, cond] of Object.entries(filter)) {
    const val = doc[key];
    if (cond !== null && typeof cond === "object" && !Array.isArray(cond)) {
      if ("$gt" in cond && !(val > cond.$gt)) return false;
      if ("$gte" in cond && !(val >= cond.$gte)) return false;
      if ("$lt" in cond && !(val < cond.$lt)) return false;
      if ("$lte" in cond && !(val <= cond.$lte)) return false;
      if ("$ne" in cond && val === cond.$ne) return false;
      if ("$in" in cond && (!Array.isArray(cond.$in) || !cond.$in.includes(val))) return false;
      if ("$contains" in cond && !String(val || "").toLowerCase().includes(String(cond.$contains).toLowerCase())) {
        return false;
      }
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

class NanoDB {
  constructor(options = {}) {
    this.walFile = options.walFile || "";
    this.collections = new Map();
    this.indexes = new Map();
    this.walOps = 0;

    if (this.walFile && fs.existsSync(this.walFile)) {
      this._replayWal();
    }
  }

  _ensureCol(name) {
    if (!this.collections.has(name)) this.collections.set(name, new Map());
    if (!this.indexes.has(name)) this.indexes.set(name, new Map());
    return this.collections.get(name);
  }

  _appendWal(entry) {
    if (!this.walFile) return;
    fs.mkdirSync(path.dirname(path.resolve(this.walFile)), { recursive: true });
    fs.appendFileSync(this.walFile, JSON.stringify(entry) + "\n");
    this.walOps++;
  }

  _replayWal() {
    const lines = fs.readFileSync(this.walFile, "utf8").split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      const entry = JSON.parse(line);
      if (entry.op === "PUT") {
        const col = this._ensureCol(entry.col);
        col.set(entry.doc._id, entry.doc);
      } else if (entry.op === "DEL") {
        const col = this._ensureCol(entry.col);
        col.delete(entry.id);
      }
    }
    this._rebuildAllIndexes();
  }

  createIndex(colName, field) {
    this._ensureCol(colName);
    this.indexes.get(colName).set(field, new Map());
    this._rebuildCollectionIndexes(colName);
  }

  _rebuildCollectionIndexes(colName) {
    const col = this._ensureCol(colName);
    const colIdx = this.indexes.get(colName);
    for (const [field, map] of colIdx.entries()) {
      map.clear();
      for (const [id, doc] of col.entries()) {
        const val = doc[field];
        if (val === undefined) continue;
        if (!map.has(val)) map.set(val, new Set());
        map.get(val).add(id);
      }
    }
  }

  _rebuildAllIndexes() {
    for (const colName of this.collections.keys()) {
      this._rebuildCollectionIndexes(colName);
    }
  }

  insert(colName, record) {
    const col = this._ensureCol(colName);
    const doc = {
      _id: record._id ? String(record._id) : crypto.randomUUID().slice(0, 10),
      _createdAt: Date.now(),
      ...record
    };
    col.set(doc._id, doc);
    this._rebuildCollectionIndexes(colName);
    this._appendWal({ op: "PUT", col: colName, doc });
    return doc;
  }

  findById(colName, id) {
    const col = this._ensureCol(colName);
    return col.get(String(id)) || null;
  }

  find(colName, filter = {}, options = {}) {
    const col = this._ensureCol(colName);
    const colIdx = this.indexes.get(colName);
    let candidates = null;

    // Use secondary index if an exact equality filter matches an indexed field
    for (const [field, cond] of Object.entries(filter)) {
      if ((typeof cond !== "object" || cond === null) && colIdx.has(field)) {
        const idSet = colIdx.get(field).get(cond) || new Set();
        candidates = Array.from(idSet).map((id) => col.get(id)).filter(Boolean);
        break;
      }
    }

    const pool = candidates || Array.from(col.values());
    let results = pool.filter((doc) => matchesFilter(doc, filter));

    if (options.sortBy) {
      const dir = options.order === "desc" ? -1 : 1;
      results.sort((a, b) => (a[options.sortBy] > b[options.sortBy] ? dir : a[options.sortBy] < b[options.sortBy] ? -dir : 0));
    }

    if (options.limit && options.limit > 0) {
      results = results.slice(0, Number(options.limit));
    }

    return results;
  }

  update(colName, id, patch) {
    const col = this._ensureCol(colName);
    const existing = col.get(String(id));
    if (!existing) return null;
    const updated = { ...existing, ...patch, _id: existing._id, _updatedAt: Date.now() };
    col.set(updated._id, updated);
    this._rebuildCollectionIndexes(colName);
    this._appendWal({ op: "PUT", col: colName, doc: updated });
    return updated;
  }

  remove(colName, id) {
    const col = this._ensureCol(colName);
    const existed = col.delete(String(id));
    if (existed) {
      this._rebuildCollectionIndexes(colName);
      this._appendWal({ op: "DEL", col: colName, id: String(id) });
    }
    return existed;
  }

  compact() {
    if (!this.walFile) return;
    fs.mkdirSync(path.dirname(path.resolve(this.walFile)), { recursive: true });
    const lines = [];
    for (const [colName, col] of this.collections.entries()) {
      for (const doc of col.values()) {
        lines.push(JSON.stringify({ op: "PUT", col: colName, doc }));
      }
    }
    const tmp = `${this.walFile}.tmp`;
    fs.writeFileSync(tmp, lines.length ? lines.join("\n") + "\n" : "");
    fs.renameSync(tmp, this.walFile);
    this.walOps = lines.length;
  }

  stats() {
    const summary = {};
    for (const [name, col] of this.collections.entries()) {
      summary[name] = {
        docs: col.size,
        indexes: Array.from(this.indexes.get(name).keys())
      };
    }
    return { walFile: this.walFile || "memory", walOps: this.walOps, collections: summary };
  }
}

module.exports = { NanoDB, matchesFilter };
