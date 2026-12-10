/**
 * Cloudflare Worker: optional live-refresh proxy.
 * Deploy with `npx wrangler deploy` (see wrangler.toml), then set `proxyEndpoint` in
 * config/config.json to the worker URL.
 *
 * Env (wrangler.toml [vars]): ALLOWED_ORIGIN = https://[YOUR_DOMAIN]
 */
import { handleProxy } from '../scripts/lib/proxy-core.mjs';

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/' && pathname !== '/api/news') {
      return new Response('Not found', { status: 404 });
    }
    const cache = caches.default;
    const cacheKey = new Request(new URL(request.url).origin + '/__news', request);
    if (request.method === 'GET') {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    }

    const result = await handleProxy({
      origin: request.headers.get('Origin') || '',
      allowedOrigin: env.ALLOWED_ORIGIN || '*',
      method: request.method
    });
    const response = new Response(result.status === 204 ? null : result.body, { status: result.status, headers: result.headers });

    if (request.method === 'GET' && result.status === 200) ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  }
};
