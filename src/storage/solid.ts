/**
 * Solid pod sign-in and storage.
 *
 * Sign-in uses Inrupt's browser client, which runs the OIDC authorization code
 * flow with PKCE (and DPoP-bound tokens) entirely in the browser. The app keeps
 * one JSON document in the pod with every room's stewards and labels.
 */
import {
  fetch as solidFetch,
  getDefaultSession,
  handleIncomingRedirect,
  login,
  logout,
} from '@inrupt/solid-client-authn-browser';
import { getPodUrlAll } from '@inrupt/solid-client';
import type { AnnotationsFile } from '../annotations';

const redirectUrl = () => window.location.origin + window.location.pathname;

let initOnce: Promise<string | null> | null = null;

/**
 * Finishes a sign-in redirect, or silently restores an earlier session.
 * Returns the WebID if signed in. Safe to call more than once.
 */
export function solidInit(): Promise<string | null> {
  initOnce ??= handleIncomingRedirect({ url: window.location.href, restorePreviousSession: true })
    .then(info => (info?.isLoggedIn ? info.webId ?? null : null));
  return initOnce;
}

export function solidLogin(oidcIssuer: string): Promise<void> {
  return login({ oidcIssuer, redirectUrl: redirectUrl(), clientName: 'CISE Space Size' });
}

export async function solidLogout(): Promise<void> {
  await logout();
  initOnce = Promise.resolve(null);
}

export const solidWebId = () => getDefaultSession().info.webId ?? null;

/** URL of the annotations document in the user's (first) pod. */
export async function annotationsUrl(path: string): Promise<string> {
  const webId = solidWebId();
  if (!webId) throw new Error('Not signed in to a Solid pod');
  const pods = await getPodUrlAll(webId, { fetch: solidFetch });
  // fall back to the WebID's origin for providers whose profile doesn't list a storage
  const root = pods[0] ?? new URL('/', webId).href;
  return new URL(path, root.endsWith('/') ? root : root + '/').href;
}

export async function solidLoad(path: string): Promise<AnnotationsFile | null> {
  const url = await annotationsUrl(path);
  const res = await solidFetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Couldn't read ${url} from your pod (${res.status} ${res.statusText})`);
  return res.json();
}

export async function solidSave(path: string, file: AnnotationsFile): Promise<string> {
  const url = await annotationsUrl(path);
  // Solid servers create any missing parent containers on PUT
  const res = await solidFetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(file, null, 2),
  });
  if (!res.ok) throw new Error(`Couldn't save to ${url} in your pod (${res.status} ${res.statusText})`);
  return url;
}
