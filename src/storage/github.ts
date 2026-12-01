/**
 * GitHub sign-in and the app's backend API (server/api.ts).
 *
 * Signing in only proves who the user is: the GitHub App asks for no scopes, so
 * the user's token can't change anything on their account. Saving and sharing go
 * through our server, which writes with the GitHub App's own access to the
 * upstream repository: each user gets a branch, edits/<login>, and a pull request.
 *
 * Build settings: VITE_GITHUB_CLIENT_ID (the GitHub App's client id) and, if the
 * API isn't served from this site's /api/, VITE_API_BASE.
 */

const TOKEN_KEY = 'CISE_GITHUB_TOKEN';
const PKCE_KEY = 'CISE_GITHUB_PKCE';

export const githubClientId: string = import.meta.env.VITE_GITHUB_CLIENT_ID ?? '';
const apiBase: string = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

const redirectUri = () => window.location.origin + window.location.pathname;

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(n = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

export async function githubLogin(): Promise<void> {
  const verifier = randomString(48);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const state = randomString(16);
  sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state }));
  // no scope parameter: a GitHub App's user token only identifies the user
  const params = new URLSearchParams({
    client_id: githubClientId,
    redirect_uri: redirectUri(),
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  window.location.assign(`https://github.com/login/oauth/authorize?${params}`);
}

/**
 * Completes sign-in if this page load is GitHub's redirect back to us.
 * Returns true if it was (and the token is now stored). Leaves other redirects
 * (such as Solid's) alone, because those carry a state we didn't create.
 */
export async function githubHandleRedirect(): Promise<boolean> {
  const url = new URL(window.location.href);
  const state = url.searchParams.get('state');
  const stored = sessionStorage.getItem(PKCE_KEY);
  if (!state || !stored) return false;
  const { verifier, state: expected } = JSON.parse(stored) as { verifier: string; state: string };
  if (state !== expected) return false;

  sessionStorage.removeItem(PKCE_KEY);
  const code = url.searchParams.get('code');
  const error = url.searchParams.get('error_description') ?? url.searchParams.get('error');
  for (const k of ['code', 'state', 'error', 'error_description', 'error_uri']) url.searchParams.delete(k);
  window.history.replaceState(null, '', url.toString());
  if (!code) throw new Error(`GitHub sign-in was cancelled${error ? `: ${error}` : ''}`);

  const res = await fetch(`${apiBase}/api/github/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri() }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(`GitHub sign-in failed: ${body.error_description ?? body.error ?? res.statusText}`);
  }
  localStorage.setItem(TOKEN_KEY, body.access_token);
  return true;
}

export const githubToken = () => localStorage.getItem(TOKEN_KEY);
export const githubLogout = () => localStorage.removeItem(TOKEN_KEY);

export type PullRequest = { number: number; html_url: string; title: string };

export type GitHubStatus = {
  login: string;
  upstream: string;
  /** The user's branch on the upstream, edits/<login>. */
  branch: string;
  /** Link to the branch, or null if it doesn't exist yet. */
  branchUrl: string | null;
  /** Commits on the branch that the default branch doesn't have. */
  ahead: number;
  pr: PullRequest | null;
};

export type SaveFile = { path: string; content: string; encoding?: 'utf-8' | 'base64' };

export type SaveResult = { commitUrl: string; branch: string; branchUrl: string; ahead: number; pr: PullRequest | null };

/** Thrown when the server says the user's sign-in is missing or has expired. */
export class SignedOutError extends Error {}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = githubToken();
  const res = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) {
    githubLogout();
    throw new SignedOutError(body.error ?? 'Your GitHub sign-in has expired; sign in again');
  }
  if (!res.ok) throw new Error(body.error ?? `${res.status} ${res.statusText}`);
  return body as T;
}

export const githubStatus = () => api<GitHubStatus>('/api/status');

/** A file from the user's branch if it has unsaved-to-upstream work, otherwise from the default branch. */
export const githubLoad = (path: string) =>
  api<{ ref: string; fromBranch: boolean; content: string | null }>(`/api/load?path=${encodeURIComponent(path)}`);

export const githubSave = (files: SaveFile[], message: string) =>
  api<SaveResult>('/api/save', { method: 'POST', body: JSON.stringify({ files, message }) });

export const githubShare = (title: string, body: string) =>
  api<{ pr: PullRequest; created: boolean }>('/api/share', { method: 'POST', body: JSON.stringify({ title, body }) });
