// Guarda tudo em arquivos JSON na pasta data/.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
await fs.mkdir(DIR, { recursive: true });
const file = (name) => path.join(DIR, `${name}.json`);
let queue = Promise.resolve();

export async function load(name, fallback) {
  try { return JSON.parse(await fs.readFile(file(name), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

// Uma gravação por vez, sempre trocando o arquivo inteiro, para nunca deixar um JSON pela metade.
export function save(name, value) {
  const text = JSON.stringify(value);
  const job = queue.then(async () => {
    await fs.writeFile(`${file(name)}.tmp`, text);
    await fs.rename(`${file(name)}.tmp`, file(name));
  });
  queue = job.catch(() => {});
  return job;
}
