// Database upgrades from older schema versions. Run: node tests/server-migrations.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db.mjs';

let failed = 0;
function test(name, fn) {
  try { fn(); console.log(`ok   ${name}`); }
  catch (err) { failed += 1; console.error(`FAIL ${name}\n  ${err.stack || err.message}`); }
}

function columns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((col) => col.name);
}

test('a database already at version 17 gains the rating note and the profile columns', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-mig-'));
  const file = path.join(dir, 'a.sqlite');
  const fresh = openDatabase(file);
  fresh.exec('ALTER TABLE live_games DROP COLUMN rating_note');
  fresh.exec('PRAGMA user_version = 17');
  fresh.close();
  const db = openDatabase(file);
  assert.ok(columns(db, 'live_games').includes('rating_note'));
  assert.ok(columns(db, 'live_games').includes('focus_json'));
  assert.ok(columns(db, 'users').includes('country'));
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 18);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('existing duplicate emails do not stop the database from opening', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-mig-'));
  const file = path.join(dir, 'dup.sqlite');
  const first = openDatabase(file);
  const insert = first.prepare('INSERT INTO users (id, username, username_fold, password_hash, created_at, email, email_verified) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insert.run('dup-a', 'Dup_A', 'dup_a', 'x', 1, 'shared@example.com', 1);
  insert.run('dup-b', 'Dup_B', 'dup_b', 'x', 1, 'Shared@Example.com', 0);
  first.close();
  const again = openDatabase(file);
  const emails = again.prepare('SELECT email FROM users ORDER BY username').all().map((row) => row.email);
  assert.deepEqual(emails, ['shared@example.com', 'Shared@Example.com']);
  assert.equal(again.prepare('PRAGMA user_version').get().user_version, 18);
  again.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a new database starts at the newest version with every column', () => {
  const db = openDatabase(':memory:');
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 18);
  for (const name of ['rating_note', 'focus_json']) assert.ok(columns(db, 'live_games').includes(name));
  for (const name of ['blocks', 'reports', 'focus_signals']) {
    assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(name));
  }
  db.close();
});

if (failed) process.exit(1);
