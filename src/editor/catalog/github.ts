import { canPreview, type Entry, indexable, inspectFile } from '../../frameworks/shared/scan.ts';

export type GitHubAccess = { file: string; repositoryId: number; revision: string }
async function request<T>(access: GitHubAccess, revision: string, path?: string): Promise<T> {
    const res = await fetch('/api/files/' + encodeURIComponent(access.file) + '/github', {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN':
                document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')?.content ?? '',
        },
        body: JSON.stringify({ repository_id: access.repositoryId, revision, path }),
    });
    const data = await res.json().catch(() => ({}));
    if (! res.ok) throw Error(data.message || 'Unable to load the GitHub project.');
    return data;
}
export async function githubFile(repo: string, sha: string, path: string, access?: GitHubAccess) {
    if (
        ! /^[A-Za-z0-9][A-Za-z0-9-]*\/[\w-][\w.-]*$/.test(repo) ||
        ! /^[0-9a-f]{40}$/.test(sha) ||
        ! canPreview(path) ||
        ! path.startsWith(repo.split('/')[1] + '/')
    )
        throw Error('Invalid GitHub source.');
    if (access) {
        const { text } = await request<{ text: string }>(
            access,
            sha,
            path.slice(repo.split('/')[1].length + 1),
        );
        return text;
    }
    const url =
        'https://raw.githubusercontent.com/' +
        repo +
        '/' +
        sha +
        '/' +
        path.split('/').slice(1).map(encodeURIComponent).join('/');
    const result = await fetch(url, { credentials: 'omit' });
    if (! result.ok) throw Error('GitHub could not read ' + path);
    const text = await result.text();
    if (text.length > 2000000) throw Error('Source file is too large.');
    return text;
}

// Fetch a public tree once and pin every raw file to the same commit.
export async function githubProject(
    repo: string,
    progress: (value: string) => void,
    access?: GitHubAccess,
) {
    if (! /^[\w-]+\/[\w.-]+$/.test(repo)) throw Error('Use owner/repository.');
    if (access) {
        const { paths } = await request<{ paths: string[] }>(access, access.revision);
        return loadSources(repo, access.revision, paths.filter(canPreview), progress, access);
    }
    const root = 'https://api.github.com/repos/' + repo;
    async function get(path: string) {
        const res = await fetch(root + path, { credentials: 'omit' });
        if (! res.ok) throw Error('GitHub could not open this public repository (' + res.status + ').');
        return res.json();
    }
    const head = await get('/commits/HEAD');
    if (! /^[0-9a-f]{40}$/.test(head.sha)) throw Error('Invalid GitHub revision.');
    const tree = await get('/git/trees/' + head.commit.tree.sha + '?recursive=1');
    if (tree.truncated)
        throw Error('This repository is too large to browse from GitHub. Register a local checkout.');
    const selected = tree.tree.filter(
        (f: { path: string; type: string; size: number }) =>
            f.type === 'blob' && canPreview(f.path) && f.size <= 2_000_000,
    );
    if (
        selected.length > 350 ||
        selected.reduce((sum: number, f: { size: number }) => sum + f.size, 0) > 12_000_000
    )
        throw Error('Register a local checkout for this large repository.');
    return loadSources(
        repo,
        head.sha,
        selected.map((f: { path: string }) => f.path),
        progress,
    );
}
async function loadSources(
    repo: string,
    revision: string,
    selected: string[],
    progress: (value: string) => void,
    access?: GitHubAccess,
) {
    const sources = new Map<string, string>();
    const list: Entry[] = [];
    let missed = 0,
        next = 0;
    async function worker() {
        while (next < selected.length) {
            const f = selected[next ++];
            const path = repo.split('/')[1] + '/' + f;
            const text = await githubFile(repo, revision, path, access);
            sources.set(path, text);
            if (indexable(path)) {
                try {
                    const item = await inspectFile(path, text);
                    if (item) list.push(item);
                } catch {
                    missed ++;
                }
            }
            progress('Reading GitHub · ' + sources.size + ' / ' + selected.length);
        }
    }
    await Promise.all(Array.from({ length: 5 }, worker));
    return {
        list: list.sort((a, b) => a.path.localeCompare(b.path)),
        sources,
        missed,
        revision,
    };
}
