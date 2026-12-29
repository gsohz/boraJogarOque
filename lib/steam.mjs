import { load, save } from './db.mjs';
import { getJson, friendly, pool, chunk } from './net.mjs';
import { EXTRAS, MOVED, CROSS_STORES } from './extras.mjs';

const API = 'https://api.steampowered.com';
// Trocável só para testar sem uma chave de verdade.
const USER_API = process.env.STEAM_USER_API || API;
const STORE = 'https://store.steampowered.com';
const CDN = 'https://shared.fastly.steamstatic.com/store_item_assets/';
const WEEK = 7 * 24 * 3600_000;
const ID_BASE = 76561197960265728n;

const catalog = await load('catalog', {});
const titleMap = await load('titles', {});

// ---------- contas (precisa da chave) ----------

async function userApi(key, method, params) {
  if (!key) throw friendly('Falta colocar a chave da Steam.');
  try {
    return await getJson(`${USER_API}/${method}/?${new URLSearchParams({ key, ...params })}`);
  } catch (e) {
    if (e.status === 401 && method.includes('GetFriendList'))
      throw friendly('A lista de amigos desse perfil está privada na Steam. Adicione cada amigo pelo link do perfil.');
    if (e.status === 401 || e.status === 403) throw friendly('A Steam recusou a chave. Confira se ela está certa.');
    throw e;
  }
}

export const checkKey = (key) => userApi(key, 'ISteamUser/GetPlayerSummaries/v2', { steamids: '76561197960287930' });

/** Aceita link do perfil, nome da URL, SteamID64 ou código de amigo. */
export async function resolveId(key, ref) {
  ref = ref.trim().replace(/[/?#]+$/, '');
  const url = ref.match(/steamcommunity\.com\/(id|profiles)\/([^/?#]+)/i);
  const value = url ? url[2] : ref;
  if (/^7656119\d{10}$/.test(value)) return value;
  if (!url && /^\d{5,10}$/.test(value)) return String(ID_BASE + BigInt(value));
  const { response } = await userApi(key, 'ISteamUser/ResolveVanityURL/v1', { vanityurl: value });
  if (response?.success !== 1)
    throw friendly('Não achei esse perfil. O nome que aparece no jogo não serve: cole o link do perfil ou o código de amigo.');
  return response.steamid;
}

export async function profiles(key, ids) {
  const parts = await pool(chunk(ids, 100), 3, (part) =>
    userApi(key, 'ISteamUser/GetPlayerSummaries/v2', { steamids: part.join() }));
  return parts.flatMap((p) => p.response.players)
    .map((p) => ({ steamId: p.steamid, name: p.personaname, avatar: p.avatarfull }));
}

export async function friends(key, steamId) {
  if (!steamId) throw friendly('Essa pessoa não tem conta da Steam ligada.');
  const data = await userApi(key, 'ISteamUser/GetFriendList/v1', { steamid: steamId, relationship: 'friend' });
  const list = await profiles(key, (data.friendslist?.friends ?? []).map((f) => f.steamid));
  return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Devolve os ids dos jogos, ou null se a biblioteca estiver privada. */
export async function ownedGames(key, steamId) {
  const { response } = await userApi(key, 'IPlayerService/GetOwnedGames/v1', {
    steamid: steamId, include_played_free_games: 1, include_appinfo: 0,
  });
  if (response?.game_count === undefined) return null;
  return (response.games ?? []).map((g) => String(g.appid));
}

/** Ids da lista de desejos. A Steam responde igual para lista vazia e lista privada: sem nenhum item. */
export async function wishlist(steamId) {
  const { response } = await getJson(`${API}/IWishlistService/GetWishlist/v1/?${new URLSearchParams({ steamid: steamId })}`);
  return (response?.items ?? []).map((i) => String(i.appid));
}

// ---------- catálogo (sem chave) ----------

function slim(item) {
  const c = item.categories ?? {};
  const a = item.assets;
  return {
    id: String(item.appid),
    name: item.name,
    game: item.type === 0,
    free: !!item.is_free,
    cats: [c.supported_player_categoryids, c.feature_categoryids, c.controller_categoryids].flatMap((x) => x ?? []),
    tags: (item.tags ?? []).slice(0, 10).map((t) => t.tagid), // estilos, do mais forte ao mais fraco
    img: a?.header ? CDN + a.asset_url_format.replace('${FILENAME}', a.header) : '',
    score: item.reviews?.summary_filtered?.percent_positive ?? null,
    reviews: item.reviews?.summary_filtered?.review_count ?? 0,
    price: Number(item.best_purchase_option?.final_price_in_cents ?? NaN),
    off: item.best_purchase_option?.discount_pct ?? 0,
    soon: !!item.release?.is_coming_soon,
    url: `${STORE}/app/${item.appid}`,
    at: Date.now(),
  };
}

/** Informações dos jogos por id. O cache vale uma semana, ou menos quando o preço importa. */
export async function gameInfo(ids, maxAge = WEEK) {
  const wanted = [...new Set(ids.map(String))];
  const missing = wanted.filter((id) => !EXTRAS[id] && !(catalog[id]?.off !== undefined && Date.now() - catalog[id].at < maxAge));
  if (missing.length) {
    await pool(chunk(missing, 100), 4, async (part) => {
      const input = {
        ids: part.map((appid) => ({ appid: Number(appid) })),
        context: { language: 'brazilian', country_code: 'BR' },
        data_request: { include_basic_info: true, include_categories: true, include_assets: true, include_reviews: true, include_release: true, include_tag_count: 10 },
      };
      const { response } = await getJson(
        `${API}/IStoreBrowseService/GetItems/v1/?${new URLSearchParams({ input_json: JSON.stringify(input) })}`);
      const found = new Set();
      for (const item of response.store_items ?? []) if (item.success === 1 && item.name) {
        catalog[item.appid] = slim(item);
        found.add(String(item.appid));
      }
      // Jogos retirados da loja: guarda que não há dados, para não perguntar toda vez.
      for (const id of part) if (!found.has(id)) catalog[id] = { id, name: '', game: false, cats: [], tags: [], off: 0, ...catalog[id], at: Date.now() };
    });
    await save('catalog', catalog);
  }
  return Object.fromEntries(wanted.map((id) => [id, EXTRAS[id] ?? {
    ...catalog[id], ...MOVED[id], crossStores: CROSS_STORES[id] ?? [],
  }]));
}

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f™®©]/g, '').toLowerCase()
  .replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const bare = (s) => norm(s)
  .replace(/ (game of the year|goty|definitive|deluxe|standard|complete|ultimate|gold|enhanced|special|digital)( edition)?$/, '');

async function matchTitle(title) {
  const key = norm(title);
  if (!key) return null;
  const extra = Object.values(EXTRAS).find((g) => norm(g.name) === key);
  if (extra) return extra.id;
  const moved = Object.entries(MOVED).find(([, g]) => norm(g.name) === key);
  if (moved) return moved[0];
  if (Object.hasOwn(titleMap, key)) return titleMap[key];
  const { items = [] } = await getJson(
    `${STORE}/api/storesearch/?${new URLSearchParams({ term: bare(title), l: 'english', cc: 'br' })}`);
  const apps = items.filter((i) => i.type === 'app');
  const hit = apps.find((i) => norm(i.name) === key) ?? apps.find((i) => bare(i.name) === bare(title));
  if (!hit) return null;
  return titleMap[key] = String(hit.id);
}

/** Acha na Steam jogos de outras lojas pelo título, para saber se são multiplayer. */
export async function matchTitles(titles) {
  const found = await pool(titles, 4, matchTitle);
  await save('titles', titleMap);
  const byTitle = {};
  titles.forEach((t, i) => { if (found[i]) byTitle[t] = found[i]; });
  return { byTitle, ids: [...new Set(Object.values(byTitle))], unmatched: titles.filter((_, i) => !found[i]) };
}

/** Em alta: os mais vendidos agora, na ordem da Steam (a tela separa os multiplayer), com o pico de jogadores de quem está entre os 100 mais jogados. */
export async function hotGames() {
  const [played, ...pages] = await Promise.all([
    getJson(`${API}/ISteamChartsService/GetMostPlayedGames/v1/`).catch(() => null),
    ...[0, 100, 200].map((start) => getJson(`${STORE}/search/results/?${new URLSearchParams({
      query: '', start, count: 100, filter: 'topsellers', category1: 998, infinite: 1, cc: 'br',
    })}`)),
  ]);
  const peaks = Object.fromEntries((played?.response?.ranks ?? []).map((r) => [r.appid, r.peak_in_game]));
  const ids = [...new Set(pages.flatMap((p) => [...p.results_html.matchAll(/data-ds-appid="(\d+)"/g)].map((m) => m[1])))];
  const info = await gameInfo(ids);
  return ids.map((id) => info[id]).filter((g) => g.game && (g.free || g.price > 0)).map((g) => ({ ...g, peak: peaks[g.id] ?? 0 }));
}

/** Multiplayer de graça e bem avaliados: online co-op (38), online PvP (36), Remote Play Together (44). */
export async function freeGames() {
  const pages = await pool([38, 36, 44], 3, (cat) => getJson(`${STORE}/search/results/?${new URLSearchParams({
    query: '', start: 0, count: 100, maxprice: 'free', category1: 998, category3: cat, infinite: 1, cc: 'br',
  })}`));
  const ids = pages.flatMap((p) => [...p.results_html.matchAll(/data-ds-appid="(\d+)"/g)].map((m) => m[1]));
  const info = Object.values(await gameInfo([...ids, ...Object.keys(MOVED)]))
    .filter((g) => MOVED[g.id] || (g.game && g.score >= 70 && g.reviews >= 500))
    .map((g) => ({ ...g, promo: !g.free }));
  return [...info, ...Object.values(EXTRAS).filter((g) => g.free)];
}
