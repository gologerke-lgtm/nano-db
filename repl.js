const readline = require('readline');
const { NanoDB } = require('./engine');

const db = new NanoDB();
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'nano-db> ' });

console.log('NanoDB Interactive REPL — Commands: SET <k> <json> | GET <k> | DEL <k> | PREFIX <p> | INDEX <f> | FIND <f> <v> | COMPACT | STATS | EXIT');
rl.prompt();

rl.on('line', (line) => {
  const parts = line.trim().split(/\s+/);
  const cmd = (parts[0] || '').toUpperCase();

  try {
    if (cmd === 'EXIT' || cmd === 'QUIT') {
      db.compact();
      rl.close();
      return;
    } else if (cmd === 'SET' && parts.length >= 3) {
      const key = parts[1];
      const rawVal = parts.slice(2).join(' ');
      let val;
      try { val = JSON.parse(rawVal); } catch { val = rawVal; }
      db.set(key, val);
      console.log('OK');
    } else if (cmd === 'GET' && parts[1]) {
      console.log(db.get(parts[1]));
    } else if (cmd === 'DEL' && parts[1]) {
      console.log(db.delete(parts[1]) ? 'DELETED' : 'NOT_FOUND');
    } else if (cmd === 'PREFIX' && parts[1] !== undefined) {
      console.table(db.scanPrefix(parts[1]));
    } else if (cmd === 'INDEX' && parts[1]) {
      db.createIndex(parts[1]);
      console.log(`Indexed field "${parts[1]}"`);
    } else if (cmd === 'FIND' && parts.length >= 3) {
      console.table(db.find(parts[1], parts.slice(2).join(' ')));
    } else if (cmd === 'COMPACT') {
      db.compact();
      console.log('Compacted:', db.stats());
    } else if (cmd === 'STATS') {
      console.log(db.stats());
    } else if (cmd) {
      console.log('Unknown or incomplete command.');
    }
  } catch (err) {
    console.error('Error:', err.message);
  }
  rl.prompt();
});
