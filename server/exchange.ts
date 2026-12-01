/**
 * Exchanges a GitHub OAuth authorization code (with its PKCE verifier) for an access token.
 * Used by server/api.ts.
 */
export type ExchangeRequest = { code?: unknown; code_verifier?: unknown; redirect_uri?: unknown };
export type OAuthApp = { clientId?: string; clientSecret?: string };

export async function exchangeGitHubCode(
  request: ExchangeRequest | null | undefined,
  app: OAuthApp,
): Promise<{ status: number; json: Record<string, unknown> }> {
  if (!app.clientId || !app.clientSecret) {
    return { status: 500, json: { error: 'not_configured', error_description: 'GitHub client id or secret is not set on the server' } }
  }
  const { code, code_verifier, redirect_uri } = request ?? {}
  if (typeof code !== 'string' || typeof code_verifier !== 'string') {
    return { status: 400, json: { error: 'invalid_request', error_description: 'code and code_verifier are required' } }
  }
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: app.clientId,
      client_secret: app.clientSecret,
      code,
      code_verifier,
      redirect_uri,
    }),
  })
  const json = (await res.json().catch(() => ({ error: 'bad_response' }))) as Record<string, unknown>
  // GitHub reports errors with HTTP 200 and an "error" field
  const status = !res.ok ? res.status : json.error ? 400 : 200
  // pass back only what the app needs
  const { access_token, scope, token_type, error, error_description } = json
  return { status, json: { access_token, scope, token_type, error, error_description } }
}
