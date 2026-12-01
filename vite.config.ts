import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
//https://stackoverflow.com/a/70314031/1449799
import svgr from 'vite-plugin-svgr' 
import { handleApi } from './server/api.ts'
import type { AppEnv } from './server/github-app.ts'

/**
 * Serves the app's backend (server/api.ts) from the dev server at /api/*,
 * the same code the deployed worker (server/worker.ts) runs. Secrets come from
 * .env.development.local and never reach the browser.
 */
function apiDevServer(env: Record<string, string>): Plugin {
  const appEnv = (): AppEnv => ({
    GITHUB_CLIENT_ID: env.VITE_GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: env.GITHUB_CLIENT_SECRET,
    GITHUB_APP_ID: env.GITHUB_APP_ID,
    GITHUB_APP_PRIVATE_KEY: env.GITHUB_APP_PRIVATE_KEY
      || (env.GITHUB_APP_PRIVATE_KEY_FILE ? readFileSync(env.GITHUB_APP_PRIVATE_KEY_FILE, 'utf8') : ''),
    GITHUB_UPSTREAM: env.GITHUB_UPSTREAM
      || JSON.parse(readFileSync('public/assets/config.json', 'utf8')).github?.upstream,
    ALLOWED_USERS: env.ALLOWED_USERS,
  })
  return {
    name: 'cise-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next()
        try {
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(chunk as Buffer)
          const headers = new Headers()
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
          const request = new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method,
            headers,
            body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
          })
          const response = await handleApi(request, appEnv())
          if (!response) return next()
          res.statusCode = response.status
          response.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(Buffer.from(await response.arrayBuffer()))
        } catch (e) {
          next(e)
        }
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // '' loads every variable, including non-VITE_ secrets, for server-side use only
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [
      react(),
      svgr(),
      apiDevServer(env),
    ],
  }
})
