import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestWindow } from '../server/lib/digest.js';
import { startTestServer } from './helpers.js';

test('digest window covers the previous IST calendar day with UTC boundaries', () => {
  const { ymd, start, end } = digestWindow(new Date('2025-06-02T03:30:00.000Z'));

  assert.equal(ymd, '2025-06-01');
  assert.equal(start.toISOString(), '2025-05-31T18:30:00.000Z');
  assert.equal(end.toISOString(), '2025-06-01T18:30:00.000Z');
});

test('digest includes late-night leads and excludes leads at the next IST midnight', async () => {
  const t = await startTestServer({ clock: () => new Date('2025-06-02T03:30:00.000Z') });
  const insertLead = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  for (const [name, createdAt] of [
    ['Before day', '2025-05-31T18:29:59.999Z'],
    ['Start of day', '2025-05-31T18:30:00.000Z'],
    ['Late night', '2025-06-01T18:29:59.999Z'],
    ['Next day', '2025-06-01T18:30:00.000Z'],
  ]) {
    insertLead.run(name, `${name.replaceAll(' ', '.')}@test.example`, 'Hello', 'sales', createdAt);
  }

  const response = await t.request('/api/internal/digest', { method: 'POST' });

  assert.equal(response.status, 200);
  assert.equal(response.body.date, '2025-06-01');
  assert.deepEqual(response.body.leads.map((lead) => lead.name), ['Start of day', 'Late night']);
  await t.close();
});

test('digest date follows IST midnight across a UTC date boundary', () => {
  assert.equal(digestWindow(new Date('2025-06-01T18:29:59.999Z')).ymd, '2025-05-31');
  assert.equal(digestWindow(new Date('2025-06-01T18:30:00.000Z')).ymd, '2025-06-01');
});
