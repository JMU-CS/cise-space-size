/**
 * Acting as the GitHub App: signing its JWT and getting an installation token
 * limited to the upstream repository. Uses only Web Crypto and fetch, so it runs
 * in Node (the Vite dev server) and in Cloudflare Workers alike.
 */

export type AppEnv = {
  /** The GitHub App's client id and secret, for signing users in. */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  /** The GitHub App's numeric id and private key (PEM, PKCS#1 as GitHub issues it, or PKCS#8). */
  GITHUB_APP_ID?: string;
  GITHUB_APP_PRIVATE_KEY?: string;
  /** "owner/repo" the app is installed on and proposes changes to. */
  GITHUB_UPSTREAM?: string;
  /** Optional comma-separated GitHub logins allowed to propose changes; empty allows anyone. */
  ALLOWED_USERS?: string;
};

export const API = 'https://api.github.com';

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const enc = new TextEncoder();

export function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === 'string' ? enc.encode(data) : data;
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function derLength(n: number): number[] {
  if (n < 0x80) return [n];
  const out: number[] = [];
  while (n > 0) { out.unshift(n & 0xff); n >>= 8; }
  return [0x80 | out.length, ...out];
}

/** Web Crypto only imports PKCS#8, but GitHub issues PKCS#1 ("BEGIN RSA PRIVATE KEY") keys; wrap those. */
export function pemToPkcs8(pem: string): Uint8Array {
  const pkcs1 = /BEGIN RSA PRIVATE KEY/.test(pem);
  const body = pem.replace(/-----(BEGIN|END)[^-]+-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), c => c.charCodeAt(0));
  if (!pkcs1) return der;
  // PrivateKeyInfo ::= SEQUENCE { version INTEGER 0, algorithm rsaEncryption + NULL, privateKey OCTET STRING }
  const version = [0x02, 0x01, 0x00];
  const algorithm = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLength(der.length)];
  const inner = version.length + algorithm.length + octet.length + der.length;
  const out = new Uint8Array([0x30, ...derLength(inner), ...version, ...algorithm, ...octet, ...der]);
  return out;
}

type SigningKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
const keyCache = new Map<string, Promise<SigningKey>>();

/** A short-lived JWT identifying the app itself (not an installation). */
export async function appJwt(appId: string, pem: string, now = Math.floor(Date.now() / 1000)): Promise<string> {
  let key = keyCache.get(pem);
  if (!key) {
    key = crypto.subtle.importKey('pkcs8', pemToPkcs8(pem), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
    keyCache.set(pem, key);
  }
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  // backdated a minute for clock drift; GitHub allows at most 10 minutes
  const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 9 * 60, iss: appId }));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await key, enc.encode(`${header}.${payload}`));
  return `${header}.${payload}.${b64url(new Uint8Array(sig))}`;
}

/** Calls the GitHub REST API; throws HttpError with GitHub's message on failure. */
export async function gh<T>(token: string, path: string, init: RequestInit & { accept?: string; auth?: 'Bearer' | 'token' } = {}): Promise<T> {
  const { accept, auth, ...rest } = init;
  const res = await fetch(`${API}${path}`, {
    ...rest,
    headers: {
      Authorization: `${auth ?? 'Bearer'} ${token}`,
      Accept: accept ?? 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'cise-space-size',
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    throw new HttpError(res.status, `GitHub: ${body.message ?? res.statusText} (${rest.method ?? 'GET'} ${path.split('?')[0]})`);
  }
  if (res.status === 204) return undefined as T;
  return (accept === 'application/vnd.github.raw+json' ? res.text() : res.json()) as Promise<T>;
}

let cached: { repo: string; token: string; expires: number } | null = null;

/** An installation token for the upstream repository only, with only the permissions this app uses. */
export async function installationToken(env: AppEnv): Promise<string> {
  const repo = env.GITHUB_UPSTREAM!;
  if (cached && cached.repo === repo && cached.expires - Date.now() > 5 * 60_000) return cached.token;
  const jwt = await appJwt(env.GITHUB_APP_ID!, env.GITHUB_APP_PRIVATE_KEY!);
  const install = await gh<{ id: number }>(jwt, `/repos/${repo}/installation`);
  const tok = await gh<{ token: string; expires_at: string }>(jwt, `/app/installations/${install.id}/access_tokens`, {
    method: 'POST',
    body: JSON.stringify({
      repositories: [repo.split('/')[1]],
      permissions: { contents: 'write', pull_requests: 'write' },
    }),
  });
  cached = { repo, token: tok.token, expires: Date.parse(tok.expires_at) };
  return tok.token;
}
