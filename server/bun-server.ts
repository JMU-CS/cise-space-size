/**
 * Self-hosted server: serves the built app (dist/) and the backend at /api/*
 * through the same handler the Cloudflare Worker uses (server/worker.ts).
 *
 * Env: GITHUB_CLIENT_ID (or VITE_GITHUB_CLIENT_ID), GITHUB_CLIENT_SECRET, GITHUB_APP_ID,
 *      GITHUB_APP_PRIVATE_KEY or GITHUB_APP_PRIVATE_KEY_FILE, optional GITHUB_UPSTREAM,
 *      ALLOWED_USERS, ALLOWED_ORIGIN, PORT (default 8080), DIST (default ./dist)
 */
import { readFileSync } from 'node:fs';
import { join, normalize } from 'node:path';
import worker from './worker.ts';

const e = process.env;
const DIST = e.DIST ?? join(import.meta.dir, '..', 'dist');
const env = {
  GITHUB_CLIENT_ID: e.GITHUB_CLIENT_ID || e.VITE_GITHUB_CLIENT_ID || '',
  GITHUB_CLIENT_SECRET: e.GITHUB_CLIENT_SECRET || '',
  GITHUB_APP_ID: e.GITHUB_APP_ID || '',
  GITHUB_APP_PRIVATE_KEY: e.GITHUB_APP_PRIVATE_KEY
    || (e.GITHUB_APP_PRIVATE_KEY_FILE ? readFileSync(e.GITHUB_APP_PRIVATE_KEY_FILE, 'utf8') : ''),
  GITHUB_UPSTREAM: e.GITHUB_UPSTREAM
    || JSON.parse(readFileSync(join(DIST, 'assets', 'config.json'), 'utf8')).github?.upstream,
  ALLOWED_USERS: e.ALLOWED_USERS,
  ALLOWED_ORIGIN: e.ALLOWED_ORIGIN,
};

const server = Bun.serve({
  port: Number(e.PORT ?? 8080),
  maxRequestBodySize: 60 * 1024 * 1024,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return worker.fetch(req, env);
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    let path = normalize(decodeURIComponent(url.pathname));
    if (path.includes('..')) return new Response('Bad request', { status: 400 });
    if (path.endsWith('/')) path += 'index.html';
    const file = Bun.file(join(DIST, path));
    if (await file.exists()) {
      const headers: Record<string, string> = {};
      if (path.startsWith('/assets/') && /-[A-Za-z0-9_-]{8,}\.(js|css)$/.test(path)) headers['Cache-Control'] = 'public, max-age=31536000, immutable';
      return new Response(file, { headers });
    }
    // SPA fallback for extension-less paths
    if (!/\.[a-z0-9]+$/i.test(path)) return new Response(Bun.file(join(DIST, 'index.html')));
    return new Response('Not found', { status: 404 });
  },
});
console.log(`cise-space-size listening on :${server.port}`);
