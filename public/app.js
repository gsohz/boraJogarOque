import { playable, wished, storesOf, onSale, STYLES, stylesOf, controllerCheck, isCoop, isLocal, isOnline, isRemote, isMultiplayer, isCrossplay, rank } from './match.js';
import { STORE_ICONS, UI_ICONS, STYLE_ICONS } from './icons.js';

const $ = (s) => document.querySelector(s);
const STORE_NAMES = { steam: 'Steam', gog: 'GOG', epic: 'Epic', outra: 'outra loja' };
const PAGE = 60;
const memory = JSON.parse(localStorage.getItem('jogos') || '{}');
const present = new Set(memory.present ?? []);
const picks = new Map(Object.entries(memory.picks ?? {})); // jogos separados para a turma decidir
let place = memory.place ?? 'away';
let tab = memory.tab ?? 'all';
let order = memory.order ?? 'score';
// Abas com ordem própria: "Em alta" abre no ranking da Steam e "Desejados", no que mais gente quer.
const ownOrder = { hot: 'best', wish: 'best' };
const sortNow = () => ownOrder[tab] ?? order;
let state = { people: [], games: {}, hasKey: false, limits: {} };
let free = null;
let freeError = '';
let hot = null;
let hotError = '';
let wish = null; // { wishes: { pessoa: [ids] }, games }
let wishError = '';
let wisher = null; // mostra só os desejados desta pessoa
let wishAlone = false; // inclui os que não dão para jogar junto
let shown = PAGE;
const styles = new Set(); // estilos marcados; vazio mostra todos

const remember = () => localStorage.setItem('jogos', JSON.stringify({ present: [...present], place, tab, order, picks: Object.fromEntries(picks) }));

/** Cria um elemento. Textos entram como texto puro, nunca como HTML. */
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (/^(aria|data)-/.test(k)) node.setAttribute(k, v);
    else node[k] = v;
  }
  node.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
  return node;
}

async function api(route, body) {
  let res;
  try {
    res = await fetch(`/api/${route}`, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { throw new Error('O programa não está respondendo. Abra o iniciar.bat de novo.'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 5000);
}

async function refresh() {
  state = await api('state');
  wish = null; wishError = '';
  for (const id of present) if (!state.people.some((p) => p.id === id)) present.delete(id);
  remember();
  render();
}

const group = () => state.people.filter((p) => present.has(p.id));
const names = (list) => new Intl.ListFormat('pt-BR').format(list.map((p) => p.name));
const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

// ---------- pessoas ----------

/** Uma linha por pessoa: marcar, ver quem é e abrir o resto no menu. */
function personCard(p) {
  const total = Object.values(p.libs).reduce((n, l) => n + l.ids.length, 0);
  const count = (shape, n, title) => el('span', { title }, shape, n);
  return el('div', { class: `person${present.has(p.id) ? ' in' : ''}` },
    el('label', {},
      el('input', {
        type: 'checkbox', checked: present.has(p.id), 'aria-label': `${p.name} vai jogar`,
        onchange: (e) => { e.target.checked ? present.add(p.id) : present.delete(p.id); shown = PAGE; remember(); render(); },
      }),
      p.avatar ? el('img', { class: 'face', src: p.avatar, alt: '' }) : el('span', { class: 'face' }, p.name[0].toUpperCase()),
      el('span', { class: 'name' }, p.name),
      el('span', { class: 'counts' },
        STORES.filter((s) => p.libs[s]?.ids.length).map((s) => count(storeIcon(s), p.libs[s].ids.length, `${s === 'outra' ? 'Outra loja' : STORE_NAMES[s]}: ${plural(p.libs[s].ids.length, 'jogo', 'jogos')}`)),
        (p.steamPrivate || !total) && el('span', { class: 'warn' }, p.steamPrivate ? 'Steam privada' : 'Sem jogos'),
        count(uiIcon('controle'), p.controllers, plural(p.controllers, 'controle', 'controles')))),
    el('button', { class: 'icon', title: 'Jogos, controles e mais', 'aria-label': `Jogos, controles e mais opções de ${p.name}`, onclick: () => personDialog(p) }, uiIcon('mais')));
}

function personDialog(p) {
  const sync = async () => {
    $('#dialog').close();
    toast(`Atualizando os jogos de ${p.name}…`);
    try { await api('sync', { id: p.id }); await refresh(); toast(`Jogos de ${p.name} atualizados.`); }
    catch (err) { toast(err.message); }
  };
  const libs = STORES.filter((s) => p.libs[s]?.ids.length);
  const count = el('output', {}, String(p.controllers));
  const less = el('button', { 'aria-label': 'Menos um controle', onclick: () => setPads(p.controllers - 1) }, '−');
  less.disabled = !p.controllers;
  const setPads = async (n) => {
    p.controllers = Math.max(0, Math.min(8, n));
    count.textContent = p.controllers;
    less.disabled = !p.controllers;
    render();
    try { await api('controllers', { id: p.id, controllers: p.controllers }); } catch (e) { toast(e.message); }
  };
  openDialog(el('h2', {}, p.name),
    el('p', { class: 'libs' }, libs.length ? libs.map((s) => el('span', {}, storeIcon(s), `${s === 'outra' ? 'Outra loja' : STORE_NAMES[s]}: ${plural(p.libs[s].ids.length, 'jogo', 'jogos')}`)) : 'Nenhum jogo ainda.'),
    el('div', { class: 'stepper' }, el('span', {}, 'Controles'), less, count,
      el('button', { 'aria-label': 'Mais um controle', onclick: () => setPads(p.controllers + 1) }, '+')),
    p.steamPrivate && el('p', { class: 'error' }, 'Biblioteca da Steam privada. Peça para deixar "Detalhes dos jogos" como público e atualize.'),
    el('div', { class: 'menu' },
      el('button', { onclick: () => storesDialog(p) }, 'Adicionar jogos da GOG e da Epic'),
      (p.steamId || p.gogUser) && el('button', { onclick: sync }, `Atualizar jogos da ${[p.steamId && 'Steam', p.gogUser && 'GOG'].filter(Boolean).join(' e da ')}`),
      el('button', { onclick: () => removeDialog(p) }, 'Tirar da lista')),
    el('div', { class: 'end' }, closeButton()));
}

function renderPeople() {
  $('#people').replaceChildren(...state.people.map(personCard),
    el('button', { class: 'add', onclick: () => (state.hasKey ? addDialog() : keyDialog()) }, uiIcon('novo'), 'Adicionar pessoa'));
}

/** Controles só importam no mesmo sofá e no Remote Play, então o aviso só aparece lá. */
function renderPadNote() {
  const g = group(), note = $('#pad-note');
  note.textContent = '';
  if (g.length < 2 || (place !== 'sofa' && tab !== 'remote')) return;
  const c = controllerCheck(g, place === 'sofa');
  note.classList.toggle('warn', !c.ok);
  if (c.ok) note.textContent = 'Tem controle para todo mundo. Uma pessoa pode ficar no teclado.';
  else if (place === 'sofa') note.textContent = `${c.missing > 1 ? 'Faltam' : 'Falta'} ${plural(c.missing, 'controle', 'controles')}: só uma pessoa pode ficar no teclado.`;
  else note.textContent = `${c.without.length} de ${g.length} estão sem controle, e só uma pessoa pode ficar no teclado. O app Steam Link faz do celular um controle.`;
}

// ---------- jogos ----------

const TABS = {
  all: ['Todos', 'Grátis no fim. O preço é o da Steam e pode ter mudado.'],
  online: ['Já dá para jogar', 'Todo mundo marcado tem, ou é grátis.'],
  buy: ['Falta comprar', 'O preço é o da Steam e pode ter mudado.'],
  remote: ['Basta um ter', 'Quem tem na Steam convida os outros pelo Remote Play.'],
  sofa: ['Tela dividida', 'Para jogar no mesmo PC. Basta uma pessoa ter.'],
  wish: ['Desejados', ''],
  hot: ['Em alta', 'Os jogos para jogar junto que mais vendem na Steam agora.'],
  free: ['Grátis', 'Ninguém precisa comprar.'],
  picks: ['Separados', 'Copie a lista e mande no grupo para vocês decidirem.'],
};
const visibleTabs = () => (place === 'sofa' ? ['sofa', 'wish', 'hot', 'free', 'picks'] : ['all', 'online', 'buy', 'remote', 'wish', 'hot', 'free', 'picks']);

function lists() {
  const lists = playable(group(), state.games);
  const fits = (g) => (place === 'sofa' ? isLocal(g) : isOnline(g) || isRemote(g));
  lists.free = (free?.games ?? []).filter(fits).map((game) => ({ game, owners: [] }));
  lists.hot = (hot?.games ?? []).filter(place === 'sofa' ? isLocal : isOnline).slice(0, 60).map((game, i) => ({
    game, position: i + 1, owners: group().filter((p) => storesOf(p, game.id).length).map((person) => ({ person })),
  }));
  const wishes = wish ? wished(group(), wish.wishes, wish.games) : [];
  lists.wishAll = wishes.filter((e) => wishAlone || fits(e.game));
  lists.alone = wishes.filter((e) => !fits(e.game)).length;
  lists.wish = lists.wishAll.filter((e) => !wisher || e.wanted.some((p) => p.id === wisher));
  lists.all = [...lists.online, ...lists.buy];
  lists.picks = [...picks.values()].map((old) => ({ game: state.games[old.id] ?? old, owners: [] }));
  return lists;
}

const price = (g) => (g.price > 0 ? g.price : null);
/** Sem preço (saiu da loja ou é vendido em outro site) fica depois dos que têm. */
const byPrice = (dir) => (a, b) => (price(a.game) === null) - (price(b.game) === null) || dir * (price(a.game) - price(b.game));
const byRank = (a, b) => rank(b.game) - rank(a.game);
const byHave = (a, b) => b.have - a.have;

/** Opções do "Ordenar por". Empates seguem a nota. */
const SORTS = {
  // A ordem própria de cada aba: ranking em "Em alta", quem mais quer em "Desejados", quem mais tem em "Todos" e "Falta comprar", nota nas outras.
  best: ['Recomendados', (a, b) => (tab === 'hot' ? a.position - b.position : tab === 'wish' ? b.wanted.length - a.wanted.length : tab === 'all' || tab === 'buy' ? byHave(a, b) : 0)],
  have: ['Mais gente tem', byHave],
  score: ['Melhor avaliados', () => 0],
  cheap: ['Menor preço', byPrice(1)],
  expensive: ['Maior preço', byPrice(-1)],
  name: ['Nome (A a Z)', (a, b) => a.game.name.localeCompare(b.game.name, 'pt-BR', { numeric: true })],
};
if (!SORTS[order]) order = 'score';
/** Grátis por último, menos no ranking da Steam, onde a posição manda. */
const freeLast = (a, b) => (tab === 'hot' && ownOrder.hot === 'best' ? 0 : !!a.game.free - !!b.game.free);

const byStyle = (entries) => (styles.size ? entries.filter(({ game }) => stylesOf(game).some((s) => styles.has(s))) : entries);
const filtered = (entries) => byStyle(matching(entries));

/** Todos os filtros, menos o de estilo. */
function matching(entries) {
  const text = $('#search').value.trim().toLowerCase();
  const sorted = entries.filter(({ game }) => game.name.toLowerCase().includes(text)
    && (!$('#coop').checked || isCoop(game))
    && (!$('#cross').checked || tab === 'remote' || tab === 'sofa' || tab === 'picks' || isCrossplay(game))
    && (!$('#fitonly').checked || fitsAll(game) === true)
    && (!$('#padonly').checked || game.cats.some((c) => c === 28 || c === 18)))
    .map((e) => ({ ...e, have: group().length - missing(e.game).length }));
  return sorted.sort((a, b) => freeLast(a, b) || SORTS[sortNow()][1](a, b) || byRank(a, b));
}

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact' });
const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const missing = (game) => group().filter((p) => !storesOf(p, game.id).length);
/** Biblioteca privada ou vazia: não dá para afirmar que a pessoa não tem. */
const unknown = (p) => p.steamPrivate || !Object.values(p.libs).some((l) => l.ids.length);

/** A etiqueta da capa: quantos do grupo têm o jogo. */
function ownersTag(game) {
  if (game.free || game.promo) return ['good', 'Grátis'];
  const total = group().length, have = total - missing(game).length;
  if (total < 2) return null;
  if (have === total) return ['all', total === 2 ? 'Os 2 têm' : `Todos os ${total} têm`];
  return ['some', have ? `${have} de ${total} ${have === 1 ? 'tem' : 'têm'}` : 'Ninguém tem'];
}

const comingSoon = (g) => !!g.soon && !(g.price > 0);

/** O que falta para jogar. Vazio quando não falta nada. */
function verdict(game) {
  if (game.promo) return { good: 'Grátis por tempo limitado' };
  if (comingSoon(game)) return { soon: 'Ainda não lançou' };
  const out = missing(game);
  if (game.free || group().length < 2 || !out.length) return {};
  const host = group().find((p) => storesOf(p, game.id).includes('steam'));
  if (place === 'sofa' && isLocal(game) && out.length < group().length) return { good: 'Não precisa comprar' };
  if (tab === 'remote' && host) return { good: `Não precisa comprar: ${host.name} convida` };
  const buyers = out.filter((p) => !unknown(p));
  return {
    buyers, gone: !onSale(game), unsure: out.filter(unknown),
    price: onSale(game) && game.price > 0 ? `${money(game.price)}${out.length > 1 ? ' cada' : ''}` : '',
  };
}

// ---------- quantos cabem ----------

/** Pelo Remote Play os amigos entram como se estivessem no mesmo PC, então vale o limite do sofá. */
const limitKind = (game) => (place === 'sofa' || tab === 'remote' || !isOnline(game) ? 'sofa' : 'online');
const limitOf = (game) => state.limits?.[game.id]?.[limitKind(game)] ?? null;
/** true, false ou null quando ninguém escreveu o limite ainda. */
const fitsAll = (game) => (limitOf(game) ? group().length <= limitOf(game) : null);

function fitText(game) {
  const max = limitOf(game);
  if (!max) return '';
  if (group().length < 2) return `Até ${max} jogadores`;
  return fitsAll(game) ? `Cabe todo mundo, até ${max}` : `Só cabem ${max}, vocês são ${group().length}`;
}

function fitLine(game) {
  const text = fitText(game);
  const open = { 'data-limit': game.id, onclick: () => limitDialog(game) };
  if (!text) return el('button', { ...open, class: 'ask', 'aria-label': `Quantos cabem em ${game.name}? Escrever` }, uiIcon('turma'), 'Quantos cabem?');
  return [
    el('span', { class: `fit-text ${group().length < 2 ? '' : fitsAll(game) ? 'good' : 'warn'}` }, uiIcon('turma'), el('span', {}, text)),
    el('button', { ...open, class: 'icon', title: 'Corrigir', 'aria-label': `Corrigir quantos cabem em ${game.name}` }, uiIcon('editar'))];
}

function limitDialog(game) {
  const now = state.limits?.[game.id] ?? {};
  const field = (kind, label) => {
    const input = el('input', { type: 'number', min: 2, max: 1000, step: 1, inputMode: 'numeric', value: now[kind] ?? '', placeholder: 'Não sei' });
    return { kind, input, row: el('label', { class: 'number' }, el('span', {}, label), input) };
  };
  const fields = [
    isOnline(game) && field('online', 'Online'),
    (isLocal(game) || isRemote(game)) && field('sofa', 'No mesmo PC ou pelo Remote Play'),
  ].filter(Boolean);
  const wiki = /^\d+$/.test(game.id) && el('a', { href: `https://www.pcgamingwiki.com/api/appid.php?appid=${game.id}`, target: '_blank', rel: 'noopener' }, 'PCGamingWiki');
  const page = el('a', { href: game.url, target: '_blank', rel: 'noopener' }, 'página do jogo');
  openDialog(el('h2', {}, `Quantos cabem em ${game.name}?`),
    el('p', {}, 'As lojas não informam. Confira na ', wiki && [wiki, ' ou na '], page, ' e escreva o máximo de pessoas na mesma partida. Fica salvo para as próximas vezes.'),
    form('Salvar', fields.map((f) => f.row), async () => {
      const body = { id: game.id, ...Object.fromEntries(Object.entries(now).filter(([k]) => k !== 'nome')) };
      for (const { kind, input } of fields) body[kind] = input.value ? Number(input.value) : null;
      try { state.limits = (await api('limit', body)).limits; }
      catch (e) { throw e.message === 'Não encontrado.' ? new Error('Feche a janela preta do programa e abra o iniciar.bat de novo.') : e; }
      $('#dialog').close();
      render();
      document.querySelector(`[data-limit="${game.id}"]`)?.focus({ preventScroll: true });
    }),
    el('div', { class: 'end' }, closeButton('Cancelar')));
  fields[0]?.input.focus();
}

const face = (p, named = true) => el('li', { title: p.name },
  p.avatar ? el('img', { src: p.avatar, alt: named ? '' : p.name, loading: 'lazy' }) : el('span', { class: 'letter', 'aria-hidden': String(named) }, p.name[0].toUpperCase()),
  named && el('span', {}, p.name));

function missingBox(game) {
  const v = verdict(game);
  if (v.good) return el('p', { class: 'answer good' }, v.good);
  if (v.soon) return el('p', { class: 'answer warn' }, v.soon);
  if (!v.buyers) return group().length > 1 && el('p', { class: 'answer good' }, 'Ninguém precisa comprar');
  return [
    v.buyers.length > 0 && el('div', { class: 'missing' },
      el('span', {}, `${v.gone ? 'Saiu da loja, falta' : 'Falta'}${v.buyers.length > 1 ? 'm' : ''}`),
      el('ul', {}, v.buyers.map((p) => face(p, v.buyers.length === 1))),
      v.price && el('b', {}, v.price)),
    v.unsure.length > 0 && el('p', {}, `Lista privada ou vazia: ${names(v.unsure)}`)];
}

/** Em "Desejados" a pergunta é outra: quem quer, por quanto, e se alguém já tem. */
function wishBox({ game, wanted }) {
  const have = group().filter((p) => storesOf(p, game.id).length);
  const cost = game.free ? 'Grátis' : comingSoon(game) ? 'Ainda não lançou' : game.price > 0 ? money(game.price) : 'Fora da loja';
  return [
    el('div', { class: 'missing wanted' },
      el('span', {}, wanted.length > 1 ? 'Querem' : 'Quer'),
      el('ul', {}, wanted.map((p) => face(p, wanted.length === 1))),
      game.off > 0 && el('span', { class: 'off', title: 'Desconto de agora na Steam' }, `-${game.off}%`),
      el('b', {}, cost)),
    have.length > 0 && el('p', { class: 'good' }, `${names(have)} já ${have.length > 1 ? 'têm' : 'tem'}`)];
}

/** Escolher de quem é a lista, e avisar de quem não veio nada. */
function renderWishers({ wishAll, alone }) {
  const box = $('#wishers');
  box.replaceChildren();
  box.hidden = tab !== 'wish' || !wish || !group().length;
  if (box.hidden) return;
  const size = (p) => wishAll.filter((e) => e.wanted.includes(p)).length;
  const none = group().filter((p) => !wish.wishes[p.id]?.length), full = group().filter((p) => !none.includes(p));
  const chip = (id, ...text) => el('button', { 'aria-pressed': wisher === id, onclick: () => { wisher = id; shown = PAGE; render(); } }, text);
  if (full.length > 1) box.append(el('div', { class: 'chips', role: 'group', 'aria-label': 'Desejados de quem' },
    chip(null, 'Todo mundo'), ...full.map((p) => chip(p.id, p.avatar && el('img', { src: p.avatar, alt: '' }), p.name, el('small', {}, size(p))))));
  if (alone) box.append(el('label', {}, el('input', {
    type: 'checkbox', checked: wishAlone, onchange: (e) => { wishAlone = e.target.checked; shown = PAGE; render(); $('#wishers input')?.focus(); },
  }), `Incluir ${alone === 1 ? 'o que não dá' : `os ${alone} que não dão`} para jogar junto`));
  if (none.length) box.append(el('p', { class: 'note' }, `Não veio nada de ${names(none)}: a lista está vazia ou privada na Steam.`));
}

/** O jogo tem Remote Play? E alguém marcado pode convidar? Só quem tem na Steam pode. */
function remotePlay(game) {
  if (place !== 'away' || group().length < 2 || !isRemote(game)) return null;
  const hosts = group().filter((p) => storesOf(p, game.id).includes('steam'));
  if (hosts.length) {
    const who = hosts.length > 2 ? `${hosts.length} podem convidar`
      : `${names(hosts)} ${hosts.length === 1 ? 'pode' : 'podem'} convidar`;
    return { ok: true, text: `Remote Play: ${who}`, all: names(hosts) };
  }
  return { ok: false, text: missing(game).length < group().length
    ? 'Remote Play: ninguém tem na Steam'
    : 'Remote Play: basta um ter na Steam' };
}

function remoteLine(game) {
  const r = remotePlay(game);
  if (!r || (tab === 'remote' && verdict(game).good)) return null; // a aba já diz quem convida
  return el('p', { class: `remote${r.ok ? ' ok' : ''}`, title: r.ok ? `Podem convidar: ${r.all}. Os outros não precisam ter o jogo.` : '' }, uiIcon('remoto'), el('span', {}, r.text));
}

/** O mesmo resumo do cartão, em texto. */
function summary(game) {
  const v = verdict(game);
  return [ownersTag(game)?.[1], v.good, v.soon,
    v.buyers?.length && `${v.gone ? 'Saiu da loja, não tem' : 'Falta comprar'}: ${names(v.buyers)}${v.price ? ` (${v.price})` : ''}`,
    v.unsure?.length && `Confirmar: ${names(v.unsure)}`,
    fitText(game), remotePlay(game)?.ok && remotePlay(game).text].filter(Boolean).join('. ');
}

function pickButton(game) {
  const button = el('button', {
    class: 'icon choose',
    onclick: () => {
      if (!picks.delete(game.id)) picks.set(game.id, game);
      remember();
      if (tab === 'picks') return render();
      paint();
      renderTabs(lists());
    },
  });
  const paint = () => {
    const on = picks.has(game.id);
    button.replaceChildren(uiIcon(on ? 'estrelaCheia' : 'estrela'));
    button.setAttribute('aria-pressed', on);
    button.setAttribute('aria-label', `Separar ${game.name}`);
    button.title = on ? 'Tirar dos separados' : 'Separar para decidir';
  };
  paint();
  return button;
}

/** A lista pronta para colar no grupo. */
async function copyPicks() {
  const lines = filtered(lists().picks).map(({ game }, i) => `${i + 1}. ${game.name}\n${summary(game)}\n${game.url}`);
  try { await navigator.clipboard.writeText(`Bora jogar qual?\n\n${lines.join('\n\n')}\n\nRespondam com o número.`); toast('Lista copiada. É só colar no grupo.'); }
  catch { toast('O navegador não deixou copiar.'); }
}

function controllerLine(game) {
  if (tab !== 'remote' && tab !== 'sofa') return null;
  if (!game.cats.some((c) => c === 28 || c === 18)) return ['warn', 'A loja não informa suporte a controle'];
  const c = controllerCheck(group(), place === 'sofa');
  return c.ok ? ['good', 'Controles: tudo certo'] : ['warn', `${c.missing > 1 ? 'Faltam' : 'Falta'} ${plural(c.missing, 'controle', 'controles')}`];
}

function crossLine({ game, differentStores, crossOk }) {
  if ((tab !== 'online' && tab !== 'all') || !differentStores || crossOk) return null;
  return el('p', { class: 'warn' },
    isCrossplay(game) ? 'Tem crossplay, mas confirme entre as lojas de vocês. ' : 'Lojas diferentes e crossplay não informado. ',
    /^\d+$/.test(game.id) && el('a', { href: `https://www.pcgamingwiki.com/api/appid.php?appid=${game.id}`, target: '_blank', rel: 'noopener' }, 'Conferir'));
}

const STORES = ['steam', 'epic', 'gog', 'outra'];
const storeIcon = (store) => (STORE_ICONS[store] ? icon(STORE_ICONS[store], 24) : uiIcon(store));
const uiIcon = (name) => icon(UI_ICONS[name]);
function icon(shape, size = 256) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', shape);
  svg.append(path);
  return svg;
}

/** Quem do grupo tem o jogo em cada loja: [['steam', [pessoas]], ...]. */
const ownersByStore = (game) => STORES
  .map((s) => [s, group().filter((p) => storesOf(p, game.id).includes(s))])
  .filter(([, who]) => who.length);

/** Símbolo e quantidade por loja; passar o mouse mostra quem. Se ninguém tem, só o símbolo da loja onde o jogo está. */
function storeBadges(game) {
  const stores = ownersByStore(game);
  if (stores.length) {
    return el('button', {
      class: 'stores', 'aria-describedby': 'owners',
      onpointerenter: (e) => { if (e.pointerType === 'mouse') showOwners(e.currentTarget, game); },
      onpointerleave: (e) => { if (e.pointerType === 'mouse') hideOwners(); },
      onfocus: (e) => { if (e.currentTarget.matches(':focus-visible')) showOwners(e.currentTarget, game); },
      onblur: hideOwners,
      // No celular não dá para passar o mouse: um toque abre e outro fecha.
      onclick: (e) => { if (e.pointerType === 'touch' && ownersAnchor === e.currentTarget) hideOwners(); else showOwners(e.currentTarget, game); },
      'aria-label': `Quem tem ${game.name}. ${stores.map(([s, who]) => `${STORE_NAMES[s]}: ${who.length}`).join(', ')}`,
    }, stores.map(([s, who]) => el('span', {}, storeIcon(s), who.length)));
  }
  const host = new URL(game.url).host;
  const store = host === 'store.steampowered.com' ? 'steam' : host === 'store.epicgames.com' ? 'epic' : null;
  return store && el('div', { class: 'stores', title: `Está na ${STORE_NAMES[store]}` }, el('span', {}, storeIcon(store)));
}

/** Dá para o grupo jogar online com as cópias que tem? */
function togetherLine(game, stores) {
  if (!isOnline(game) || group().length < 2 || missing(game).length) return null;
  const same = stores.filter(([, who]) => who.length === group().length).map(([s]) => STORE_NAMES[s]);
  const list = new Intl.ListFormat('pt-BR', { type: 'disjunction' });
  if (same.length) return el('p', { class: 'answer good' }, `Todos têm na mesma loja: ${list.format(same)}.`);
  if (group().every((p) => storesOf(p, game.id).some((s) => game.crossStores?.includes(s))))
    return el('p', { class: 'answer good' }, 'Lojas diferentes, mas dá para jogar junto: tem crossplay entre elas.');
  return el('p', { class: 'answer warn' }, isCrossplay(game)
    ? 'Lojas diferentes. Tem crossplay, mas confirme se vale entre as lojas de vocês.'
    : 'Lojas diferentes, e a Steam não informa crossplay. Talvez não dê para jogar junto.');
}

let ownersAnchor = null; // a etiqueta com o balão aberto

function hideOwners() {
  if (ownersAnchor) $('#owners').hidePopover();
  ownersAnchor = null;
}

/** Balão com quem tem o jogo em cada loja: abre para baixo, ou para cima se não couber. */
function showOwners(anchor, game) {
  const stores = ownersByStore(game);
  const out = missing(game);
  const sure = out.filter((p) => !unknown(p)), unsure = out.filter(unknown);
  const section = (title, people) => people.length > 0 && el('section', {}, el('h3', {}, title), el('ul', {}, people.map((p) => face(p))));
  const box = $('#owners');
  box.replaceChildren(...[
    togetherLine(game, stores),
    ...stores.map(([s, who]) => section([storeIcon(s), `${s === 'outra' ? 'Outra loja' : STORE_NAMES[s]} (${who.length})`], who)),
    section(`${game.free ? 'Ainda não tem, mas é grátis' : 'Não tem'} (${sure.length})`, sure),
    section(`Lista privada ou vazia (${unsure.length})`, unsure),
  ].filter(Boolean));
  if (!ownersAnchor) box.showPopover();
  ownersAnchor = anchor;
  placeOwners();
}

/** Acompanha a etiqueta quando a página rola; some se ela sair da tela. */
function placeOwners() {
  if (!ownersAnchor) return;
  const box = $('#owners');
  const a = ownersAnchor.getBoundingClientRect(), gap = 8;
  if (a.bottom < 0 || a.top > innerHeight) return hideOwners();
  const below = a.bottom + gap + box.offsetHeight <= innerHeight || a.top < innerHeight - a.bottom;
  box.style.top = `${Math.max(gap, below ? a.bottom + gap : a.top - gap - box.offsetHeight)}px`;
  box.style.left = `${Math.max(gap, Math.min(a.right - box.offsetWidth, innerWidth - box.offsetWidth - gap))}px`;
}
addEventListener('scroll', placeOwners, { passive: true, capture: true });
addEventListener('resize', placeOwners);
addEventListener('keydown', (e) => { if (e.key === 'Escape') hideOwners(); });
addEventListener('pointerdown', (e) => { if (!ownersAnchor?.contains(e.target)) hideOwners(); });

function gameCard(entry) {
  const { game } = entry;
  const pads = controllerLine(game);
  const wanted = tab === 'wish' && entry.wanted;
  const all = wanted?.length > 1 && wanted.length === group().length;
  const tag = wanted ? [all ? 'all' : 'some', all ? 'Todos querem' : `${wanted.length} ${wanted.length > 1 ? 'querem' : 'quer'}`] : ownersTag(game);
  const how = [...stylesOf(game).slice(0, 2), isCoop(game) && 'cooperativo', isLocal(game) && tab !== 'sofa' && 'tela dividida', isCrossplay(game) && 'crossplay'].filter(Boolean);
  return el('article', { class: 'game' },
    el('div', { class: 'top' },
      game.img ? el('img', { class: 'cover', src: game.img, alt: '', loading: 'lazy' }) : el('div', { class: 'cover', 'aria-hidden': 'true' }, game.name),
      entry.position && el('span', { class: 'position' }, `${entry.position}º`),
      storeBadges(game),
      tag && el('span', { class: `tag ${tag[0]}` }, tag[1])),
    // Cada bloco é uma linha da grade, mesmo vazio: é isso que alinha um cartão com o vizinho.
    el('div', { class: 'title' }, el('h3', { title: game.name }, el('a', { href: game.url, target: '_blank', rel: 'noopener' }, game.name)), pickButton(game)),
    el('div', { class: 'buy' }, wanted ? wishBox(entry) : missingBox(game)),
    el('div', { class: 'fit' }, fitLine(game)),
    el('div', { class: 'notes' },
      remoteLine(game),
      pads && el('p', { class: pads[0] }, pads[1]),
      crossLine(entry),
      entry.position && game.peak > 0 && el('p', {}, `Até ${compact.format(game.peak)} jogando ao mesmo tempo`)),
    el('div', { class: 'facts' }, el('span', { title: how.join(', ') }, how.join(', ')),
        game.score && el('span', { class: 'score', title: `${game.score}% das análises na Steam são positivas` }, uiIcon('gostei'), `${game.score}%`)));
}

function renderEpic() {
  const box = $('#epic');
  box.replaceChildren();
  if (tab !== 'free' || !free) return;
  if (free.epicFailed) return box.append(el('p', { class: 'note' }, 'Não consegui ver os jogos grátis da Epic agora.'));
  if (!free.epic.length) return;
  const day = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  const kind = (g) => (!g.cats ? 'Não sei se é multiplayer' : isMultiplayer({ cats: g.cats }) ? 'Tem multiplayer' : 'Só para um jogador');
  box.append(el('h2', {}, 'A Epic está dando agora'), el('div', { class: 'grid' }, free.epic.map((g) =>
    el('article', { class: 'game' },
      el('img', { class: 'cover', src: g.img, alt: '' }),
      el('div', { class: 'info' },
        el('h3', {}, el('a', { href: g.url, target: '_blank', rel: 'noopener' }, g.name)),
        el('p', {}, `Resgate até ${day.format(new Date(g.until))}`),
        el('p', {}, kind(g)))))),
  el('h2', {}, 'Sempre grátis'));
}

function emptyText(total) {
  if (tab === 'free') return freeError || (free ? 'Nenhum jogo grátis com esses filtros.' : 'Buscando jogos grátis…');
  if (tab === 'hot') return hotError || (hot ? 'Nenhum jogo em alta com esses filtros.' : 'Buscando os jogos em alta…');
  if (tab === 'wish' && state.people.length) {
    if (!group().length) return 'Marque ali em cima de quem você quer ver os desejados.';
    if (wishError || !wish) return wishError || 'Buscando os desejados…';
    return total || group().some((p) => wish.wishes[p.id]?.length) ? 'Nenhum desejado com esses filtros.' : 'Para aparecer aqui, a pessoa precisa ter jogos na lista de desejos e deixar o perfil da Steam público.';
  }
  if (tab === 'picks') return total ? 'Nenhum separado com esses filtros.' : 'Nenhum jogo separado ainda. Toque na estrela dos jogos que interessam para juntar aqui.';
  if (!state.people.length) return 'Adicione você e seus amigos para ver o que dá para jogar juntos.';
  if (group().length < 2) return 'Marque pelo menos duas pessoas ali em cima.';
  if (total) return 'Nenhum jogo com esses filtros.';
  if (tab === 'all') return 'Ninguém marcado tem jogo online. Veja os grátis.';
  if (tab === 'buy') return 'Não falta ninguém comprar nenhum jogo online.';
  return tab === 'online' ? 'Vocês não têm nenhum jogo online em comum. Veja o que falta comprar ou os grátis.' : 'Ninguém marcado tem um jogo desse tipo.';
}

/** Um botão por estilo que existe na aba, com a quantidade. Dá para marcar mais de um. */
function renderStyles(entries) {
  const count = {};
  for (const { game } of entries) for (const s of stylesOf(game)) count[s] = (count[s] ?? 0) + 1;
  const list = Object.keys(STYLES).filter((s) => count[s] || styles.has(s));
  const box = $('#styles'), focused = box.contains(document.activeElement) && document.activeElement.name;
  const chip = (name, on, change, ...text) => el('button', { name, 'aria-pressed': on, onclick: () => { change(); shown = PAGE; render(); } }, text);
  box.hidden = !list.length;
  box.replaceChildren(chip('todos', !styles.size, () => styles.clear(), 'Todos'),
    ...list.map((s) => chip(s, styles.has(s), () => { if (!styles.delete(s)) styles.add(s); }, icon(STYLE_ICONS[s]), s, el('small', {}, count[s] ?? 0))));
  if (focused) box.querySelector(`[name="${focused}"]`)?.focus({ preventScroll: true });
  box.scrollLeft = 0; // no celular os marcados ficam no começo da fila
}

function renderTabs(all) {
  $('#tabs').replaceChildren(...visibleTabs().map((t) => el('button', {
    'aria-pressed': t === tab, onclick: () => { tab = t; shown = PAGE; remember(); render(); },
  }, TABS[t][0], !(t === 'free' && !free) && !(t === 'hot' && !hot) && !(t === 'wish' && !wish) && el('small', {}, all[t].length))));
}

function render() {
  hideOwners();
  renderPeople();
  if (!visibleTabs().includes(tab)) tab = visibleTabs()[0];
  renderPadNote();
  if (wisher && !(present.has(wisher) && (!wish || wish.wishes[wisher]?.length))) wisher = null;
  const all = lists();
  document.querySelectorAll('[data-place]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.place === place));
  renderTabs(all);
  $('#tab-note').textContent = TABS[tab][1];
  $('#fit-filter').hidden = group().length < 2 || !Object.keys(state.limits ?? {}).length;
  if ($('#fit-filter').hidden) $('#fitonly').checked = false;
  $('#sort').value = sortNow();
  $('#cross-filter').hidden = ['remote', 'sofa', 'picks'].includes(tab);
  $('#copy').hidden = tab !== 'picks' || !all.picks.length;
  renderEpic();
  renderWishers(all);
  const matches = matching(all[tab]);
  renderStyles(matches);
  const list = byStyle(matches);
  $('#games').replaceChildren(...(list.length ? list.slice(0, shown).map(gameCard) : [el('p', { class: 'empty' }, emptyText(all[tab].length))]));
  $('#more').hidden = list.length <= shown;
  $('#pick').disabled = !list.length;
  if (tab === 'free') loadFree();
  if (tab === 'hot') loadHot();
  if (tab === 'wish') loadWish();
}

let loadingWish = false;
async function loadWish() {
  if (wish || loadingWish || wishError || !group().length) return;
  loadingWish = true;
  const asked = state;
  let data = null, error = '';
  try { data = await api('wishes'); } catch (e) { error = e.message === 'Não encontrado.' ? 'Feche a janela preta do programa e abra o iniciar.bat de novo.' : e.message; }
  loadingWish = false;
  if (asked === state) { wish = data; wishError = error; } // se a turma mudou no meio, busca de novo
  render();
}

let loadingFree = false;
async function loadFree() {
  if (free || loadingFree || freeError) return;
  loadingFree = true;
  try { free = await api('free'); } catch (e) { freeError = e.message; }
  loadingFree = false;
  render();
}

let loadingHot = false;
async function loadHot() {
  if (hot || loadingHot || hotError) return;
  loadingHot = true;
  try { hot = await api('hot'); } catch (e) { hotError = e.message === 'Não encontrado.' ? 'Feche a janela preta do programa e abra o iniciar.bat de novo.' : e.message; }
  loadingHot = false;
  render();
}

// ---------- janelas ----------

function openDialog(...content) {
  $('#dialog-body').replaceChildren(...content.flat().filter(Boolean));
  if (!$('#dialog').open) $('#dialog').showModal();
}
const closeButton = (text = 'Fechar') => el('button', { type: 'button', onclick: () => $('#dialog').close() }, text);

/** Formulário que mostra "aguarde" e o erro no próprio lugar. */
function form(submitText, fields, onSubmit) {
  const error = el('p', { class: 'error', role: 'alert' });
  const button = el('button', { class: 'primary' }, submitText);
  return el('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      button.disabled = true; button.textContent = 'Aguarde…'; error.textContent = '';
      try { await onSubmit(); } catch (err) { error.textContent = err.message; }
      button.disabled = false; button.textContent = submitText;
    },
  }, fields, error, button);
}

function keyDialog() {
  const input = el('input', { type: 'password', autocomplete: 'off', required: true, 'aria-label': 'Chave da Steam', placeholder: 'Cole a chave aqui' });
  openDialog(
    el('h2', {}, state.hasKey ? 'Trocar a chave da Steam' : 'Primeiro, a chave da Steam'),
    el('p', {}, 'É de graça e só você precisa ter. Entre em ',
      el('a', { href: 'https://steamcommunity.com/dev/apikey', target: '_blank', rel: 'noopener' }, 'steamcommunity.com/dev/apikey'),
      ', escreva "localhost" no domínio e copie a chave.'),
    el('p', {}, 'Ela fica guardada só neste PC. Não mande para ninguém.'),
    form('Salvar chave', [input], async () => { await api('key', { key: input.value }); await refresh(); addDialog(); }),
    el('div', { class: 'end' },
      !state.hasKey && el('button', { type: 'button', onclick: nameDialog }, 'Adicionar pessoa sem Steam'), closeButton()));
}

function addDialog() {
  const input = el('input', { required: true, 'aria-label': 'Perfil da Steam', placeholder: 'Link do perfil ou código de amigo' });
  const me = state.people.find((p) => p.steamId);
  const added = async (body) => {
    const before = new Set(state.people.map((p) => p.id));
    await api('people', body);
    await refresh();
    for (const p of state.people) if (!before.has(p.id)) present.add(p.id);
    remember(); render();
  };
  const friendsBox = el('div');
  const showFriends = async (e) => {
    e.target.disabled = true; e.target.textContent = 'Buscando…';
    try {
      const { friends } = await api('friends', { id: me.id });
      const filter = el('input', { type: 'search', placeholder: 'Buscar amigo', 'aria-label': 'Buscar amigo' });
      const buttons = friends.map((f) => el('button', {
        type: 'button', name: f.name.toLowerCase(),
        onclick: async (ev) => {
          const b = ev.currentTarget; b.disabled = true;
          try { await added({ steam: f.steamId }); b.append(' adicionado'); } catch (err) { b.disabled = false; toast(err.message); }
        },
      }, el('img', { src: f.avatar, alt: '', loading: 'lazy' }), f.name));
      filter.oninput = () => buttons.forEach((b) => { b.hidden = !b.name.includes(filter.value.toLowerCase()); });
      friendsBox.replaceChildren(filter, el('div', { class: 'friends' }, buttons));
    } catch (err) { friendsBox.replaceChildren(el('p', { class: 'error' }, err.message)); }
  };
  if (me) friendsBox.append(el('button', { type: 'button', onclick: showFriends }, `Escolher entre os amigos de ${me.name}`));
  openDialog(
    el('h2', {}, me ? 'Adicionar pessoa' : 'Adicione a sua conta'),
    el('p', {}, 'O código de amigo fica na Steam em Amigos → Adicionar um amigo. O perfil precisa estar com "Detalhes dos jogos" público.'),
    form('Adicionar', [input], async () => { await added({ steam: input.value }); addDialog(); toast('Pessoa adicionada.'); }),
    friendsBox,
    el('div', { class: 'end' }, el('button', { type: 'button', onclick: nameDialog }, 'Pessoa sem Steam'), closeButton('Pronto')));
}

function nameDialog() {
  const input = el('input', { required: true, maxLength: 40, 'aria-label': 'Nome', placeholder: 'Nome' });
  openDialog(el('h2', {}, 'Pessoa sem Steam'),
    el('p', {}, 'Ela pode entrar no Remote Play mesmo sem ter jogos, mas vai precisar de uma conta gratuita da Steam na hora.'),
    form('Adicionar', [input], async () => { await api('people', { name: input.value }); await refresh(); $('#dialog').close(); }),
    el('div', { class: 'end' }, closeButton()));
}

// Login no site da Epic. No fim ela mostra um código de uso único, que o servidor troca pela lista de jogos.
const EPIC_LOGIN = `https://www.epicgames.com/id/login?redirectUrl=${encodeURIComponent(
  'https://www.epicgames.com/id/api/redirect?clientId=34a02cf8f4414e29b15921876da36f9a&responseType=code')}`;

function epicDialog(p) {
  const code = el('input', { required: true, autocomplete: 'off', spellcheck: false, 'aria-label': 'Código da Epic', placeholder: 'Cole aqui o texto que a Epic mostrou' });
  const status = el('p', { role: 'status' });
  const left = el('textarea', { hidden: true, readOnly: true, 'aria-label': 'Jogos que faltaram' });
  const showLeft = (list) => { left.hidden = !list.length; left.value = list.join('\n'); };
  openDialog(
    el('h2', {}, `Epic de ${p.name}`),
    el('p', {}, `1. Entre com a conta de ${p.name}. Se o navegador já estiver em outra conta da Epic, abra o link em uma janela anônima.`),
    el('a', { class: 'button', href: EPIC_LOGIN, target: '_blank', rel: 'noopener noreferrer' }, 'Entrar na Epic'),
    el('p', {}, '2. Vai aparecer uma página só com texto. Copie tudo e cole aqui.'),
    form('Puxar biblioteca', [code], async () => {
      showLeft([]);
      status.textContent = 'Lendo a biblioteca da Epic…';
      let lib;
      try { lib = await api('epic-library', { code: code.value }); }
      catch (e) { status.textContent = ''; throw e; }
      finally { code.value = ''; } // o código só vale uma vez
      const unmatched = [];
      let found = 0;
      for (let i = 0; i < lib.titles.length; i += 50) {
        status.textContent = `Reconhecendo os jogos: ${i} de ${lib.titles.length}…`;
        try {
          const r = await api('titles', { id: p.id, store: 'epic', text: lib.titles.slice(i, i + 50).join('\n') });
          found += r.found;
          unmatched.push(...r.unmatched);
        } catch (e) {
          await refresh().catch(() => {});
          status.textContent = `Parou no meio: ${plural(found, 'jogo adicionado', 'jogos adicionados')}. Copie os que faltaram e cole no menu da pessoa, em "Adicionar jogos da GOG e da Epic", daqui a alguns minutos.`;
          showLeft([...unmatched, ...lib.titles.slice(i)]);
          throw e;
        }
      }
      await refresh();
      status.textContent = [
        `Conta ${lib.account}: ${plural(lib.titles.length, 'jogo na Epic', 'jogos na Epic')}, ${plural(found, 'reconhecido', 'reconhecidos')}.`,
        lib.failed && `A Epic não informou o nome de ${plural(lib.failed, 'item', 'itens')}.`,
        unmatched.length && 'Não achei estes na Steam, então não sei se são multiplayer:',
        !lib.signedOut && 'A Epic não confirmou o fim do acesso, mas ele não foi guardado e vence sozinho.',
      ].filter(Boolean).join(' ');
      showLeft(unmatched);
    }),
    status, left,
    el('p', {}, 'O login não fica guardado. Não mande esse código para ninguém: ele dá acesso à conta.'),
    el('div', { class: 'end' }, closeButton('Pronto')));
}

function storesDialog(p) {
  const user = el('input', { value: p.gogUser, required: true, 'aria-label': 'Usuário da GOG', placeholder: 'Nome de usuário da GOG' });
  const store = el('select', { 'aria-label': 'Loja' }, ['epic', 'gog', 'outra'].map((s) => el('option', { value: s }, s === 'outra' ? 'Outra loja' : STORE_NAMES[s])));
  const text = el('textarea', { required: true, 'aria-label': 'Jogos, um por linha', placeholder: 'Um jogo por linha\nRocket League\nOvercooked! 2' });
  const result = el('p', { role: 'status' });
  const local = async () => {
    try { const { titles } = await api('epic-local'); store.value = 'epic'; text.value = titles.join('\n'); result.textContent = titles.length ? 'Confira a lista e clique em Adicionar jogos.' : 'Não há jogos da Epic instalados.'; }
    catch (e) { result.textContent = e.message; }
  };
  openDialog(
    el('h2', {}, `Outras lojas de ${p.name}`),
    el('p', {}, 'GOG: funciona se o perfil for público.'),
    form('Buscar jogos da GOG', [user], async () => {
      const { found } = await api('gog', { id: p.id, user: user.value }); await refresh();
      result.textContent = `A GOG mostrou ${plural(found, 'jogo', 'jogos')}.`;
    }),
    el('hr'),
    el('p', {}, 'Epic: entre na conta e puxe a biblioteca toda.'),
    el('button', { type: 'button', onclick: () => epicDialog(p) }, 'Entrar na Epic'),
    el('hr'),
    el('p', {}, 'Ou escreva os jogos, um por linha.'),
    el('button', { type: 'button', onclick: local }, 'Ler os da Epic instalados neste PC'),
    form('Adicionar jogos', [store, text], async () => {
      const r = await api('titles', { id: p.id, store: store.value, text: text.value }); await refresh();
      text.value = r.unmatched.join('\n');
      result.textContent = `${plural(r.found, 'jogo adicionado', 'jogos adicionados')}.`
        + (r.unmatched.length ? ' Não reconheci os que ficaram na lista: tente o nome em inglês.' : '');
    }),
    result,
    el('div', { class: 'end' }, closeButton('Pronto')));
}

function removeDialog(p) {
  openDialog(el('h2', {}, `Tirar ${p.name}?`),
    el('p', {}, 'Os jogos que você escreveu à mão para essa pessoa também saem.'),
    form('Tirar', [], async () => { await api('remove', { id: p.id }); await refresh(); $('#dialog').close(); }),
    el('div', { class: 'end' }, closeButton('Cancelar')));
}

let lastPick = null;
function pick() {
  const all = filtered(lists()[tab]);
  const fit = all.filter((e) => fitsAll(e.game) !== false); // não sorteia jogo onde a turma não cabe
  const list = fit.length ? fit : all;
  if (!list.length) return;
  const options = list.length > 1 ? list.filter((e) => e.game.id !== lastPick) : list;
  const choice = options[Math.floor(Math.random() * options.length)];
  lastPick = choice.game.id;
  openDialog(el('h2', {}, 'Vão de…'), gameCard(choice),
    el('div', { class: 'end' }, closeButton('Bora'), list.length > 1 && el('button', { class: 'primary', onclick: pick }, 'Sortear outro')));
}

// ---------- eventos ----------

document.querySelectorAll('[data-place]').forEach((b) => b.addEventListener('click', () => { place = b.dataset.place; shown = PAGE; remember(); render(); }));
for (const id of ['#search', '#coop', '#cross', '#padonly', '#fitonly']) $(id).addEventListener('input', () => { shown = PAGE; render(); });
$('#sort').append(...Object.entries(SORTS).map(([value, [text]]) => el('option', { value }, text)));
$('#sort').addEventListener('change', (e) => { if (ownOrder[tab]) ownOrder[tab] = e.target.value; else order = e.target.value; shown = PAGE; remember(); render(); });
$('#more').addEventListener('click', () => { shown += PAGE; render(); });
$('#pick').prepend(uiIcon('dado'));
$('#copy').prepend(uiIcon('copiar'));
$('#key-open').prepend(uiIcon('chave'));
$('.search').prepend(uiIcon('busca'));
$('#pick').addEventListener('click', pick);
$('#copy').addEventListener('click', copyPicks);
$('#key-open').addEventListener('click', keyDialog);

refresh().catch((e) => { $('#games').replaceChildren(el('p', { class: 'empty' }, e.message)); });
