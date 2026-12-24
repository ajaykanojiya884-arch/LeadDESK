import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate, openDb } from '../server/db.js';

test('notes migration backfills legacy body values and preserves existing content', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lead-desk-migration-'));
  const migrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'migrations');
  const legacyMigrations = join(directory, 'legacy');
  const contentMigration = join(directory, 'content');
  mkdirSync(legacyMigrations);
  mkdirSync(contentMigration);
  for (const name of ['001_init.sql', '002_notes.sql']) {
    copyFileSync(join(migrationsDirectory, name), join(legacyMigrations, name));
  }
  copyFileSync(
    join(migrationsDirectory, '003_notes_content.sql'),
    join(contentMigration, '003_notes_content.sql'),
  );

  const db = openDb(':memory:');
  try {
    migrate(db, legacyMigrations);
    db.prepare('INSERT INTO users (id, name, email, role, team) VALUES (1, ?, ?, ?, ?)').run(
      'Legacy Author',
      'author@test.example',
      'admin',
      'sales',
    );
    const leadId = Number(
      db
        .prepare('INSERT INTO leads (name, email, message, team) VALUES (?, ?, ?, ?)')
        .run('Legacy Lead', 'lead@test.example', 'Hello', 'sales').lastInsertRowid,
    );
    const insertNote = db.prepare('INSERT INTO notes (lead_id, author_id, body) VALUES (?, 1, ?)');
    const legacyNote = Number(insertNote.run(leadId, 'Legacy body').lastInsertRowid);
    const emptyNote = Number(insertNote.run(leadId, '').lastInsertRowid);
    const formattedNote = Number(insertNote.run(leadId, 'Original body').lastInsertRowid);

    migrate(db, contentMigration);
    db.prepare('UPDATE notes SET content = ? WHERE id = ?').run('Existing formatted content', formattedNote);

    assert.deepEqual(
      migrate(db).sort(),
      [
        '004_lead_list_indexes.sql',
        '005_preserve_note_content.sql',
        '006_submission_idempotency.sql',
      ].sort(),
    );
    const notes = db.prepare('SELECT id, body, content FROM notes ORDER BY id').all();
    assert.deepEqual(
      notes.map((note) => [note.id, note.body, note.content]),
      [
        [legacyNote, 'Legacy body', 'Legacy body'],
        [emptyNote, '', ''],
        [formattedNote, 'Original body', 'Existing formatted content'],
      ],
    );
    assert.deepEqual(migrate(db), []);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
