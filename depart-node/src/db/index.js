// Couche d'accès aux données : une même interface asynchrone pour SQLite (S3) et PostgreSQL (S6).
//   all(sql, params)  -> tableau de lignes
//   get(sql, params)  -> une ligne ou undefined
//   run(sql, params)  -> { changes }
//   tx(async (db) => ...) -> exécute la fonction dans une transaction
// Les requêtes sont écrites avec des « ? » ; l'adaptateur PostgreSQL les convertit en $1, $2...

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const schemaSql = readFileSync(fileURLToPath(new URL('./schema.sql', import.meta.url)), 'utf8');

const clean = (params) => params.map((p) => (p === undefined ? null : p));

function sqliteAdapter(db) {
  // node:sqlite est synchrone : on sérialise les transactions pour éviter que deux requêtes HTTP
  // n'entrelacent leurs instructions dans la même transaction.
  let queue = Promise.resolve();
  const api = {
    kind: 'sqlite',
    async all(sql, params = []) { return db.prepare(sql).all(...clean(params)); },
    async get(sql, params = []) { return db.prepare(sql).get(...clean(params)); },
    async run(sql, params = []) {
      const r = db.prepare(sql).run(...clean(params));
      return { changes: Number(r.changes) };
    },
    async exec(sql) { db.exec(sql); },
    tx(fn) {
      const job = queue.then(async () => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = await fn(api);
          db.exec('COMMIT');
          return result;
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
      });
      queue = job.catch(() => {});
      return job;
    },
    async close() { db.close(); },
  };
  return api;
}

const toPg = (sql) => {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
};

// pg refuse plusieurs commandes dans un seul query. Le schéma en enchaîne plusieurs.
function sqlStatements(sql) {
  return sql
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.replace(/--.*$/gm, '').trim().length > 0);
}

function pgClientApi(client) {
  return {
    kind: 'postgres',
    async all(sql, params = []) { return (await client.query(toPg(sql), clean(params))).rows; },
    async get(sql, params = []) { return (await client.query(toPg(sql), clean(params))).rows[0]; },
    async run(sql, params = []) { return { changes: (await client.query(toPg(sql), clean(params))).rowCount }; },
    async exec(sql) {
      for (const statement of sqlStatements(sql)) {
        await client.query(statement);
      }
    },
  };
}

function pgAdapter(pool) {
  const api = pgClientApi(pool);
  api.tx = async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(pgClientApi(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  };
  api.close = () => pool.end();
  return api;
}

// pgModule permet d'injecter un module compatible « pg » (par exemple pg-mem dans les tests)
export async function openDb(url, { pgModule } = {}) {
  let db;
  if (url.startsWith('postgres')) {
    const pg = pgModule ?? (await import('pg')).default;
    db = pgAdapter(new pg.Pool({ connectionString: url }));
  } else {
    const { DatabaseSync } = await import('node:sqlite');
    const sqlite = new DatabaseSync(url.replace(/^sqlite:/, ''));
    sqlite.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    db = sqliteAdapter(sqlite);
  }
  await db.exec(schemaSql);
  return db;
}
