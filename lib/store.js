'use strict';

const fs = require('fs');
const path = require('path');
const { Pool, Client } = require('pg');

const FALLBACK_ENV_FILE =
  process.env.CALLING_FALLBACK_ENV_FILE ||
  '/home/Akash/Desktop/System/Voice Calling/livekit-calling-server/.env.local';

function readEnvFileValue(filePath, key) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return '';
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx <= 0) continue;
      if (trimmed.slice(0, idx).trim() !== key) continue;
      let value = trimmed.slice(idx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      return value;
    }
  } catch {
    /* ignore unreadable env file */
  }
  return '';
}

function resolveDatabaseUrl() {
  const direct = String(process.env.CALLING_DATABASE_URL || '').trim();
  if (direct) return direct;
  const localEnv = readEnvFileValue(path.join(__dirname, '..', '.env'), 'CALLING_DATABASE_URL').trim();
  if (localEnv) return localEnv;
  return readEnvFileValue(FALLBACK_ENV_FILE, 'DATABASE_URL').trim();
}

let pool = null;
let ensurePromise = null;

function getPool() {
  if (pool) return pool;
  const connectionString = resolveDatabaseUrl();
  if (!connectionString) {
    throw new Error('CALLING_DATABASE_URL configured nahi hai');
  }
  pool = new Pool({
    connectionString,
    max: Number(process.env.PG_POOL_MAX || 5),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  pool.on('error', (err) => {
    console.error('[pg pool error]', err && err.message ? err.message : err);
  });
  return pool;
}

async function ensureStoreTables() {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      const p = getPool();
      await p.query(`
        CREATE TABLE IF NOT EXISTS dashboard_saved_scripts (
          id TEXT PRIMARY KEY,
          data JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS dashboard_template_overrides (
          slug TEXT PRIMARY KEY,
          data JSONB,
          deleted BOOLEAN NOT NULL DEFAULT FALSE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    })().catch((err) => {
      ensurePromise = null;
      throw err;
    });
  }
  return ensurePromise;
}

async function query(text, params) {
  await ensureStoreTables();
  return getPool().query(text, params);
}

async function closePool() {
  if (!pool) return;
  const p = pool;
  pool = null;
  ensurePromise = null;
  try {
    await p.end();
  } catch {
    /* ignore close failure */
  }
}

// Per-request store for Cloudflare Workers (Hyperdrive) and other serverless runtimes.
// Uses a dedicated pg Client and closes it when the request finishes.
function createStore(connectionString) {
  const conn = String(connectionString || '').trim();
  if (!conn) throw new Error('Database connection string missing (HYPERDRIVE binding)');
  let client = null;
  let connecting = null;
  let ensurePromise = null;

  async function getClient() {
    if (client) return client;
    if (!connecting) {
      const c = new Client({
        connectionString: conn,
        connectionTimeoutMillis: 10000,
        query_timeout: 15000,
      });
      connecting = c
        .connect()
        .then(() => {
          client = c;
          return c;
        })
        .catch((err) => {
          connecting = null;
          client = null;
          throw err;
        });
    }
    return connecting;
  }

  async function ensureStoreTables() {
    if (!ensurePromise) {
      ensurePromise = (async () => {
        const c = await getClient();
        await c.query(`
          CREATE TABLE IF NOT EXISTS dashboard_saved_scripts (
            id TEXT PRIMARY KEY,
            data JSONB NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
          CREATE TABLE IF NOT EXISTS dashboard_template_overrides (
            slug TEXT PRIMARY KEY,
            data JSONB,
            deleted BOOLEAN NOT NULL DEFAULT FALSE,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);
      })().catch((err) => {
        ensurePromise = null;
        throw err;
      });
    }
    return ensurePromise;
  }

  async function query(text, params) {
    await ensureStoreTables();
    const c = await getClient();
    return c.query(text, params);
  }

  async function close() {
    const c = client;
    client = null;
    connecting = null;
    ensurePromise = null;
    if (!c) return;
    try {
      await c.end();
    } catch {
      /* ignore close failure */
    }
  }

  return { ensureStoreTables, query, close };
}

module.exports = {
  resolveDatabaseUrl,
  getPool,
  ensureStoreTables,
  query,
  closePool,
  createStore,
};
