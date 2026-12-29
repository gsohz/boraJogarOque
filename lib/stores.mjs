import fs from 'node:fs/promises';
import path from 'node:path';
import { getJson, friendly, pool } from './net.mjs';

// ---------- GOG: caminho não oficial, só funciona com perfil público ----------

export async function gogTitles(user) {
  const base = process.env.GOG_API || 'https://www.gog.com';
  const page = (n) => getJson(`${base}/u/${encodeURIComponent(user)}/games/stats?page=${n}`);
  let first;
  try { first = await page(1); } catch (e) {
    if (e.status === 404) throw friendly('A GOG não achou esse usuário.');
    if (e.status === 403) throw friendly('O perfil da GOG está privado. Deixe o perfil e os jogos públicos nas configurações de privacidade da GOG, ou cole a lista de jogos.');
    throw e;
  }
  if (!first?._embedded?.items) throw friendly('A GOG mudou o formato da lista. Por enquanto, cole a lista de jogos.');
  const rest = await pool(Array.from({ length: Math.max(0, (first.pages ?? 1) - 1) }, (_, i) => i + 2), 3, page);
  return [...new Set([first, ...rest].flatMap((p) => p._embedded.items.map((i) => i.game?.title)).filter(Boolean))];
}

// ---------- Epic ----------

/** Jogos da Epic instalados neste PC. */
export async function epicInstalled() {
  const dir = process.env.EPIC_MANIFESTS
    || path.join(process.env.ProgramData || 'C:/ProgramData', 'Epic/EpicGamesLauncher/Data/Manifests');
  let files;
  try { files = (await fs.readdir(dir)).filter((f) => f.endsWith('.item')); }
  catch { throw friendly('Não achei o launcher da Epic neste PC. Escreva os jogos na lista.'); }
  const items = await Promise.all(files.map(async (f) => {
    try { return JSON.parse(await fs.readFile(path.join(dir, f), 'utf8')); } catch { return null; }
  }));
  return [...new Set(items.filter((i) => i?.DisplayName && i.AppCategories?.includes('games')).map((i) => i.DisplayName))];
}

// Caminho não oficial: o mesmo do Legendary (github.com/legendary-gl/legendary).
// Estes dados identificam o launcher da Epic, não uma pessoa, e são públicos.
const EPIC_CLIENT = '34a02cf8f4414e29b15921876da36f9a:daafbccc737745039dffe53d94fc76cf';
// A Epic responde 403 à identificação padrão do Node, então o programa diz o próprio nome.
const EPIC_AGENT = { 'User-Agent': 'jogos-amigos' };
const EPIC_ACCOUNT = 'https://account-public-service-prod03.ol.epicgames.com/account/api/oauth';
const EPIC_LIBRARY = 'https://library-service.live.use1a.on.epicgames.com/library/api/public/items';
const EPIC_CATALOG = 'https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace';

/** Aceita só o código ou o texto inteiro que a Epic mostra. */
export function epicCode(text) {
  text = String(text ?? '').trim();
  return text.match(/"authorizationCode"\s*:\s*"([0-9a-f]{32})"/i)?.[1] ?? text.match(/^"?([0-9a-f]{32})"?$/i)?.[1] ?? null;
}

async function epicLogin(code) {
  const res = await fetch(`${EPIC_ACCOUNT}/token`, {
    method: 'POST',
    headers: { ...EPIC_AGENT, Authorization: `Basic ${Buffer.from(EPIC_CLIENT).toString('base64')}` },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, token_type: 'eg1' }),
    signal: AbortSignal.timeout(20_000),
  });
  const data = await res.json().catch(() => ({}));
  if (data.access_token) return data;
  if (data.errorCode?.endsWith('corrective_action_required'))
    throw friendly('A Epic quer que você confirme algo na conta. Entre em epicgames.com, resolva o aviso e tente de novo.');
  if (data.errorCode?.includes('authorization_code'))
    throw friendly('Esse código venceu ou já foi usado. Clique em "Entrar na Epic" para pegar outro.');
  throw friendly('A Epic não aceitou o login agora. Tente de novo daqui a pouco.');
}

/** Todos os jogos da conta. O login só existe durante esta função e nunca é gravado. */
export async function epicLibrary(text) {
  const code = epicCode(text);
  if (!code) throw friendly('Não achei o código. Copie o texto inteiro que a Epic mostrou depois do login.');
  const login = await epicLogin(code);
  const auth = { ...EPIC_AGENT, Authorization: `Bearer ${login.access_token}` };
  let result;
  let signedOut;
  try {
    const records = [];
    let cursor;
    do {
      const page = await getJson(`${EPIC_LIBRARY}?${new URLSearchParams({ includeMetadata: true, ...(cursor && { cursor }) })}`, auth);
      records.push(...page.records);
      cursor = page.responseMetadata?.nextCursor;
    } while (cursor);
    // "ue" são itens da Unreal Engine; sem appName, com appName "1" ou PRIVATE não são jogos da biblioteca.
    const items = [...new Map(records
      .filter((r) => r.appName && r.appName !== '1' && r.namespace !== 'ue' && r.sandboxType !== 'PRIVATE')
      .map((r) => [r.catalogItemId, r])).values()];
    let failed = 0;
    const titles = await pool(items, 12, async ({ namespace, catalogItemId: id }) => {
      try {
        const query = new URLSearchParams({ id, includeMainGameDetails: true, country: 'BR', locale: 'en' });
        const item = (await getJson(`${EPIC_CATALOG}/${encodeURIComponent(namespace)}/bulk/items?${query}`, auth))[id];
        const extra = item?.mainGameItem || item?.categories?.some((c) => ['mods', 'addons', 'digitalextras'].includes(c.path));
        return extra ? null : item?.title;
      } catch { failed++; return null; }
    });
    result = { account: login.displayName ?? '', titles: [...new Set(titles.filter(Boolean))], failed };
  } finally {
    signedOut = await fetch(`${EPIC_ACCOUNT}/sessions/kill/${login.access_token}`, {
      method: 'DELETE', headers: auth, signal: AbortSignal.timeout(10_000),
    }).then((r) => r.ok, () => false);
  }
  return { ...result, signedOut };
}

/** Jogos que a Epic está dando agora. */
export async function epicFree() {
  const data = await getJson('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=pt-BR&country=BR&allowCountries=BR');
  const now = Date.now();
  return data.data.Catalog.searchStore.elements.flatMap((e) => {
    const offer = (e.promotions?.promotionalOffers ?? []).flatMap((o) => o.promotionalOffers)
      .find((o) => o.discountSetting.discountPercentage === 0 && Date.parse(o.startDate) <= now && now < Date.parse(o.endDate));
    if (!offer) return [];
    const slug = e.catalogNs?.mappings?.[0]?.pageSlug || e.offerMappings?.[0]?.pageSlug || e.productSlug;
    return [{
      name: e.title,
      until: offer.endDate,
      img: (e.keyImages.find((i) => i.type === 'OfferImageWide') ?? e.keyImages[0])?.url ?? '',
      url: slug ? `https://store.epicgames.com/pt-BR/p/${encodeURIComponent(slug)}` : 'https://store.epicgames.com/pt-BR/free-games',
    }];
  });
}
