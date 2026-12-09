export const PWA_CACHE_ID = 'trajectory-static'

export function isStaticPrecache(name: string): boolean {
  return name.startsWith(`${PWA_CACHE_ID}-precache-`)
}
