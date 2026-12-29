export function friendly(message) {
  return Object.assign(new Error(message), { friendly: true });
}

export async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (res.status === 429) throw friendly('A loja pediu para esperar um pouco. Tente de novo em alguns minutos.');
  // Sem o endereço no erro: ele pode conter a chave da Steam.
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} em ${new URL(url).host}`), { status: res.status });
  return res.json();
}

// Roda fn sobre os itens com no máximo `limit` pedidos ao mesmo tempo.
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

export const chunk = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
