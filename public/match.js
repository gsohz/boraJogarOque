// Regras de "dá pra jogar?". Não depende da tela, para poder ser testado sozinho.
const has = (game, ...cats) => cats.some((c) => game.cats.includes(c));

export const isLocal = (g) => has(g, 24, 37, 39);
export const isCoop = (g) => has(g, 9, 38, 39, 48);
export const isRemote = (g) => has(g, 44);
// 1 = "multijogador" genérico: só conta como online se o jogo não disser que é local ou em rede.
export const isOnline = (g) => has(g, 20, 27, 36, 38) || (has(g, 1, 9, 49) && !isLocal(g) && !has(g, 47, 48));
export const isMultiplayer = (g) => isOnline(g) || isLocal(g) || isRemote(g);

export const isCrossplay = (g) => has(g, 27) || !!g.crossStores?.length;

/** Estilos do filtro, com os marcadores da Steam que contam para cada um. */
export const STYLES = {
  Tiro: [1663, 1774, 3814, 620519, 5547, 1199779, 353880],
  Sobrevivência: [1662, 1100689, 3978],
  Terror: [1667, 1721, 3978],
  RPG: [122, 4231, 1754, 4474, 4434, 10695, 21725],
  Estratégia: [9, 1676, 1741, 1718, 4364],
  Construção: [1643, 7332, 4328],
  Simulação: [599, 87918, 10235],
  'Corrida e direção': [699, 1644, 1100687],
  Esportes: [701, 1254546],
  Luta: [1743, 4736, 6506, 4158],
  Plataforma: [1625, 5379, 5395],
  'Quebra-cabeça': [1664, 5537],
  Festa: [7178],
  'Cartas e tabuleiro': [1666, 1770, 9271, 791774],
};

/** Estilos do jogo, do mais forte ao mais fraco. */
export const stylesOf = (g) => [...new Set((g.tags ?? []).flatMap((t) => Object.keys(STYLES).filter((s) => STYLES[s].includes(t))))];

/** Em quais lojas a pessoa tem o jogo. */
export const storesOf = (person, id) =>
  Object.entries(person.libs).filter(([, lib]) => lib.ids.includes(id)).map(([store]) => store);

/**
 * Só uma pessoa pode ficar no teclado; as outras precisam de controle.
 * À distância cada um usa o seu; no mesmo sofá os controles são de todos.
 */
export function controllerCheck(group, together) {
  const need = Math.max(0, group.length - 1);
  const have = together
    ? group.reduce((sum, p) => sum + p.controllers, 0)
    : group.filter((p) => p.controllers > 0).length;
  return { ok: have >= need, missing: Math.max(0, need - have), without: group.filter((p) => !p.controllers) };
}

/** Dá para comprar? Jogo pago sem preço saiu da loja, menos os que são vendidos em outro site. */
export const onSale = (g) => !g.free && (g.price > 0 || !!g.extra);

/** Separa os jogos do grupo: online (todos têm ou é grátis), buy (falta alguém comprar), remote (um tem) e sofa (um tem, tela dividida). */
export function playable(group, games) {
  const out = { online: [], buy: [], remote: [], sofa: [] };
  if (group.length < 2) return out;
  const ids = new Set(group.flatMap((p) => Object.values(p.libs).flatMap((l) => l.ids)));
  for (const id of ids) {
    const game = games[id];
    if (!game?.game) continue;
    const owners = group.map((person) => ({ person, stores: storesOf(person, id) })).filter((o) => o.stores.length);
    const all = owners.length === group.length;
    const entry = { game, owners };
    if (isOnline(game) && (all || game.free)) {
      const shared = all && owners[0].stores.some((s) => owners.every((o) => o.stores.includes(s)));
      const differentStores = all && !shared;
      const crossOk = differentStores && owners.every((o) => o.stores.some((s) => game.crossStores?.includes(s)));
      out.online.push({ ...entry, differentStores, crossOk });
    }
    if (isOnline(game) && !all && onSale(game)) out.buy.push(entry);
    // Remote Play Together parte da Steam, então o dono precisa ter o jogo lá.
    const hosts = owners.filter((o) => o.stores.includes('steam'));
    if (isRemote(game) && hosts.length) out.remote.push({ game, owners: hosts });
    if (isLocal(game)) out.sofa.push(entry);
  }
  return out;
}

/** Jogos desejados por alguém do grupo, com quem quer cada um. */
export function wished(group, wishes, games) {
  const ids = new Set(group.flatMap((p) => wishes[p.id] ?? []));
  return [...ids].filter((id) => games[id]?.game)
    .map((id) => ({ game: games[id], wanted: group.filter((p) => wishes[p.id]?.includes(id)), owners: [] }));
}

/** Nota que desconfia de jogo com pouquíssimas análises. */
export const rank = (g) => (g.score ?? 70) * (g.extra ? 1 : 1 - 1 / Math.log10((g.reviews || 0) + 10));
