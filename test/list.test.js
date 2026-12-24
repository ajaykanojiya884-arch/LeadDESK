import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('lead list paginates, sorts, and includes owner and note data', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'member', team: 'sales' });
  const insertLead = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const alpha = insertLead.run('Alpha', 'alpha@test.example', 'First', 'sales', 2, '2025-06-01T00:00:00.000Z');
  insertLead.run('Beta', 'beta@test.example', 'Billing', 'accounts', null, '2025-06-03T00:00:00.000Z');
  insertLead.run('Gamma', 'gamma@test.example', 'Third', 'sales', null, '2025-06-02T00:00:00.000Z');
  t.db.prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)').run(
    Number(alpha.lastInsertRowid),
    1,
    'Follow-up',
    'Follow-up',
  );

  const firstPage = await t.request('/api/leads?limit=2&offset=0&sort=created_at&order=desc', { userId: 1 });
  assert.equal(firstPage.status, 200);
  assert.deepEqual(firstPage.body.map((lead) => lead.name), ['Beta', 'Gamma']);

  const secondPage = await t.request('/api/leads?limit=2&offset=2&sort=created_at&order=desc', { userId: 1 });
  assert.deepEqual(secondPage.body.map((lead) => lead.name), ['Alpha']);
  assert.equal(secondPage.body[0].owner_name, 'User 2');
  assert.equal(secondPage.body[0].notes_count, 1);

  const filtered = await t.request('/api/leads?team=accounts&search=Billing&sort=name&order=asc', { userId: 1 });
  assert.deepEqual(filtered.body.map((lead) => lead.name), ['Beta']);
});

test('lead list rejects invalid pagination and sorting parameters', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

  const invalidSort = await t.request('/api/leads?sort=message;DROP%20TABLE%20leads', { userId: 1 });
  const invalidOffset = await t.request('/api/leads?offset=-1', { userId: 1 });

  assert.equal(invalidSort.status, 400);
  assert.equal(invalidOffset.status, 400);
  assert.equal(t.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'leads'").get().name, 'leads');
});

test('lead list can use indexes for team filtering and chronological ordering', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());
  const plan = t.db
    .prepare(
      `EXPLAIN QUERY PLAN
       SELECT leads.id, users.name, COUNT(notes.id)
       FROM leads
       LEFT JOIN users ON users.id = leads.owner_id
       LEFT JOIN notes ON notes.lead_id = leads.id
       WHERE leads.team = ?
       GROUP BY leads.id
       ORDER BY leads.created_at DESC, leads.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all('sales', 50, 0);

  const details = plan.map((step) => step.detail).join(' ');
  assert.match(details, /idx_leads_team_created_at_id/);
  assert.match(details, /idx_notes_lead_id/);
});
