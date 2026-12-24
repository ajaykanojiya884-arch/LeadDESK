import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, openDb } from '../server/db.js';
import { createMailer } from '../server/lib/mailer.js';
import { startTestServer } from './helpers.js';

const enquiry = {
  name: 'Repeat Customer',
  email: 'repeat@test.example',
  message: 'Please contact me',
  submission_id: 'submission-123',
};

test('repeated submission IDs create one lead and one thank-you message', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());

  const first = await t.request('/api/leads', { method: 'POST', body: enquiry });
  const retry = await t.request('/api/leads', { method: 'POST', body: enquiry });

  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.id, first.body.id);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM outbox').get().count, 1);
});

test('concurrent requests with one submission ID are idempotent', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());

  const responses = await Promise.all(
    [1, 2].map(() => t.request('/api/leads', { method: 'POST', body: enquiry })),
  );

  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  assert.equal(responses[0].body.id, responses[1].body.id);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM outbox').get().count, 1);
});

test('retry after an uncertain mail response does not duplicate the message', async (context) => {
  const testDb = openDb(':memory:');
  let firstSend = true;
  const mailer = {
    async send(message) {
      if (firstSend) {
        firstSend = false;
        await createMailer(testDb, { delayMs: 0 }).send(message);
        throw new Error('mail response was lost');
      }
      return createMailer(testDb, { delayMs: 0 }).send(message);
    },
  };
  const t = await startTestServer({ db: testDb, mailer });
  context.after(async () => {
    await t.close();
    testDb.close();
  });

  const first = await t.request('/api/leads', { method: 'POST', body: enquiry });
  const retry = await t.request('/api/leads', { method: 'POST', body: enquiry });

  assert.equal(first.status, 500);
  assert.equal(retry.status, 200);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM outbox').get().count, 1);
});

test('similar legitimate enquiries with different submission IDs both create leads', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());

  const first = await t.request('/api/leads', { method: 'POST', body: { ...enquiry, submission_id: 'first' } });
  const second = await t.request('/api/leads', { method: 'POST', body: { ...enquiry, submission_id: 'second' } });

  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notEqual(first.body.id, second.body.id);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM leads').get().count, 2);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS count FROM outbox').get().count, 2);
});

test('idempotency migration keeps duplicate leads but clears repeated legacy keys', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lead-desk-idempotency-'));
  const migrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'migrations');
  const previousMigrations = join(directory, 'previous');
  mkdirSync(previousMigrations);
  for (const name of [
    '001_init.sql',
    '002_notes.sql',
    '003_notes_content.sql',
    '004_lead_list_indexes.sql',
    '005_preserve_note_content.sql',
  ]) {
    copyFileSync(join(migrationsDirectory, name), join(previousMigrations, name));
  }

  const db = openDb(':memory:');
  try {
    migrate(db, previousMigrations);
    const insert = db.prepare(
      'INSERT INTO leads (name, email, message, team, submission_id) VALUES (?, ?, ?, ?, ?)',
    );
    insert.run('First Lead', 'first@test.example', 'First', 'sales', 'legacy-key');
    insert.run('Second Lead', 'second@test.example', 'Second', 'sales', 'legacy-key');

    assert.deepEqual(migrate(db), ['006_submission_idempotency.sql']);
    const rows = db.prepare('SELECT id, submission_id FROM leads ORDER BY id').all();
    assert.equal(rows.length, 2);
    assert.equal(rows[0].submission_id, 'legacy-key');
    assert.equal(rows[1].submission_id, null);
    assert.deepEqual(migrate(db), []);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
