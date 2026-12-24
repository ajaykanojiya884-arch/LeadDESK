import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');
const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DB_PATH = resolve(PROJECT_ROOT, 'data', 'lead-desk.db');

export function resolveDbPath(path) {
  if (path === ':memory:') return path;
  return isAbsolute(path) ? path : resolve(PROJECT_ROOT, path);
}

export function getDatabasePath(env = process.env) {
  if (env.AWS_LAMBDA_FUNCTION_NAME && (!env.DB_PATH || !isAbsolute(env.DB_PATH))) {
    throw new Error('AWS Lambda requires DB_PATH to be an absolute path on durable shared storage');
  }
  return resolveDbPath(env.DB_PATH || DEFAULT_DB_PATH);
}

export function openDb(path = ':memory:') {
  const db = new DatabaseSync(resolveDbPath(path));
  db.exec('PRAGMA foreign_keys = ON');
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  return db;
}

// Applies every migration file that has not been applied yet, in name order.
export function migrate(db, dir = MIGRATIONS_DIR) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const applied = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  const ran = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    db.exec('BEGIN');
    try {
      db.exec(readFileSync(join(dir, file), 'utf8'));
      db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(file, new Date().toISOString());
      db.exec('COMMIT');
      ran.push(file);
    } catch (err) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${file} failed: ${err.message}`);
    }
  }
  return ran;
}
