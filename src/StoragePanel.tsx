import { useState } from 'react';
import './FloorInfo.css';
import { useStorageContext } from './storage/useStorage';

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function StoragePanel() {
    const s = useStorageContext();
    const { github, solid } = s;
    // config.json may load after this panel mounts, so default to its first issuer until the user types
    const [typedIssuer, setIssuer] = useState<string | null>(null);
    const issuer = typedIssuer ?? solid.issuers[0] ?? '';
    const [prTitle, setPrTitle] = useState('Update room stewards and labels');
    const [prBody, setPrBody] = useState('');
    const disabled = !!s.busy || !s.ready;

    const sourceText =
        s.source.kind === 'github' ? `GitHub: ${github.upstream} (${s.source.ref})`
            : s.source.kind === 'solid' ? 'your Solid pod'
                : 'space.json shipped with the app';

    return <article className="controls storage-panel">
        <dl className="controls-summary">
            <dt>Showing</dt>
            <dd>{sourceText}</dd>
            <dt>Unsaved</dt>
            <dd>{s.unsaved ? `${plural(s.unsaved, 'room')} (kept in this browser)` : 'nothing'}</dd>
        </dl>
        <div className="d-flex gap-2 flex-wrap my-2">
            <button type="button" className="btn btn-sm btn-outline-secondary" onClick={s.downloadSpaceJson}>Download space.json</button>
            <button type="button" className="btn btn-sm btn-outline-danger" disabled={s.unsaved === 0} onClick={s.discardEdits}>Discard unsaved</button>
        </div>

        {s.busy && <div className="alert alert-secondary py-1 px-2 small mb-2">
            <span className="spinner-border spinner-border-sm me-2" role="status" />{s.busy}
        </div>}
        {s.message && <div className={`alert py-1 px-2 small mb-2 d-flex gap-2 align-items-start alert-${s.message.kind === 'error' ? 'danger' : s.message.kind === 'success' ? 'success' : 'info'}`}>
            <span className="flex-grow-1">
                {s.message.text}{' '}
                {s.message.href && <a href={s.message.href} target="_blank" rel="noreferrer">{s.message.linkText ?? 'Open'}</a>}
            </span>
            <button type="button" className="btn-close btn-sm" aria-label="Dismiss" onClick={s.clearMessage} />
        </div>}

        <section className="storage-section">
            <h6>GitHub</h6>
            {github.unavailable ? <p className="small text-muted mb-0">{github.unavailable}</p>
                : !github.signedIn ? <>
                    <p className="small text-muted mb-1">
                        Sign in to propose your changes to <code>{github.upstream}</code>. Signing in only shares your public
                        GitHub profile; the app can't change anything in your account.
                    </p>
                    <button type="button" className="btn btn-sm btn-dark" disabled={disabled} onClick={s.githubSignIn}>Sign in with GitHub</button>
                </>
                    : !github.status ? <p className="small text-muted mb-0">Checking your GitHub sign-in…</p>
                    : <>
                        <p className="small mb-1">
                            Signed in as <strong>{github.status.login}</strong>. Saving commits to the branch{' '}
                            {github.status.branchUrl
                                ? <a href={github.status.branchUrl} target="_blank" rel="noreferrer"><code>{github.status.branch}</code></a>
                                : <code>{github.status.branch}</code>}{' '}
                            on <code>{github.upstream}</code>, credited to you.
                        </p>

                        <details className="attachments mb-2" open={github.attachments.length > 0}>
                            <summary className="small">Also propose files ({github.attachments.length})</summary>
                            <p className="small text-muted mb-1">
                                For example a newer floor plan image, or a <code>space.json</code> with updated room shapes
                                (your steward and label edits are applied on top of it).
                            </p>
                            <input type="file" multiple className="form-control form-control-sm mb-1" aria-label="Choose files to propose"
                                onChange={e => { if (e.target.files) s.addAttachments(e.target.files); e.target.value = ''; }} />
                            {github.attachments.map(a => (
                                <div key={a.id} className="d-flex gap-1 align-items-center mb-1">
                                    <span className="small text-truncate" style={{ maxWidth: '9em' }} title={a.file.name}>{a.file.name}</span>
                                    <span className="small text-muted">→</span>
                                    <input className="form-control form-control-sm" value={a.path} aria-label={`Repository path for ${a.file.name}`}
                                        onChange={e => s.setAttachmentPath(a.id, e.target.value)} />
                                    <button type="button" className="btn-close btn-sm" aria-label={`Remove ${a.file.name}`} onClick={() => s.removeAttachment(a.id)} />
                                </div>
                            ))}
                        </details>

                        <div className="d-flex gap-2 flex-wrap">
                            <button type="button" className="btn btn-sm btn-primary" disabled={disabled} onClick={s.githubSave}>Save to GitHub</button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={disabled} onClick={s.githubLoad}>Load</button>
                            <button type="button" className="btn btn-sm btn-outline-primary" disabled={disabled} onClick={s.githubCheckShare}>Share…</button>
                            <button type="button" className="btn btn-sm btn-link" onClick={s.githubSignOut}>Sign out</button>
                        </div>
                        {github.status.pr && <p className="small mt-1 mb-0">
                            Your pull request <a href={github.status.pr.html_url} target="_blank" rel="noreferrer">#{github.status.pr.number}</a> is open;
                            new saves are added to it automatically.
                        </p>}
                        {github.askShare && <div className="share-prompt mt-2">
                            <p className="small mb-1">
                                Ready to share your saved changes ({plural(github.status.ahead, 'commit')}) with the maintainers
                                of <code>{github.upstream}</code>? This opens a pull request for them to review.
                            </p>
                            <input className="form-control form-control-sm mb-1" value={prTitle} onChange={e => setPrTitle(e.target.value)} aria-label="Pull request title" />
                            <textarea className="form-control form-control-sm mb-1" rows={2} placeholder="Optional note for the maintainers"
                                value={prBody} onChange={e => setPrBody(e.target.value)} aria-label="Pull request description" />
                            <div className="d-flex gap-2">
                                <button type="button" className="btn btn-sm btn-success" disabled={disabled || !prTitle.trim()}
                                    onClick={() => s.githubOpenPullRequest(prTitle.trim(), prBody.trim())}>Open pull request</button>
                                <button type="button" className="btn btn-sm btn-outline-secondary" onClick={s.dismissShare}>Not yet</button>
                            </div>
                        </div>}
                    </>}
        </section>

        <section className="storage-section">
            <h6>Solid pod</h6>
            {solid.unavailable ? <p className="small text-muted mb-0">{solid.unavailable}</p>
                : !solid.webId ? <form className="d-flex gap-2 flex-wrap" onSubmit={e => { e.preventDefault(); if (issuer) s.solidSignIn(issuer); }}>
                    <input className="form-control form-control-sm flex-grow-1" style={{ minWidth: '14em', width: 'auto' }} list="solid-issuers"
                        value={issuer} onChange={e => setIssuer(e.target.value)} placeholder="https://your-identity-provider" aria-label="Solid identity provider" />
                    <datalist id="solid-issuers">
                        {solid.issuers.map(i => <option key={i} value={i} />)}
                    </datalist>
                    <button type="submit" className="btn btn-sm btn-dark" disabled={disabled || !issuer}>Sign in to pod</button>
                </form>
                    : <>
                        <p className="small mb-1 text-truncate" title={solid.webId}>Signed in as <a href={solid.webId} target="_blank" rel="noreferrer">{solid.webId}</a></p>
                        <div className="d-flex gap-2 flex-wrap">
                            <button type="button" className="btn btn-sm btn-primary" disabled={disabled} onClick={s.solidSave}>Save to pod</button>
                            <button type="button" className="btn btn-sm btn-outline-secondary" disabled={disabled} onClick={s.solidLoad}>Load</button>
                            <button type="button" className="btn btn-sm btn-link" onClick={s.solidSignOut}>Sign out</button>
                        </div>
                    </>}
        </section>
    </article>
}

export default StoragePanel;
