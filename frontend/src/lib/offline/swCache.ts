/**
 * Service Worker cache policy helper + logout cache clearing.
 */
export const SW_CACHE_NAME = 'laketana-public-v3';

export function shouldCacheRequest(urlStr: string, method = 'GET', hasAuthHeader = false): boolean {
  if (method.toUpperCase() !== 'GET') return false;
  if (hasAuthHeader) return false;

  let url: URL;
  try {
    url = new URL(urlStr, 'http://localhost');
  } catch {
    return false;
  }

  const p = url.pathname;
  if (
    p.startsWith('/api/') ||
    p.includes('/documents/') ||
    p.includes('/vendors/me') ||
    p.startsWith('/admin')
  ) {
    return false;
  }

  return (
    p === '/' ||
    p.startsWith('/_next/static/') ||
    p.startsWith('/fonts/') ||
    p.startsWith('/icons/') ||
    p === '/manifest.json' ||
    p === '/services' ||
    p === '/destinations' ||
    p === '/vendors' ||
    p === '/about' ||
    p === '/contact'
  );
}

export async function clearSwCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHES' });
    }
  } catch {
    // Non-fatal in environments without CacheStorage
  }
}
