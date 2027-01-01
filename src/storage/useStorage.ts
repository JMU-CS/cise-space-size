import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { applyChanges, extractAnnotations, fromAnnotationsFile, toAnnotationsFile, type Changes } from '../annotations';
import type { Config, SpaceData } from '../types';
import {
  githubClientId, githubHandleRedirect, githubLoad, githubLogin, githubLogout, githubSave, githubShare, githubStatus, githubToken,
  SignedOutError, type GitHubStatus, type SaveFile,
} from './github';
import { solidInit, solidLoad, solidLogin, solidLogout, solidSave } from './solid';

export type Source =
  | { kind: 'file' }
  | { kind: 'github'; ref: string }
  | { kind: 'solid'; url: string };

/** What was last loaded or saved: a whole space.json (GitHub), or changes to the app's own (Solid). */
export type Base = { data?: SpaceData; changes?: Changes };

export type Message = { kind: 'info' | 'success' | 'error'; text: string; href?: string; linkText?: string };

/** A file the user wants to propose alongside their edits, e.g. a new floor plan image or room shapes. */
export type Attachment = { id: string; file: File; path: string };

export type StorageState = {
  ready: boolean;
  busy: string | null;
  message: Message | null;
  clearMessage: () => void;
  /** Where the rooms currently shown were loaded from. */
  source: Source;
  unsaved: number;
  downloadSpaceJson: () => void;
  discardEdits: () => void;

  github: {
    /** Why GitHub can't be used, if it can't. */
    unavailable: string | null;
    upstream: string;
    /** Path of space.json in the repository. */
    path: string;
    signedIn: boolean;
    status: GitHubStatus | null;
    /** True after a save when there are changes the upstream doesn't have yet. */
    askShare: boolean;
    attachments: Attachment[];
  };
  githubSignIn: () => void;
  githubSignOut: () => void;
  githubSave: () => void;
  githubLoad: () => void;
  githubCheckShare: () => void;
  githubOpenPullRequest: (title: string, body: string) => void;
  dismissShare: () => void;
  addAttachments: (files: FileList | File[]) => void;
  setAttachmentPath: (id: string, path: string) => void;
  removeAttachment: (id: string) => void;

  solid: { unavailable: string | null; webId: string | null; issuers: string[] };
  solidSignIn: (issuer: string) => void;
  solidSignOut: () => void;
  solidSave: () => void;
  solidLoad: () => void;
};

export const StorageContext = createContext<StorageState | null>(null);

export function useStorageContext(): StorageState {
  const ctx = useContext(StorageContext);
  if (!ctx) throw new Error('useStorageContext must be used inside StorageContext');
  return ctx;
}

const LAST_SOURCE_KEY = 'CISE_LAST_SOURCE';

// Sign-in redirects must be handled exactly once per page load (StrictMode runs effects twice).
// GitHub goes first and removes its ?code from the URL so the Solid client doesn't try to use it.
let authOnce: Promise<{ webId: string | null; errors: string[] }> | null = null;
function initAuth() {
  authOnce ??= (async () => {
    const errors: string[] = [];
    try {
      if (await githubHandleRedirect()) localStorage.setItem(LAST_SOURCE_KEY, 'github');
    } catch (e) {
      errors.push(String((e as Error).message ?? e));
    }
    let webId: string | null = null;
    try {
      webId = await solidInit();
    } catch (e) {
      errors.push(`Solid sign-in: ${(e as Error).message ?? e}`);
    }
    return { webId, errors };
  })();
  return authOnce;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Where a proposed file goes in the repository unless the user changes it. */
function defaultPath(name: string, spaceJsonPath: string): string {
  const dir = spaceJsonPath.includes('/') ? spaceJsonPath.slice(0, spaceJsonPath.lastIndexOf('/')) : '';
  if (name === 'space.json') return spaceJsonPath;
  if (/\.(jpe?g|png|gif|webp|svg|pdf)$/i.test(name)) return `${dir ? `${dir}/` : ''}jpg-src/${name}`;
  return `${dir ? `${dir}/` : ''}${name}`;
}

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function useStorage({ data, config, current, pending, unsaved, setBase, clearEdits }: {
  data: SpaceData | null;
  config: Config | null;
  /** space.json with the loaded changes and unsaved edits applied. */
  current: SpaceData | null;
  /** The loaded changes (if from Solid) and unsaved edits, i.e. what GitHub may not have. */
  pending: Changes;
  unsaved: number;
  setBase: (base: Base | null) => void;
  clearEdits: () => void;
}): StorageState {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [source, setSource] = useState<Source>({ kind: 'file' });
  const [token, setToken] = useState<string | null>(githubToken);
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [askShare, setAskShare] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [webId, setWebId] = useState<string | null>(null);

  const gh = config?.github;
  const spaceJsonPath = gh?.path ?? 'public/assets/space.json';
  const solidSettings = config?.solid;
  const githubUnavailable =
    !gh?.upstream ? 'Set github.upstream in public/assets/config.json to the repository to propose changes to.'
      : !githubClientId ? 'Set VITE_GITHUB_CLIENT_ID (see README) to enable GitHub sign-in.'
        : null;
  const solidUnavailable = !solidSettings?.path ? 'Set solid.path in public/assets/config.json.' : null;

  const fail = useCallback((e: unknown) => {
    if (e instanceof SignedOutError) {
      setToken(null);
      setStatus(null);
      setMessage({ kind: 'info', text: e.message });
    } else {
      setMessage({ kind: 'error', text: String((e as Error)?.message ?? e) });
    }
  }, []);

  /** Runs an async operation with a busy indicator and error reporting. */
  const run = useCallback(async (label: string, op: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try {
      await op();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  }, [fail]);

  useEffect(() => {
    initAuth().then(({ webId, errors }) => {
      setWebId(webId);
      setToken(githubToken());
      if (errors.length) setMessage({ kind: 'error', text: errors.join(' ') });
      setReady(true);
    });
  }, []);

  // who is signed in to GitHub, and the state of their branch and pull request
  useEffect(() => {
    if (!token || githubUnavailable) { setStatus(null); return; }
    let stale = false;
    githubStatus().then(s => { if (!stale) setStatus(s); }).catch(e => { if (!stale) fail(e); });
    return () => { stale = true; };
  }, [token, githubUnavailable, fail]);

  const loadGithub = useCallback(() => run('Loading from GitHub…', async () => {
    const res = await githubLoad(spaceJsonPath);
    localStorage.setItem(LAST_SOURCE_KEY, 'github');
    if (res.content === null) {
      setMessage({ kind: 'error', text: `${spaceJsonPath} wasn't found on ${res.ref}.` });
      return;
    }
    setBase({ data: JSON.parse(res.content) as SpaceData });
    setSource({ kind: 'github', ref: res.ref });
    setMessage({
      kind: 'info',
      text: res.fromBranch
        ? `Loaded your saved changes from ${res.ref}.`
        : `Loaded the latest rooms from ${res.ref}.`,
    });
  }), [run, setBase, spaceJsonPath]);

  const loadSolid = useCallback(() => run('Loading from your pod…', async () => {
    if (!solidSettings) return;
    const file = await solidLoad(solidSettings.path);
    localStorage.setItem(LAST_SOURCE_KEY, 'solid');
    if (!file) {
      setMessage({ kind: 'info', text: 'Nothing saved in your pod yet. Save to create it.' });
      return;
    }
    setBase({ changes: fromAnnotationsFile(file) });
    setSource({ kind: 'solid', url: solidSettings.path });
    setMessage({ kind: 'info', text: `Loaded the changes saved to your pod on ${new Date(file.updated).toLocaleString()}.` });
  }), [run, setBase, solidSettings]);

  // once signed in, show what was last saved (whichever store was used last)
  const autoLoaded = useRef(false);
  useEffect(() => {
    if (!ready || !data || !config || autoLoaded.current) return;
    if (token && !githubUnavailable && !status) return; // still checking GitHub
    const last = localStorage.getItem(LAST_SOURCE_KEY);
    const useGithub = status && (status.ahead > 0 || last === 'github' || !webId);
    const useSolid = webId && !solidUnavailable && (last === 'solid' || !status);
    if (!useGithub && !useSolid) return;
    autoLoaded.current = true;
    if (useGithub) loadGithub(); else loadSolid();
  }, [ready, data, config, token, githubUnavailable, status, webId, solidUnavailable, loadGithub, loadSolid]);

  const saved = (base: Base, src: Source) => {
    setBase(base);
    clearEdits();
    setSource(src);
    localStorage.setItem(LAST_SOURCE_KEY, src.kind);
  };

  const githubSaveNow = () => run('Saving to GitHub…', async () => {
    if (!current) return;
    // a proposed replacement space.json (e.g. new room shapes) gets the edits applied on top of it
    const replacement = attachments.find(a => a.path === spaceJsonPath);
    let baseText: string | null;
    if (replacement) {
      baseText = await replacement.file.text();
    } else {
      baseText = (await githubLoad(spaceJsonPath)).content;
    }
    if (baseText === null) throw new Error(`${spaceJsonPath} wasn't found in ${gh?.upstream}`);
    let base: SpaceData;
    try {
      base = JSON.parse(baseText) as SpaceData;
    } catch {
      throw new Error(`${replacement ? replacement.file.name : spaceJsonPath} isn't valid JSON`);
    }
    const edited = applyChanges(base, pending);
    // the replacement may predate the stewards and labels shown, so it gets all of them
    const annotated = applyChanges(edited.data, replacement ? extractAnnotations(current) : null);
    const next = annotated.data, changed = edited.changed + annotated.changed;

    const files: SaveFile[] = [];
    if (changed > 0 || replacement) files.push({ path: spaceJsonPath, content: JSON.stringify(next, null, 4) + '\n' });
    for (const a of attachments) {
      if (a.path === spaceJsonPath) continue;
      files.push({ path: a.path, content: await readBase64(a.file), encoding: 'base64' });
    }
    if (files.length === 0) {
      saved({ data: next }, { kind: 'github', ref: status?.branch ?? 'GitHub' });
      setMessage({ kind: 'info', text: 'GitHub already has these changes; nothing to save.' });
      return;
    }
    const parts = [
      changed > 0 ? `update ${plural(changed, 'room')}` : '',
      replacement ? 'propose a new space.json' : '',
      attachments.filter(a => a.path !== spaceJsonPath).length ? `add ${attachments.filter(a => a.path !== spaceJsonPath).map(a => a.path).join(', ')}` : '',
    ].filter(Boolean);
    const summary = parts.join('; ');
    const result = await githubSave(files, summary.charAt(0).toUpperCase() + summary.slice(1));
    saved({ data: next }, { kind: 'github', ref: result.branch });
    setAttachments([]);
    setStatus(s => (s ? { ...s, branchUrl: result.branchUrl, ahead: result.ahead, pr: result.pr } : s));
    setAskShare(result.ahead > 0 && !result.pr);
    setMessage({
      kind: 'success',
      text: result.pr
        ? `Saved to ${result.branch}; your pull request #${result.pr.number} now includes it.`
        : `Saved to ${result.branch}.`,
      href: result.commitUrl,
      linkText: 'View commit',
    });
  });

  const githubCheckShare = () => run('Checking what can be shared…', async () => {
    const s = await githubStatus();
    setStatus(s);
    setAskShare(s.ahead > 0 && !s.pr);
    if (s.pr) setMessage({ kind: 'info', text: `Your pull request #${s.pr.number} is already open.`, href: s.pr.html_url, linkText: 'View pull request' });
    else if (s.ahead === 0) setMessage({ kind: 'info', text: 'You have no saved changes to share. Save first.' });
  });

  const githubOpenPullRequest = (title: string, body: string) => run('Opening a pull request…', async () => {
    const { pr, created } = await githubShare(title, body);
    setStatus(s => (s ? { ...s, pr } : s));
    setAskShare(false);
    setMessage({
      kind: 'success',
      text: created ? `Opened pull request #${pr.number} on ${gh?.upstream}.` : `Your pull request #${pr.number} is already open.`,
      href: pr.html_url,
      linkText: 'View pull request',
    });
  });

  const solidSaveNow = () => run('Saving to your pod…', async () => {
    if (!data || !current || !solidSettings) return;
    const file = toAnnotationsFile(data, current);
    const url = await solidSave(solidSettings.path, file);
    saved({ changes: fromAnnotationsFile(file) }, { kind: 'solid', url });
    setMessage({ kind: 'success', text: 'Saved to your pod.', href: url, linkText: 'Open file' });
  });

  const downloadSpaceJson = () => {
    if (!current) return;
    const blob = new Blob([JSON.stringify(current, null, 4) + '\n'], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'space.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const discardEdits = () => {
    if (window.confirm(`Discard unsaved changes to ${plural(unsaved, 'room')}?`)) clearEdits();
  };

  return {
    ready, busy, message, clearMessage: () => setMessage(null), source, unsaved, downloadSpaceJson, discardEdits,
    github: {
      unavailable: githubUnavailable,
      upstream: gh?.upstream ?? '',
      path: spaceJsonPath,
      signedIn: !!token,
      status,
      askShare,
      attachments,
    },
    githubSignIn: () => { githubLogin().catch(fail); },
    githubSignOut: () => {
      githubLogout();
      setToken(null);
      setStatus(null);
      setAskShare(false);
      if (source.kind === 'github') { setBase(null); setSource({ kind: 'file' }); }
    },
    githubSave: githubSaveNow,
    githubLoad: loadGithub,
    githubCheckShare,
    githubOpenPullRequest,
    dismissShare: () => setAskShare(false),
    addAttachments: files => setAttachments(prev => [
      ...prev,
      ...Array.from(files).map(file => ({ id: crypto.randomUUID(), file, path: defaultPath(file.name, spaceJsonPath) })),
    ]),
    setAttachmentPath: (id, path) => setAttachments(prev => prev.map(a => (a.id === id ? { ...a, path } : a))),
    removeAttachment: id => setAttachments(prev => prev.filter(a => a.id !== id)),
    solid: { unavailable: solidUnavailable, webId, issuers: solidSettings?.issuers ?? [] },
    solidSignIn: issuer => { solidLogin(issuer).catch(fail); },
    solidSignOut: () => {
      solidLogout().then(() => {
        setWebId(null);
        if (source.kind === 'solid') { setBase(null); setSource({ kind: 'file' }); }
      }).catch(fail);
    },
    solidSave: solidSaveNow,
    solidLoad: loadSolid,
  };
}
