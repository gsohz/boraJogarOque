import test from 'node:test';
import assert from 'node:assert/strict';
import { epicCode, epicLibrary } from '../lib/stores.mjs';

const CODE = 'a'.repeat(32);
const reply = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status });
const record = (id, more = {}) => ({ namespace: 'n', catalogItemId: id, appName: `app-${id}`, sandboxType: 'PUBLIC', ...more });

/** Troca a Epic por uma de mentira e anota os pedidos. */
function fakeEpic(t, { libraryFails = false } = {}) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    url = new URL(url);
    assert.equal(options.headers['User-Agent'], 'jogos-amigos'); // sem isto a Epic de verdade responde 403
    calls.push(`${options.method ?? 'GET'} ${url.pathname}`);
    if (url.pathname.endsWith('/token')) {
      if (options.body.get('code') !== CODE) return reply({ errorCode: 'errors.com.epicgames.account.oauth.authorization_code_not_found' }, 400);
      return reply({ access_token: 'segredo', displayName: 'Ana' });
    }
    assert.equal(options.headers.Authorization, 'Bearer segredo');
    if (options.method === 'DELETE') return reply(null, 204);
    if (url.pathname.endsWith('/items') && !url.pathname.includes('bulk')) {
      if (libraryFails) return reply({}, 500);
      return url.searchParams.get('cursor') === 'p2'
        ? reply({ records: [record('dlc'), record('falha'), record('motor', { namespace: 'ue' }), record('beta', { sandboxType: 'PRIVATE' })], responseMetadata: {} })
        : reply({ records: [record('jogo'), record('jogo')], responseMetadata: { nextCursor: 'p2' } });
    }
    const id = url.searchParams.get('id');
    if (id === 'falha') return reply({}, 500);
    return reply({ [id]: id === 'dlc' ? { title: 'Extra', mainGameItem: { id: 'jogo' } } : { title: 'Rocket League', categories: [{ path: 'games' }] } });
  });
  return calls;
}
const kill = 'DELETE /account/api/oauth/sessions/kill/segredo';

test('acha o código sozinho ou no texto inteiro da Epic', () => {
  assert.equal(epicCode(` ${CODE}\n`), CODE);
  assert.equal(epicCode(JSON.stringify({ redirectUrl: `https://localhost/?code=${CODE}`, authorizationCode: CODE, sid: null })), CODE);
  assert.equal(epicCode('{"authorizationCode":null}'), null);
});
test('lê todas as páginas, tira o que não é jogo e encerra o login', async (t) => {
  const calls = fakeEpic(t);
  assert.deepEqual(await epicLibrary(CODE), { account: 'Ana', titles: ['Rocket League'], failed: 1, signedOut: true });
  assert.equal(calls.at(-1), kill);
});
test('encerra o login mesmo se a biblioteca falhar', async (t) => {
  const calls = fakeEpic(t, { libraryFails: true });
  await assert.rejects(epicLibrary(CODE));
  assert.equal(calls.at(-1), kill);
});
test('código vencido explica o que fazer', async (t) => {
  fakeEpic(t);
  await assert.rejects(epicLibrary('b'.repeat(32)), /venceu ou já foi usado/);
});
