import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

test('every serverless API entry resolves and exports a handler', async () => {
  const root = fileURLToPath(new URL('../api/', import.meta.url));
  const files = await readdir(root, { recursive: true });
  for (const file of files.filter((name) => name.endsWith('.js'))) {
    const route = await import(pathToFileURL(join(root, file)).href);
    assert.equal(typeof route.default, 'function', file);
  }
});

test('SQL migrations use unique version numbers and names the loader can discover', async () => {
  const directory = new URL('../backend/src/database/migrations/', import.meta.url);
  const files = (await readdir(directory)).filter((name) => /\.sql$/i.test(name));
  assert.ok(files.length > 0);
  const versions = new Set();
  for (const file of files) {
    assert.match(file, /^\d{3}_[a-z0-9_]+\.sql$/);
    const version = file.slice(0, 3);
    assert.ok(!versions.has(version), 'Duplicate migration version in ' + file);
    versions.add(version);
  }
});
