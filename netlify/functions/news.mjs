/**
 * Netlify Function: optional live-refresh proxy at /.netlify/functions/news (also /api/news via netlify.toml).
 * Set ALLOWED_ORIGIN in the Netlify UI to https://[YOUR_DOMAIN].
 */
import { handleProxy } from '../../scripts/lib/proxy-core.mjs';

export default async (request) => {
  const result = await handleProxy({
    origin: request.headers.get('origin') || '',
    allowedOrigin: process.env.ALLOWED_ORIGIN || '*',
    method: request.method
  });
  return new Response(result.status === 204 ? null : result.body, { status: result.status, headers: result.headers });
};

export const config = { path: ['/api/news'] };
