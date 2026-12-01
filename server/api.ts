/**
 * The app's small backend. Users sign in with GitHub only to prove who they are
 * (the token has no scopes); all writing is done by the GitHub App, which is
 * installed on the upstream repository alone.
 *
 *   POST /api/github/token  exchange a sign-in code (PKCE) for a user token
 *   GET  /api/status        who you are, your branch, and its pull request
 *   GET  /api/load?path=    a file from your branch if it has unmerged work, else the default branch
 *   POST /api/save          commit files to your branch, edits/<login>
 *   POST /api/share         open (or find) the pull request for your branch
 *
 * Every request except the token exchange carries the user's token as
 * "Authorization: Bearer ...", which is checked against GitHub each time.
 */
import { exchangeGitHubCode, type ExchangeRequest } from './exchange.ts';
import { gh, HttpError, installationToken, type AppEnv } from './github-app.ts';

/** Largest request accepted by /api/save (all files together, base64 included). */
export const MAX_SAVE_BYTES = 50 * 1024 * 1024;

type User = { login: string; id: number; name: string | null };
type Repo = { default_branch: string; full_name: string };
type PullRequest = { number: number; html_url: string; title: string };

export type SaveFile = { path: string; content: string; encoding?: 'utf-8' | 'base64' };
export type SaveRequest = { files: SaveFile[]; message?: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export const branchFor = (login: string) => `edits/${login}`;

/** Rejects paths that aren't plain repository-relative file paths. Any file in the repo may be proposed. */
export function checkPath(path: unknown): string {
  if (typeof path !== 'string' || !path || path.length > 400) throw new HttpError(400, 'Each file needs a path');
  const parts = path.split('/');
  if (path.startsWith('/') || parts.some(p => p === '' || p === '.' || p === '..') || parts[0] === '.git' || /[\0\\]/.test(path)) {
    throw new HttpError(400, `Not a valid repository path: ${path}`);
  }
  return path;
}

function configured(env: AppEnv): string | null {
  const missing = (['GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET', 'GITHUB_APP_ID', 'GITHUB_APP_PRIVATE_KEY', 'GITHUB_UPSTREAM'] as const)
    .filter(k => !env[k]);
  return missing.length ? `Server is missing ${missing.join(', ')}` : null;
}

async function currentUser(req: Request, env: AppEnv): Promise<User> {
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) throw new HttpError(401, 'Sign in with GitHub first');
  let user: User;
  try {
    user = await gh<User>(token, '/user');
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) throw new HttpError(401, 'Your GitHub sign-in has expired; sign in again');
    throw e;
  }
  const allowed = (env.ALLOWED_USERS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  if (allowed.length && !allowed.includes(user.login.toLowerCase())) {
    throw new HttpError(403, `${user.login} isn't on the list of people who can propose changes`);
  }
  return user;
}

/** Where the user's branch stands relative to the default branch. */
async function branchState(token: string, upstream: string, login: string) {
  const repo = await gh<Repo>(token, `/repos/${upstream}`);
  const branch = branchFor(login);
  let head: string | null = null;
  try {
    head = (await gh<{ object: { sha: string } }>(token, `/repos/${upstream}/git/ref/heads/${branch}`)).object.sha;
  } catch (e) {
    if (!(e instanceof HttpError && e.status === 404)) throw e;
  }
  let ahead = 0;
  if (head) {
    ahead = (await gh<{ ahead_by: number }>(token, `/repos/${upstream}/compare/${repo.default_branch}...${branch}`)).ahead_by;
  }
  const owner = upstream.split('/')[0];
  const prs = await gh<PullRequest[]>(token, `/repos/${upstream}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`);
  return { repo, branch, head, ahead, pr: prs[0] ?? null };
}

const prSummary = (pr: PullRequest | null) => (pr ? { number: pr.number, html_url: pr.html_url, title: pr.title } : null);

async function status(req: Request, env: AppEnv) {
  const user = await currentUser(req, env);
  const token = await installationToken(env);
  const s = await branchState(token, env.GITHUB_UPSTREAM!, user.login);
  return json({
    login: user.login,
    upstream: env.GITHUB_UPSTREAM,
    branch: s.branch,
    branchUrl: s.head ? `https://github.com/${env.GITHUB_UPSTREAM}/tree/${s.branch}` : null,
    ahead: s.ahead,
    pr: prSummary(s.pr),
  });
}

async function load(req: Request, env: AppEnv) {
  const user = await currentUser(req, env);
  const path = checkPath(new URL(req.url).searchParams.get('path'));
  const token = await installationToken(env);
  const s = await branchState(token, env.GITHUB_UPSTREAM!, user.login);
  // a branch with nothing unmerged is stale (its pull request was merged), so read the default branch
  const ref = s.head && s.ahead > 0 ? s.branch : s.repo.default_branch;
  try {
    const content = await gh<string>(token, `/repos/${env.GITHUB_UPSTREAM}/contents/${path}?ref=${encodeURIComponent(ref)}`, {
      accept: 'application/vnd.github.raw+json',
    });
    return json({ ref, fromBranch: ref === s.branch, content });
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return json({ ref, fromBranch: ref === s.branch, content: null });
    throw e;
  }
}

async function save(req: Request, env: AppEnv) {
  const user = await currentUser(req, env);
  const length = Number(req.headers.get('Content-Length') ?? 0);
  if (length > MAX_SAVE_BYTES) throw new HttpError(413, 'That is too much to save at once (50 MB limit)');
  const text = await req.text();
  if (text.length > MAX_SAVE_BYTES) throw new HttpError(413, 'That is too much to save at once (50 MB limit)');
  const body = JSON.parse(text || '{}') as SaveRequest;
  if (!Array.isArray(body.files) || body.files.length === 0) throw new HttpError(400, 'Nothing to save');
  const files = body.files.map(f => {
    const path = checkPath(f.path);
    if (typeof f.content !== 'string') throw new HttpError(400, `No content for ${path}`);
    return { path, content: f.content, encoding: f.encoding === 'base64' ? 'base64' : 'utf-8' as const };
  });
  if (new Set(files.map(f => f.path)).size !== files.length) throw new HttpError(400, 'The same file is listed twice');

  const upstream = env.GITHUB_UPSTREAM!;
  const r = `/repos/${upstream}`;
  const token = await installationToken(env);
  const s = await branchState(token, upstream, user.login);
  const defaultHead = (await gh<{ object: { sha: string } }>(token, `${r}/git/ref/heads/${s.repo.default_branch}`)).object.sha;

  // start the branch from the default branch, or restart it there once its work has been merged
  let parent: string;
  if (!s.head) {
    await gh(token, `${r}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${s.branch}`, sha: defaultHead }) });
    parent = defaultHead;
  } else if (s.ahead === 0 && !s.pr) {
    await gh(token, `${r}/git/refs/heads/${s.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: defaultHead, force: true }) });
    parent = defaultHead;
  } else {
    parent = s.head;
  }

  const parentCommit = await gh<{ tree: { sha: string } }>(token, `${r}/git/commits/${parent}`);
  const tree = [];
  for (const f of files) {
    const blob = await gh<{ sha: string }>(token, `${r}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: f.content, encoding: f.encoding }) });
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const newTree = await gh<{ sha: string }>(token, `${r}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: parentCommit.tree.sha, tree }) });

  const summary = (typeof body.message === 'string' && body.message.trim()) || `Update ${files.map(f => f.path).join(', ')}`;
  const coauthor = `Co-authored-by: ${user.name || user.login} <${user.id}+${user.login}@users.noreply.github.com>`;
  const commit = await gh<{ sha: string; html_url: string }>(token, `${r}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message: `${summary.slice(0, 200)}\n\nProposed by @${user.login} with the CISE Space Size app.\n\n${coauthor}`,
      tree: newTree.sha,
      parents: [parent],
    }),
  });
  // not forced: if the branch moved since we read it, fail rather than drop someone's commit
  await gh(token, `${r}/git/refs/heads/${s.branch}`, { method: 'PATCH', body: JSON.stringify({ sha: commit.sha, force: false }) });

  const after = await branchState(token, upstream, user.login);
  return json({
    commitUrl: commit.html_url,
    branch: s.branch,
    branchUrl: `https://github.com/${upstream}/tree/${s.branch}`,
    ahead: after.ahead,
    pr: prSummary(after.pr),
  });
}

async function share(req: Request, env: AppEnv) {
  const user = await currentUser(req, env);
  const body = (await req.json().catch(() => ({}))) as { title?: string; body?: string };
  const upstream = env.GITHUB_UPSTREAM!;
  const token = await installationToken(env);
  const s = await branchState(token, upstream, user.login);
  if (s.pr) return json({ pr: prSummary(s.pr), created: false });
  if (!s.head || s.ahead === 0) throw new HttpError(409, 'There are no saved changes to share yet');
  const title = (body.title ?? '').trim().slice(0, 200) || `Changes proposed by @${user.login}`;
  const note = (body.body ?? '').trim().slice(0, 10_000);
  const pr = await gh<PullRequest>(token, `/repos/${upstream}/pulls`, {
    method: 'POST',
    body: JSON.stringify({
      title,
      head: s.branch,
      base: s.repo.default_branch,
      body: `Proposed by @${user.login} with the CISE Space Size app.${note ? `\n\n${note}` : ''}`,
    }),
  });
  return json({ pr: prSummary(pr), created: true }, 201);
}

/** Handles /api/* requests; returns null for anything else. */
export async function handleApi(req: Request, env: AppEnv): Promise<Response | null> {
  const { pathname } = new URL(req.url);
  if (!pathname.startsWith('/api/')) return null;
  try {
    if (pathname === '/api/github/token' && req.method === 'POST') {
      const { status: code, json: out } = await exchangeGitHubCode((await req.json().catch(() => ({}))) as ExchangeRequest, {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
      });
      return json(out, code);
    }
    const missing = configured(env);
    if (missing) return json({ error: missing }, 500);
    if (pathname === '/api/status' && req.method === 'GET') return await status(req, env);
    if (pathname === '/api/load' && req.method === 'GET') return await load(req, env);
    if (pathname === '/api/save' && req.method === 'POST') return await save(req, env);
    if (pathname === '/api/share' && req.method === 'POST') return await share(req, env);
    return json({ error: 'Not found' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    if (e instanceof SyntaxError) return json({ error: 'Request body is not valid JSON' }, 400);
    console.error(e);
    return json({ error: 'Server error' }, 500);
  }
}
