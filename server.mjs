// Servidor local, sem dependências. Rode com: node server.mjs
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as steam from './lib/steam.mjs';
import * as stores from './lib/stores.mjs';
import { load, save } from './lib/db.mjs';
import { readLimits, writeLimit, MAX } from './lib/limits.mjs';
import { pool } from './lib/net.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4321;
const STORES = ['steam', 'gog', 'epic', 'outra'];
const HOUR = 3600_000;

const config = await load('config', { steamKey: '' });
// A chave escrita no .env vale mais que a salva pela tela.
try { process.loadEnvFile(path.join(ROOT, '.env')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
if (process.env.STEAM_API_KEY?.trim()) config.steamKey = process.env.STEAM_API_KEY.trim();
const people = await load('people', []);
let freeCache = null;
let hotCache = null;
const wishCache = new Map(); // steamId -> { at, ids }

class UserError extends Error {}
const fail = (msg) => { throw new UserError(msg); };
const findPerson = (id) => people.find((p) => p.id === id) ?? fail('Pessoa não encontrada.');
const savePeople = () => save('people', people);

function mergeLib(person, store, ids, unmatched = []) {
  const old = person.libs[store] ?? { ids: [], unmatched: [] };
  person.libs[store] = {
    ids: [...new Set([...old.ids, ...ids])],
    unmatched: [...new Set([...old.unmatched, ...unmatched])],
  };
}

async function syncSteam(person) {
  const ids = await steam.ownedGames(config.steamKey, person.steamId);
  person.steamPrivate = ids === null;
  // Perfil fechado depois de já ter sido lido: mantém a última lista conhecida.
  if (ids) person.libs.steam = { ids, unmatched: [] };
  person.updatedAt = Date.now();
}

/** Desejados na Steam, guardados por 10 minutos. Devolve null se a Steam não respondeu. */
async function wishesOf({ steamId }) {
  const old = wishCache.get(steamId);
  if (old && Date.now() - old.at < HOUR / 6) return old.ids;
  try {
    const ids = await steam.wishlist(steamId);
    wishCache.set(steamId, { at: Date.now(), ids });
    return ids;
  } catch { return old?.ids ?? null; }
}

async function syncGog(person) {
  const titles = await stores.gogTitles(person.gogUser);
  const { ids, unmatched } = await steam.matchTitles(titles);
  mergeLib(person, 'gog', ids, unmatched);
  return titles.length;
}

async function addSteamPerson(steamId) {
  if (people.some((p) => p.steamId === steamId)) fail('Essa conta da Steam já está na lista.');
  const [profile] = await steam.profiles(config.steamKey, [steamId]);
  if (!profile) fail('A Steam não achou esse perfil.');
  const person = {
    id: randomUUID(), name: profile.name, avatar: profile.avatar, steamId,
    gogUser: '', controllers: 0, libs: {}, steamPrivate: false,
  };
  await syncSteam(person);
  people.push(person);
}

const routes = {
  'GET /api/state': async () => {
    const ids = new Set(people.flatMap((p) => Object.values(p.libs).flatMap((l) => l.ids)));
    return { hasKey: !!config.steamKey, people, games: await steam.gameInfo([...ids]), limits: await readLimits() };
  },
  'POST /api/key': async ({ key }) => {
    key = String(key ?? '').trim();
    if (!/^[0-9a-f]{32}$/i.test(key)) fail('A chave tem 32 letras e números. Confira se copiou inteira.');
    await steam.checkKey(key);
    config.steamKey = key;
    await save('config', config);
  },
  'POST /api/people': async ({ steam: ref, name }) => {
    if (ref) await addSteamPerson(await steam.resolveId(config.steamKey, String(ref)));
    else {
      name = String(name ?? '').trim().slice(0, 40);
      if (!name) fail('Escreva um nome.');
      people.push({ id: randomUUID(), name, avatar: '', steamId: '', gogUser: '', controllers: 0, libs: {} });
    }
    await savePeople();
  },
  'POST /api/friends': async ({ id }) => {
    const list = await steam.friends(config.steamKey, findPerson(id).steamId);
    const known = new Set(people.map((p) => p.steamId));
    return { friends: list.filter((f) => !known.has(f.steamId)) };
  },
  'POST /api/controllers': async ({ id, controllers }) => {
    findPerson(id).controllers = Math.max(0, Math.min(8, Math.trunc(Number(controllers)) || 0));
    await savePeople();
  },
  'POST /api/limit': async ({ id, online, sofa }) => {
    id = String(id ?? '');
    if (!/^(\d{1,10}|x-[a-z]{1,20})$/.test(id)) fail('Jogo inválido.');
    for (const n of [online, sofa]) if (n != null && !(Number.isInteger(n) && n >= 2 && n <= MAX)) fail(`Escreva um número de 2 a ${MAX}.`);
    const game = (await steam.gameInfo([id]))[id];
    if (!game?.name) fail('Não achei esse jogo.');
    return { limits: await writeLimit(id, { nome: game.name, online, sofa }) };
  },
  'POST /api/remove': async ({ id }) => {
    people.splice(people.indexOf(findPerson(id)), 1);
    await savePeople();
  },
  'POST /api/sync': async ({ id }) => {
    const person = findPerson(id);
    wishCache.delete(person.steamId);
    if (person.steamId) await syncSteam(person);
    if (person.gogUser) await syncGog(person);
    await savePeople();
  },
  'POST /api/gog': async ({ id, user }) => {
    const person = findPerson(id);
    const previous = person.gogUser;
    person.gogUser = String(user ?? '').trim();
    if (!person.gogUser) fail('Escreva o nome de usuário da GOG.');
    try {
      const found = await syncGog(person);
      await savePeople();
      return { found };
    } catch (e) { person.gogUser = previous; throw e; }
  },
  'POST /api/titles': async ({ id, store, text }) => {
    const person = findPerson(id);
    if (!STORES.includes(store) || store === 'steam') fail('Loja inválida.');
    const titles = [...new Set(String(text ?? '').split(/\r?\n/).map((t) => t.trim()).filter(Boolean))];
    if (!titles.length) fail('Escreva pelo menos um jogo.');
    if (titles.length > 1000) fail('Mande no máximo 1000 jogos por vez.');
    const { ids, unmatched } = await steam.matchTitles(titles);
    mergeLib(person, store, ids);
    await savePeople();
    return { found: ids.length, unmatched };
  },
  'GET /api/epic-local': async () => ({ titles: await stores.epicInstalled() }),
  'POST /api/epic-library': ({ code }) => stores.epicLibrary(code),
  'GET /api/wishes': async () => {
    const owners = people.filter((p) => p.steamId);
    const found = await pool(owners, 4, wishesOf);
    if (owners.length && found.every((ids) => ids === null)) fail('A Steam não respondeu agora. Tente de novo daqui a pouco.');
    return {
      wishes: Object.fromEntries(owners.map((p, i) => [p.id, found[i]])),
      games: await steam.gameInfo(found.flatMap((ids) => ids ?? []), 3 * HOUR),
    };
  },
  'GET /api/hot': async () => {
    if (!hotCache || Date.now() - hotCache.at > 3 * HOUR) hotCache = { at: Date.now(), games: await steam.hotGames() };
    return hotCache;
  },
  'GET /api/free': async () => {
    if (!freeCache || Date.now() - freeCache.at > 3 * HOUR) {
      const [games, epic] = await Promise.all([
        steam.freeGames(),
        stores.epicFree().catch(() => null),
      ]);
      if (epic) {
        const { byTitle } = await steam.matchTitles(epic.map((g) => g.name));
        const info = await steam.gameInfo(Object.values(byTitle));
        for (const g of epic) g.cats = info[byTitle[g.name]]?.cats ?? null;
      }
      freeCache = { at: Date.now(), games, epic: epic ?? [], epicFailed: !epic };
    }
    return freeCache;
  },
};

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
// Outro site não pode embutir esta tela, e a tela só roda os próprios arquivos (as capas vêm das lojas).
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' https: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

/** O pedido partiu desta página? Os navegadores informam a origem; sem ela, não é outro site. */
function fromHere({ headers }) {
  if (headers.origin && headers.origin !== `http://${headers.host}`) return false;
  return ['same-origin', 'none', undefined].includes(headers['sec-fetch-site']);
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 500_000) fail('Texto grande demais.');
  }
  let body;
  try { body = JSON.parse(raw || '{}'); } catch { fail('Pedido inválido.'); }
  return body && typeof body === 'object' ? body : fail('Pedido inválido.');
}

const server = http.createServer(async (req, res) => {
  const send = (status, body, type = 'application/json') => {
    res.writeHead(status, { ...HEADERS, 'Content-Type': `${type}; charset=utf-8` });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };
  // Só aceita pedidos desta própria página: outros sites abertos no navegador ficam de fora.
  if (!HOSTS.has(req.headers.host)) return send(403, { error: 'Endereço não permitido.' });
  if (req.method === 'POST' && !req.headers['content-type']?.startsWith('application/json'))
    return send(415, { error: 'Pedido inválido.' });

  // Sem new URL(): um endereço malformado, como "//", derrubaria o programa.
  const pathname = req.url.split('?')[0];
  if (pathname.startsWith('/api/') && !fromHere(req)) return send(403, { error: 'Pedido de outro site.' });
  const route = routes[`${req.method} ${pathname}`];
  try {
    if (route) return send(200, (await route(req.method === 'POST' ? await readBody(req) : {})) ?? { ok: true });
    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (req.method !== 'GET' || !/^[\w-]+\.(html|js|css)$/.test(name)) return send(404, { error: 'Não encontrado.' });
    send(200, await fs.readFile(path.join(ROOT, 'public', name)), MIME[path.extname(name)]);
  } catch (e) {
    if (e.code === 'ENOENT') return send(404, { error: 'Não encontrado.' });
    const known = e instanceof UserError || e.friendly;
    if (!known) console.error(e);
    send(known ? 400 : 500, { error: known ? e.message : 'Deu erro ao falar com a loja. Tente de novo daqui a pouco.' });
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`Pronto! Abra http://localhost:${PORT}`));
