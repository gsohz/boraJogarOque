import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'limites-'));
const file = path.join(dir, 'limites.json');
process.env.LIMITS_FILE = file;
const { readLimits, writeLimit } = await import('../lib/limits.mjs');
test.after(() => fs.rm(dir, { recursive: true }));

test('limite: grava, lê, troca e apaga, mesmo com vários ao mesmo tempo', async () => {
  assert.deepEqual(await readLimits(), {});
  await Promise.all([writeLimit('2', { nome: 'B', online: 8 }), writeLimit('1', { nome: 'A', online: 4, sofa: 2 })]);
  assert.deepEqual(await readLimits(), { 1: { nome: 'A', online: 4, sofa: 2 }, 2: { nome: 'B', online: 8 } });
  await writeLimit('1', { nome: 'A', online: null, sofa: null });
  assert.deepEqual(await readLimits(), { 2: { nome: 'B', online: 8 } });
});

test('limite: ignora número sem sentido e não apaga arquivo com erro', async () => {
  await fs.writeFile(file, '{"1":{"nome":"A","online":"8"},"2":{"nome":"B","online":1},"3":null,"4":{"nome":"D","sofa":4}}');
  assert.deepEqual(await readLimits(), { 4: { nome: 'D', sofa: 4 } });
  await fs.writeFile(file, '{"1":');
  await assert.rejects(writeLimit('1', { nome: 'A', online: 4 }), /limites\.json/);
  assert.equal(await fs.readFile(file, 'utf8'), '{"1":');
});
