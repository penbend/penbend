import { canPreview, type Entry, indexable, inspectFile } from '../../frameworks/shared/scan.ts';

export interface GitHubAccess {
    file: string;
    repositoryId: number;
    revision: string;
}

async function request<T>(access: GitHubAccess, revision: string, path?: string): Promise<T> {
    const response = await fetch('/api/files/' + encodeURIComponent(access.file) + '/github', {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'X-CSRF-TOKEN':
                document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')?.content ?? '',
        },
        body: JSON.stringify({ repository_id: access.repositoryId, revision, path }),
    });
    const data = await response.json().catch(() => ({}));

    if (! response.ok) {
        throw new Error(data.message || 'Unable to load the GitHub project.');
    }

    return data;
}

export async function githubFile(
    repo: string,
    sha: string,
    path: string,
    access?: GitHubAccess,
): Promise<string> {
    if (
        ! /^[A-Za-z0-9][A-Za-z0-9-]*\/[\w-][\w.-]*$/.test(repo) ||
        ! /^[0-9a-f]{40}$/.test(sha) ||
        ! canPreview(path) ||
        ! path.startsWith(repo.split('/')[1] + '/')
    ) {
        throw new Error('Invalid GitHub source.');
    }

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

    if (! result.ok) {
        throw new Error('GitHub could not read ' + path);
    }

    const text = await result.text();

    if (text.length > 2000000) {
        throw new Error('Source file is too large.');
    }

    return text;
}

// Fetch a public tree once and pin every raw file to the same commit.
export async function githubProject(
    repo: string,
    progress: (value: string) => void,
    access?: GitHubAccess,
): Promise<{ list: Entry[]; sources: Map<string, string>; missed: number; revision: string }> {
    if (! /^[\w-]+\/[\w.-]+$/.test(repo)) {
        throw new Error('Use owner/repository.');
    }

    if (access) {
        const { paths } = await request<{ paths: string[] }>(access, access.revision);

        return loadSources(repo, access.revision, paths.filter(canPreview), progress, access);
    }

    const root = 'https://api.github.com/repos/' + repo;

    async function get<Result>(path: string): Promise<Result> {
        const response = await fetch(root + path, { credentials: 'omit' });

        if (! response.ok) {
            throw new Error(
                'GitHub could not open this public repository (' + response.status + ').',
            );
        }

        return response.json();
    }

    const head = await get<{ sha: string; commit: { tree: { sha: string } } }>('/commits/HEAD');

    if (! /^[0-9a-f]{40}$/.test(head.sha)) {
        throw new Error('Invalid GitHub revision.');
    }

    const tree = await get<{
        truncated: boolean;
        tree: { path: string; type: string; size: number }[];
    }>('/git/trees/' + head.commit.tree.sha + '?recursive=1');

    if (tree.truncated) {
        throw new Error(
            'This repository is too large to browse from GitHub. Register a local checkout.',
        );
    }

    const selected = tree.tree.filter(
        (file) => file.type === 'blob' && canPreview(file.path) && file.size <= 2_000_000,
    );

    if (selected.length > 350 || selected.reduce((sum, file) => sum + file.size, 0) > 12_000_000) {
        throw new Error('Register a local checkout for this large repository.');
    }

    return loadSources(
        repo,
        head.sha,
        selected.map((file) => file.path),
        progress,
    );
}

async function loadSources(
    repo: string,
    revision: string,
    selected: string[],
    progress: (value: string) => void,
    access?: GitHubAccess,
): Promise<{ list: Entry[]; sources: Map<string, string>; missed: number; revision: string }> {
    const sources = new Map<string, string>();
    const list: Entry[] = [];
    let missed = 0;
    let next = 0;

    async function worker(): Promise<void> {
        while (next < selected.length) {
            const file = selected[next++];
            const path = repo.split('/')[1] + '/' + file;
            const text = await githubFile(repo, revision, path, access);
            sources.set(path, text);

            if (indexable(path)) {
                try {
                    const item = await inspectFile(path, text);

                    if (item) {
                        list.push(item);
                    }
                } catch {
                    missed++;
                }
            }

            progress('Reading GitHub · ' + sources.size + ' / ' + selected.length);
        }
    }

    await Promise.all(Array.from({ length: 5 }, worker));

    return {
        list: list.sort((first, second) => first.path.localeCompare(second.path)),
        sources,
        missed,
        revision,
    };
}
