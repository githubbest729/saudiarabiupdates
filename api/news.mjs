/**
 * Vercel serverless route: optional live-refresh proxy at /api/news.
 * Set ALLOWED_ORIGIN in the Vercel project settings to https://[YOUR_DOMAIN].
 */
import { handleProxy } from '../scripts/lib/proxy-core.mjs';

export default async function handler(req, res) {
  const result = await handleProxy({
    origin: req.headers.origin || '',
    allowedOrigin: process.env.ALLOWED_ORIGIN || '*',
    method: req.method
  });
  for (const [key, value] of Object.entries(result.headers)) res.setHeader(key, value);
  res.status(result.status).send(result.body);
}
