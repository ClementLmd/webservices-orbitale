// Compare une page lointaine en OFFSET et en curseur, sur 50 000 événements.
// Base en mémoire, même index que schema.sql : (starts_at, id).
//   node scripts/bench-pagination.mjs
import { DatabaseSync } from 'node:sqlite';

const ROWS = 50_000;
const LIMIT = 20;
const SKIP = 40_000;
const RUNS = 7;

const db = new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE events (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    venue TEXT NOT NULL,
    starts_at TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    price_cents INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`);

const insert = db.prepare(
  `INSERT INTO events (id, title, venue, starts_at, capacity, price_cents, created_at, updated_at)
   VALUES (?, ?, 'Salle', ?, 100, 2500, ?, ?)`,
);
const origin = Date.UTC(2027, 0, 1);
db.exec('BEGIN');
for (let i = 0; i < ROWS; i++) {
  const starts = new Date(origin + i * 60_000).toISOString();
  const id = i.toString(16).padStart(8, '0');
  insert.run(id, `Concert ${i}`, starts, starts, starts);
}
db.exec('COMMIT');
db.exec('CREATE INDEX idx_events_starts ON events (starts_at, id)');

const anchor = db.prepare(
  'SELECT starts_at, id FROM events ORDER BY starts_at, id LIMIT 1 OFFSET ?',
).get(SKIP - 1);

const queries = {
  'première page': {
    sql: 'SELECT id FROM events ORDER BY starts_at, id LIMIT ?',
    params: [LIMIT],
  },
  [`OFFSET ${SKIP}`]: {
    sql: 'SELECT id FROM events ORDER BY starts_at, id LIMIT ? OFFSET ?',
    params: [LIMIT, SKIP],
  },
  'curseur après la même position': {
    sql: `SELECT id FROM events
          WHERE (starts_at, id) > (?, ?)
          ORDER BY starts_at, id LIMIT ?`,
    params: [anchor.starts_at, anchor.id, LIMIT],
  },
};

const median = (samples) => [...samples].sort((a, b) => a - b)[Math.floor(samples.length / 2)];

console.log(`${ROWS} événements, index (starts_at, id), page de ${LIMIT}, médiane de ${RUNS} mesures`);
for (const [label, query] of Object.entries(queries)) {
  const statement = db.prepare(query.sql);
  statement.all(...query.params);
  const samples = [];
  for (let i = 0; i < RUNS; i++) {
    const started = process.hrtime.bigint();
    const rows = statement.all(...query.params);
    samples.push(Number(process.hrtime.bigint() - started) / 1e6);
    if (rows.length !== LIMIT) throw new Error(`${label} : ${rows.length} lignes`);
  }
  const plan = db.prepare(`EXPLAIN QUERY PLAN ${query.sql}`).all(...query.params);
  console.log(`\n${label} : ${median(samples).toFixed(3)} ms`);
  for (const step of plan) console.log(`  ${step.detail}`);
}
