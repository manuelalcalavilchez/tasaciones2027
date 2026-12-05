import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const schema = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');

test('startup schema does not drop, truncate or delete existing application data', () => {
  assert.doesNotMatch(schema, /^\s*DROP\s+TABLE\b/im);
  assert.doesNotMatch(schema, /^\s*TRUNCATE\b/im);
  assert.doesNotMatch(schema, /^\s*DELETE\s+FROM\b/im);
});

[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]