/**
 * Shared request handling for the serverless refresh proxies
 * (Cloudflare Worker, Netlify Function, Vercel API route).
 *
 * It runs the same aggregate() pipeline as the daily GitHub Action, so a manual refresh in
 * the app returns the same JSON shape as data/daily-news.json. Responses are cached at the
 * edge for 5 minutes so that taps on "refresh" cannot hammer the publishers' feeds.
 */

import { aggregate } from './aggregate.mjs';
import sourcesFile from '../../data/sources.json' with { type: 'json' };

export const CACHE_SECONDS = 300;

export function corsHeaders(origin, allowedOrigin = '*') {
  const allow = allowedOrigin === '*' ? '*' : origin === allowedOrigin ? origin : allowedOrigin;
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Accept',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

/**
 * @param {{origin?:string, allowedOrigin?:string, method?:string, fetchImpl?:typeof fetch}} ctx
 * @returns {Promise<{status:number, headers:Record<string,string>, body:string}>}
 */
export async function handleProxy({ origin = '', allowedOrigin = '*', method = 'GET', fetchImpl } = {}) {
  const cors = corsHeaders(origin, allowedOrigin);
  if (method === 'OPTIONS') return { status: 204, headers: cors, body: '' };
  if (method !== 'GET' && method !== 'HEAD') {
    return { status: 405, headers: { ...cors, Allow: 'GET, OPTIONS' }, body: JSON.stringify({ error: 'method not allowed' }) };
  }
  try {
    const payload = await aggregate(sourcesFile.sources, {
      fetchImpl: fetchImpl || globalThis.fetch,
      timeoutMs: 8000,
      retries: 0
    });
    if (payload.stats.sourcesOk === 0) {
      return { status: 502, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: 'all feeds failed' }) };
    }
    return {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=60, s-maxage=${CACHE_SECONDS}, stale-while-revalidate=600`,
        'X-Content-Type-Options': 'nosniff'
      },
      body: JSON.stringify(payload)
    };
  } catch (err) {
    return { status: 500, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify({ error: 'aggregation failed' }) };
  }
}
