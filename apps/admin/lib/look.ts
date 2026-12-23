/** The same screen in the other admin: /wine <-> /v2/wine, / <-> /v2. */
export function otherPath(path: string): string {
  if (path === '/v2' || path.startsWith('/v2/')) return path.slice(3) || '/';
  return path === '/' ? '/v2' : `/v2${path}`;
}
