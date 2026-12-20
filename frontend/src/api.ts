import type { Catalog, Identity } from './types';

async function readJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new Error(`服务暂时无法访问（${response.status}）`);
  }
  return response.json() as Promise<T>;
}

export const getCatalog = (signal: AbortSignal) =>
  readJson<Catalog>('/api/games/catalog', signal);

export const getIdentity = (signal: AbortSignal) =>
  readJson<Identity>('/api/whoami', signal);
