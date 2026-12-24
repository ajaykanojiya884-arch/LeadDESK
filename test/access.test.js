import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

function addLead(db, name, team, ownerId = null) {
  return Number(
    db
      .prepare('INSERT INTO leads (name, email, message, team, owner_id) VALUES (?, ?, ?, ?, ?)')
      .run(name, `${name.toLowerCase().replaceAll(' ', '.')}@test.example`, 'Hello', team, ownerId)
      .lastInsertRowid,
  );
}

test('managers and members are scoped to their team for list, detail, and note writes', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());
  addUser(t.db, { id: 1, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'accounts' });
  addUser(t.db, { id: 3, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 4, role: 'member', team: 'sales' });
  addUser(t.db, { id: 5, role: 'member', team: 'accounts' });
  const salesLead = addLead(t.db, 'Sales Lead', 'sales', 4);
  const accountsLead = addLead(t.db, 'Accounts Lead', 'accounts', 5);
  addLead(t.db, 'Unassigned sales', 'sales');
  addLead(t.db, 'Other owner sales', 'sales', 1);

  const salesList = await t.request('/api/leads', { userId: 1 });
  const accountsList = await t.request('/api/leads', { userId: 2 });
  const adminList = await t.request('/api/leads', { userId: 3 });
  const salesMemberList = await t.request('/api/leads', { userId: 4 });
  const accountsMemberList = await t.request('/api/leads', { userId: 5 });
  assert.deepEqual(salesList.body.map((lead) => lead.name).sort(), ['Other owner sales', 'Sales Lead', 'Unassigned sales']);
  assert.deepEqual(accountsList.body.map((lead) => lead.name), ['Accounts Lead']);
  assert.equal(adminList.body.length, 4);
  assert.deepEqual(salesMemberList.body.map((lead) => lead.name).sort(), ['Sales Lead', 'Unassigned sales']);
  assert.deepEqual(accountsMemberList.body.map((lead) => lead.name), ['Accounts Lead']);

  assert.equal((await t.request(`/api/leads/${salesLead}`, { userId: 1 })).status, 200);
  assert.equal((await t.request(`/api/leads/${accountsLead}`, { userId: 1 })).status, 404);
  assert.equal((await t.request(`/api/leads/${accountsLead}`, { userId: 3 })).status, 200);
  assert.equal(
    (await t.request(`/api/leads/${accountsLead}/notes`, { method: 'POST', body: { text: 'Not allowed' }, userId: 1 }))
      .status,
    404,
  );
  assert.equal(
    (await t.request(`/api/leads/${salesLead}/notes`, { method: 'POST', body: { text: 'Allowed' }, userId: 1 }))
      .status,
    201,
  );
  assert.deepEqual((await t.request('/api/leads?team=accounts', { userId: 1 })).body, []);
});

test('lead endpoints require authentication without leaking protected records', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());
  const leadId = addLead(t.db, 'Private Lead', 'accounts');

  assert.equal((await t.request('/api/leads')).status, 401);
  assert.equal((await t.request(`/api/leads/${leadId}`)).status, 401);
  assert.equal(
    (await t.request(`/api/leads/${leadId}/notes`, { method: 'POST', body: { text: 'No auth' } })).status,
    401,
  );
});

test('invalid user roles are denied and admins retain cross-team access', async (context) => {
  const t = await startTestServer();
  context.after(() => t.close());
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  const leadId = addLead(t.db, 'Accounts Lead', 'accounts');

  t.db.exec('PRAGMA ignore_check_constraints = ON');
  t.db
    .prepare('INSERT INTO users (id, name, email, role, team) VALUES (?, ?, ?, ?, ?)')
    .run(2, 'Invalid Role', 'invalid@test.example', 'sales_manager', 'sales');
  t.db.exec('PRAGMA ignore_check_constraints = OFF');

  assert.equal((await t.request('/api/leads', { userId: 2 })).status, 403);
  assert.equal((await t.request(`/api/leads/${leadId}`, { userId: 2 })).status, 403);
  assert.equal((await t.request(`/api/leads/${leadId}`, { userId: 1 })).status, 200);
});
