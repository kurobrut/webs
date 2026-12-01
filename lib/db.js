// Neon Postgres connection. The pool is created lazily so importing this file never connects.
let pool = null;

function getPool() {
  if (!pool) {
    const { Pool, types } = require('pg');
    // Return BIGINT (and COUNT) values as JavaScript numbers instead of strings.
    types.setTypeParser(20, (value) => parseInt(value, 10));
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set.');
    // Serverless: keep a few connections per instance, since queries inside a transaction need their own.
    pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, ssl: { rejectUnauthorized: true } });
  }
  return pool;
}

// Handlers write SQL with "?" placeholders; pg needs $1, $2, ...
function toPositional(sql) {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

async function run(sql, params = [], client = null) {
  const target = client || getPool();
  const result = await target.query(toPositional(sql), params);
  return result.rows;
}

async function tx(work) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

let schemaReady = null;
// Creates the tables the first time an instance handles a request. Safe to run repeatedly.
function ensureSchema() {
  if (!schemaReady) {
    const { SCHEMA } = require('./schema');
    schemaReady = (async () => {
      for (const statement of SCHEMA) {
        try {
          await getPool().query(statement);
        } catch (err) {
          // Two instances can start at once; ignore "already exists" races.
          if (!['42P07', '42710', '23505'].includes(err.code)) throw err;
        }
      }
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

module.exports = { getPool, run, tx, ensureSchema, toPositional };
