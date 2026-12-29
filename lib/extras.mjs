// Jogos populares que não estão à venda na Steam. Os números em cats são as categorias da Steam:
// 36 PvP online, 38 co-op online, 37 e 39 tela dividida (PvP e co-op), 28 compatível com controle,
// 27 multiplayer entre plataformas (crossplay).
// Os números em tags são os estilos da Steam (veja STYLES em public/match.js).
const extra = (id, name, free, cats, tags, url) =>
  [id, { id, name, game: true, free, cats, tags, url, img: '', score: null, reviews: 0, extra: true }];

export const EXTRAS = Object.fromEntries([
  extra('x-fortnite', 'Fortnite', true, [1, 27, 36, 38, 28], [1774, 1662, 1643], 'https://store.epicgames.com/pt-BR/p/fortnite'),
  extra('x-valorant', 'VALORANT', true, [1, 36], [1663], 'https://playvalorant.com/pt-br/'),
  extra('x-lol', 'League of Legends', true, [1, 36, 38], [9], 'https://www.leagueoflegends.com/pt-br/'),
  extra('x-roblox', 'Roblox', true, [1, 27, 36, 38], [7178, 1643], 'https://www.roblox.com/'),
  extra('x-minecraft', 'Minecraft', false, [1, 27, 36, 38], [1662, 1643], 'https://www.minecraft.net/pt-br'),
]);

// Saíram da Steam e hoje são grátis na Epic. Mantêm o id da Steam para que quem tem lá e quem tem na Epic se encontrem.
export const MOVED = {
  252950: { name: 'Rocket League', game: true, free: true, url: 'https://store.epicgames.com/pt-BR/p/rocket-league' },
  1097150: { name: 'Fall Guys', game: true, free: true, url: 'https://store.epicgames.com/pt-BR/p/fall-guys' },
};

// Entre quais lojas de PC dá para jogar junto. Nenhuma loja publica isso; lista mantida à mão.
export const CROSS_STORES = {
  252950: ['steam', 'epic'], // Rocket League
  1097150: ['steam', 'epic'], // Fall Guys
  945360: ['steam', 'epic'], // Among Us
  381210: ['steam', 'epic'], // Dead by Daylight
  397540: ['steam', 'epic'], // Borderlands 3
  526870: ['steam', 'epic'], // Satisfactory
  275850: ['steam', 'gog'], // No Man's Sky
  413150: ['steam', 'gog'], // Stardew Valley
  1086940: ['steam', 'gog'], // Baldur's Gate 3
};
