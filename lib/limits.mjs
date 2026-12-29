// Quantas pessoas cabem em cada jogo, escrito pela turma. Fica em limites.json, fora de data/,
// porque não tem nada pessoal e serve para qualquer um: dá para copiar, mandar e juntar.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = process.env.LIMITS_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'limites.json');
export const MAX = 1000;
const valid = (n) => Number.isInteger(n) && n >= 2 && n <= MAX;

/** Deixa só o que presta: { nome, online, sofa }. Devolve null se não sobrar nenhum número. */
export function clean({ nome, online, sofa } = {}) {
  const out = { nome: String(nome ?? '') };
  if (valid(online)) out.online = online;
  if (valid(sofa)) out.sofa = sofa;
  return out.online || out.sofa ? out : null;
}

let queue = Promise.resolve();

/** Lê do arquivo a cada vez, para valer o que foi editado ou trocado à mão. */
export async function readLimits() {
  let raw;
  try { raw = JSON.parse(await fs.readFile(FILE, 'utf8')); }
  catch (e) {
    if (e.code === 'ENOENT') raw = {};
    else if (e instanceof SyntaxError) throw Object.assign(new Error('O arquivo limites.json está com erro de escrita. Corrija ou apague o arquivo.'), { friendly: true });
    else throw e;
  }
  return Object.fromEntries(Object.entries(raw).map(([id, v]) => [id, clean(v ?? {})]).filter(([, v]) => v));
}

/** Grava um jogo por vez, em ordem de nome, uma linha por jogo, para o arquivo ser fácil de ler e juntar. */
export function writeLimit(id, value) {
  const job = queue.then(async () => {
    const all = await readLimits();
    const entry = clean(value);
    if (entry) all[id] = entry; else delete all[id];
    const lines = Object.entries(all).sort((a, b) => a[1].nome.localeCompare(b[1].nome, 'pt-BR'))
      .map(([key, v]) => `  ${JSON.stringify(key)}: ${JSON.stringify(v)}`);
    await fs.writeFile(`${FILE}.tmp`, lines.length ? `{\n${lines.join(',\n')}\n}\n` : '{}\n');
    await fs.rename(`${FILE}.tmp`, FILE);
    return all;
  });
  queue = job.catch(() => {});
  return job;
}
