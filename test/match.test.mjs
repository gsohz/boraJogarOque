import test from 'node:test';
import assert from 'node:assert/strict';
import { playable, wished, controllerCheck, isOnline, stylesOf } from '../public/match.js';

const game = (id, cats, free = false) => ({ id, name: id, game: true, free, cats });
const games = Object.fromEntries([
  game('online', [1, 38]), game('sofa', [1, 9, 24, 39, 44]), game('solo', [2]), game('gratis', [1, 27], true),
].map((g) => [g.id, g]));
const person = (name, controllers, libs) => ({
  name, controllers, libs: Object.fromEntries(Object.entries(libs).map(([s, ids]) => [s, { ids }])),
});
const ids = (list) => list.map((e) => e.game.id).sort();

test('online exige que todos tenham, menos se for grátis', () => {
  const a = person('A', 1, { steam: ['online', 'gratis', 'solo'] });
  assert.deepEqual(ids(playable([a, person('B', 0, { steam: ['online'] })], games).online), ['gratis', 'online']);
  assert.deepEqual(ids(playable([a, person('B', 0, {})], games).online), ['gratis']);
});
test('falta comprar mostra só o jogo online pago, à venda, que alguém ainda não tem', () => {
  const g = { ...games, online: { ...games.online, price: 2000 }, sumiu: game('sumiu', [1, 38]) };
  const a = person('A', 1, { steam: ['online', 'sumiu', 'gratis', 'solo'] });
  assert.deepEqual(ids(playable([a, person('B', 0, {})], g).buy), ['online']);
  assert.deepEqual(ids(playable([a, person('B', 0, { steam: ['online'] })], g).buy), []);
});
test('remote play só precisa de um dono, na Steam', () => {
  const b = person('B', 0, {});
  assert.deepEqual(ids(playable([person('A', 1, { steam: ['sofa'] }), b], games).remote), ['sofa']);
  const epic = playable([person('A', 1, { epic: ['sofa'] }), b], games);
  assert.deepEqual(ids(epic.remote), []);
  assert.deepEqual(ids(epic.sofa), ['sofa']);
});
test('avisa quando as lojas são diferentes', () => {
  const a = person('A', 0, { steam: ['online'] });
  assert.equal(playable([a, person('B', 0, { epic: ['online'] })], games).online[0].differentStores, true);
  assert.equal(playable([a, person('B', 0, { epic: ['online'], steam: ['online'] })], games).online[0].differentStores, false);
});
test('crossplay entre lojas só vale se cobrir a loja de todos', () => {
  const g = { online: { ...games.online, crossStores: ['steam', 'epic'] } };
  const a = person('A', 0, { steam: ['online'] });
  assert.equal(playable([a, person('B', 0, { epic: ['online'] })], g).online[0].crossOk, true);
  assert.equal(playable([a, person('B', 0, { gog: ['online'] })], g).online[0].crossOk, false);
});
test('só uma pessoa fica no teclado', () => {
  const p = (n) => person('P', n, {});
  assert.equal(controllerCheck([p(0), p(0)], false).ok, false);
  assert.equal(controllerCheck([p(1), p(0)], false).ok, true);
  // Dois controles na casa de um não ajudam os outros à distância, mas ajudam no sofá.
  assert.equal(controllerCheck([p(2), p(0), p(0)], false).ok, false);
  assert.equal(controllerCheck([p(2), p(0), p(0)], true).ok, true);
});
test('multiplayer local não conta como online', () => {
  assert.equal(isOnline(games.sofa), false);
});
test('estilos saem na ordem da Steam, sem repetir', () => {
  assert.deepEqual(stylesOf({ tags: [1667, 1663, 1774, 999999] }), ['Terror', 'Tiro']);
  assert.deepEqual(stylesOf({}), []);
});
test('uma pessoa sozinha não gera lista', () => {
  assert.deepEqual(playable([person('A', 1, { steam: ['online'] })], games).online, []);
});

test('desejados juntam quem quer cada jogo, só da turma marcada', () => {
  const [a, b] = ['A', 'B'].map((id) => ({ id, ...person(id, 0, {}) }));
  const list = wished([a, b], { A: ['online', 'solo'], B: ['online', 'sumiu'], C: ['sofa'] }, games);
  assert.deepEqual(list.map((e) => [e.game.id, e.wanted.map((p) => p.id).join('')]), [['online', 'AB'], ['solo', 'A']]);
  assert.deepEqual(wished([a], { A: null }, games), []);
});
