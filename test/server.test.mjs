import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const PORT = 43210 + (process.pid % 1000);
const HOME = `http://localhost:${PORT}`;

// http.request, e não fetch: o fetch corrige o endereço e não deixa mudar estes cabeçalhos.
const ask = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: PORT, path, method, headers: { Host: `localhost:${PORT}`, ...headers } }, (res) => {
    res.resume();
    res.on('end', () => resolve(res));
  });
  req.on('error', reject);
  req.end(body);
});
const post = (headers, body = 'null') => ask('/api/key', { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers } });

// Só pedidos que o servidor recusa antes de gravar: ele usa a pasta data/ de verdade.
test('servidor recusa pedido estranho e continua de pé', async (t) => {
  const server = spawn(process.execPath, [fileURLToPath(new URL('../server.mjs', import.meta.url))],
    { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => server.kill());
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => assert.fail('o servidor não abriu'))]);

  assert.equal((await ask('//')).statusCode, 404);
  assert.equal((await ask('/../server.mjs')).statusCode, 404);
  assert.equal((await post({ Origin: 'http://evil.example' })).statusCode, 403);
  assert.equal((await ask('/api/hot', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).statusCode, 403);
  assert.equal((await post({ Origin: HOME, 'Sec-Fetch-Site': 'same-origin' })).statusCode, 400);

  // Um link em outro site ainda abre a página.
  const page = await ask('/', { headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(page.statusCode, 200);
  assert.equal(page.headers['x-frame-options'], 'DENY');
  assert.match(page.headers['content-security-policy'], /frame-ancestors 'none'/);
});
