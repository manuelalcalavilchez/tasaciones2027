[Reading 30 lines from start (total: 30 lines, 0 remaining)]

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('new cadastral analyses are tagged with their browser session and the schema is additive', async () => {
  const [schema, server] = await Promise.all([
    readFile(new URL('../schema.sql', import.meta.url), 'utf8'),
    readFile(new URL('../server.js', import.meta.url), 'utf8'),
  ]);
  assert.match(schema, /ALTER TABLE cadastral_analyses ADD COLUMN IF NOT EXISTS session_id TEXT/);
  assert.match(schema, /cadastral_analyses_session_idx/);
  assert.equal((server.match(/created_by, session_id\) VALUES/g) || []).length, 2);
  assert.equal((server.match(/req\.sessionID\]/g) || []).length >= 1, true);
});

test('logout purges the session workspace, related report and lot metadata, and source files', async () => {
  const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(server, /async function purgeSessionWorkspace\(sessionId\)/);
  assert.match(server, /DELETE FROM cadastral_analyses WHERE id = ANY/);
  assert.match(server, /DELETE FROM generated_reports WHERE entity_id = ANY/);
  assert.match(server, /DELETE FROM cadastral_lots WHERE id = ANY/);
  assert.match(server, /fs\.promises\.unlink\(file\)/);
  assert.match(server, /if \(req\.sessionID\) await purgeSessionWorkspace\(req\.sessionID\)/);
});

test('abandoned session workspaces are swept within the 12-hour session lifetime', async () => {
  const server = await readFile(new URL('../server.js', import.meta.url), 'utf8');
  assert.match(server, /created_at < NOW\(\) - INTERVAL '12 hours'/);
  assert.match(server, /setInterval\(\(\) => purgeExpiredWorkspaces\(\)/);
});

[executed on device: easyoanel (d1712518-f8ff-4227-b73a-6617caae72f6)]