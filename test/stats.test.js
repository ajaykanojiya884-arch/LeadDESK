import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, openDb, getDatabasePath, resolveDbPath } from '../server/db.js';
import { startTestServer } from './helpers.js';

test('database path is stable and Lambda does not silently use local storage', () => {
  const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
  assert.equal(resolveDbPath('data/lead-desk.db'), join(projectRoot, 'data', 'lead-desk.db'));
  assert.throws(
    () => getDatabasePath({ AWS_LAMBDA_FUNCTION_NAME: 'lead-desk' }),
    /DB_PATH to be an absolute path on durable shared storage/,
  );
  const configuredPath = join(tmpdir(), 'lead-desk.db');
  assert.equal(
    getDatabasePath({ AWS_LAMBDA_FUNCTION_NAME: 'lead-desk', DB_PATH: configuredPath }),
    configuredPath,
  );
});

test('leads today counts the IST day from SQLite after an API restart', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'lead-desk-stats-'));
  const path = join(directory, 'leads.db');
  const clock = () => new Date('2025-06-02T03:30:00.000Z');
  let db = openDb(path);
  let server;

  try {
    migrate(db);
    const insertLead = db.prepare(
      'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    insertLead.run('Yesterday', 'yesterday@test.example', 'Hello', 'sales', '2025-06-01T18:29:59.999Z');
    insertLead.run('Today', 'today@test.example', 'Hello', 'sales', '2025-06-01T18:30:00.000Z');
    insertLead.run('Today late', 'late@test.example', 'Hello', 'sales', '2025-06-02T18:29:59.999Z');
    insertLead.run('Tomorrow', 'tomorrow@test.example', 'Hello', 'sales', '2025-06-02T18:30:00.000Z');

    server = await startTestServer({ clock, db });
    let response = await server.request('/api/stats');
    assert.equal(response.body.leadsToday, 2);
    await server.close();
    server = null;
    db.close();

    db = openDb(path);
    server = await startTestServer({ clock, db });
    response = await server.request('/api/stats');
    assert.equal(response.body.leadsToday, 2);
  } finally {
    if (server) await server.close();
    if (db.isOpen) db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
