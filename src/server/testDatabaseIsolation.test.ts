import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { hashDirectory, repositoryDatabaseDirectory } = require('../../scripts/test-database-guard.cjs') as {
  hashDirectory: (directory: string) => string;
  repositoryDatabaseDirectory: string;
};

test('test environment isolates databases and repository database hash stays unchanged', () => {
  assert.ok(process.env.DATABASE_FILE);
  assert.ok(process.env.DATA_DIR);
  assert.ok(process.env.FINANCE_DATABASE_FILE);
  assert.ok(path.resolve(process.env.DATABASE_FILE).startsWith(path.resolve(os.tmpdir())));
  assert.ok(path.resolve(process.env.DATA_DIR).startsWith(path.resolve(os.tmpdir())));
  assert.equal(hashDirectory(repositoryDatabaseDirectory), process.env.MONPILOT_TEST_DATABASE_HASH);
});

test('database hash changes when a file is created in a snapshot directory', (context) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'monpilot-database-hash-'));
  context.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const before = hashDirectory(directory);

  fs.writeFileSync(path.join(directory, 'unexpected.json'), '{"changed":true}', 'utf8');

  assert.notEqual(hashDirectory(directory), before);
});
