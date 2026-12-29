import type { Info } from './files';

interface Report {
    version: string;
    system: string;
    projects: Pick<Info['projects'][number], 'name' | 'root' | 'stack'>[];
    errors: string[];
}

const longestError = 1500;

// An error can name a folder, and a folder often has the name of a person.
function withoutFolders(text: string, projects: Report['projects']): string {
    const roots = projects.flatMap(({ root }) => (root ? [root + '/'] : []));
    const local = roots.reduce((result, root) => result.replaceAll(root, ''), text);

    return local.replace(/(?:\/Users|\/home|\b[A-Z]:\\Users)[\\/][^\\/\s]+/g, '~');
}

// A new issue with what Penbend knows. The person reads it on GitHub before it goes out.
export function reportAddress({ version, system, projects, errors }: Report): string {
    const address = new URL('https://github.com/penbend/penbend/issues/new');
    const lines = errors.map((error) => withoutFolders(error, projects));
    const known = {
        template: 'bug.yml',
        version,
        system,
        project: [...new Set(projects.map(({ stack }) => stack))].filter(Boolean).join(', '),
        error: [...new Set(lines)].join('\n').slice(0, longestError),
    };

    for (const [name, value] of Object.entries(known)) {
        if (value) {
            address.searchParams.set(name, value);
        }
    }

    return address.href;
}
