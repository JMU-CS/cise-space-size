/**
 * The app's backend (server/api.ts) as a Cloudflare Worker.
 *
 * Best deployed on the app's own domain at /api/* (a Worker route), so the
 * browser makes same-origin requests. If it runs on another origin instead,
 * set ALLOWED_ORIGIN to the app's origin and build the app with VITE_API_BASE
 * set to the worker's URL.
 *
 * Secrets: GITHUB_CLIENT_SECRET, GITHUB_APP_PRIVATE_KEY
 * Vars:    GITHUB_CLIENT_ID, GITHUB_APP_ID, GITHUB_UPSTREAM, optional ALLOWED_USERS, ALLOWED_ORIGIN
 */
import { handleApi } from './api.ts';
import type { AppEnv } from './github-app.ts';

type Env = AppEnv & { ALLOWED_ORIGIN?: string };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    const cors: Record<string, string> =
      env.ALLOWED_ORIGIN && origin === env.ALLOWED_ORIGIN
        ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
          'Access-Control-Max-Age': '600',
          Vary: 'Origin',
        }
        : {};
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const res = (await handleApi(request, env)) ?? new Response('Not found', { status: 404 });
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  },
};
