import { parse, type TemplateChildNode } from '@vue/compiler-dom';
import postcss from 'postcss';

import { inProject } from './projectPaths.ts';

export { inProject };

export interface Token {
    name: string;
    value: string;
    path: string;
    line: number;
}

export interface Entry {
    name: string;
    path: string;
    type: 'component' | 'page' | 'css';
    exportName?: string;
    uses: string[];
    tokens: Token[];
}

export function canIndex(path: string): boolean {
    return /\.(vue|css)$/i.test(path) && canPreview(path);
}

export function indexable(path: string): boolean {
    return (
        canIndex(path) ||
        (/\.[jt]sx$/.test(path) && canPreview(path) && ! /\.(test|spec|stories)\.[jt]sx$/.test(path))
    );
}

// A React file can export more components. The main one comes first, and only that one is a page.
export async function inspectFile(path: string, text: string): Promise<Entry[]> {
    const item = catalogFile(path, text);

    if (! /\.[jt]sx$/.test(path)) {
        return [item];
    }

    const { reactComponents } = await import('../react/inspect.ts');

    return reactComponents(text).map(({ name }, index) => ({
        ...item,
        ...(index ? { type: 'component' as const } : {}),
        exportName: name,
    }));
}

export function canPreview(path: string): boolean {
    return /\.(vue|css|js|ts|jsx|tsx)$/i.test(path) && inProject(path);
}

// Scripts and language files can hold the text of a component.
export function holdsText(path: string): boolean {
    return /\.([jt]sx?|json)$/i.test(path) && inProject(path);
}

// Code without a component, such as a router.
export function isScript(path: string): boolean {
    return (
        /\.[cm]?[jt]s$/.test(path) && canPreview(path) && ! /\.(test|spec|stories|d)\./.test(path)
    );
}

// The root component of an application, such as src/App.vue, holds its pages.
export function isRoot(path: string): boolean {
    return /(^|\/)src\/app\.(vue|tsx|jsx)$/i.test(path);
}

// A page is a component too, but it is not a part to use in another place.
export function isPage(path: string): boolean {
    const sections = path.toLowerCase().split('/');

    if (
        ! /\.(vue|tsx|jsx)$/.test(sections.at(-1)!) ||
        sections.some((section) =>
            ['components', 'partials', 'stories', 'layouts'].includes(section),
        )
    ) {
        return false;
    }

    return (
        isRoot(path) ||
        /^page\.(vue|tsx|jsx)$/.test(sections.at(-1)!) ||
        sections.some((section) => section === 'pages' || section === 'views')
    );
}

export function catalogFile(path: string, source: string): Entry {
    const tokens: Token[] = [];
    const name = path.split('/').at(-1)!;
    const uses = new Set<string>();
    const content = isPage(path) ? 'page' : 'component';
    const type = /\.css$/i.test(name) ? 'css' : content;

    function css(text: string, offset: number): void {
        postcss.parse(text).walkDecls(/^--/, (declaration) => {
            tokens.push({
                name: declaration.prop,
                value: declaration.value,
                path,
                line: offset + (declaration.source?.start?.line ?? 1),
            });
        });
    }

    function visit(nodes: TemplateChildNode[]): void {
        for (const child of nodes) {
            if (child.type !== 1) {
                continue;
            }

            if (/^[A-Z]|-/.test(child.tag)) {
                uses.add(child.tag);
            }

            visit(child.children);
        }
    }

    if (type === 'css') {
        css(source, 0);
    } else if (/\.[jt]sx$/.test(name)) {
        for (const [, tag] of source.matchAll(/<([A-Z]\w*)[\s/>]/g)) {
            uses.add(tag);
        }
    } else {
        const ast = parse(source, { parseMode: 'sfc' });

        for (const currentChild of ast.children) {
            if (currentChild.type !== 1) {
                continue;
            }

            if (currentChild.tag === 'template') {
                visit(currentChild.children);
            }

            if (currentChild.tag === 'style' && currentChild.children[0]?.type === 2) {
                css(currentChild.children[0].content, currentChild.children[0].loc.start.line - 1);
            }
        }
    }

    return { name, path, type, uses: [...uses], tokens };
}

export function resolveColor(token: Token, tokens: Token[]): string | undefined {
    const seen = new Set<string>();
    let value = token.value.trim();

    while (value.startsWith('var(')) {
        const name = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];

        if (! name || seen.has(name)) {
            return;
        }

        const choices = tokens.filter((token) => token.name === name);

        if (choices.length !== 1) {
            return;
        }

        seen.add(name);
        value = choices[0].value.trim();
    }

    if (/^#[\da-f]{6}$/i.test(value)) {
        return value;
    }

    if (/^#[\da-f]{3}$/i.test(value)) {
        return '#' + [...value.slice(1)].map((character) => character + character).join('');
    }
}
