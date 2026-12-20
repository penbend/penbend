import { parse, type TemplateChildNode } from '@vue/compiler-dom';
import postcss from 'postcss';

export type Token = { name: string; value: string; path: string; line: number }
export type Entry = {
    name: string
    path: string
    type: 'page' | 'component' | 'css'
    exportName?: string
    uses: string[]
    tokens: Token[]
}

const ignored = new Set([
    'node_modules',
    'vendor',
    'dist',
    'storage',
    'build',
    'coverage',
    'target',
    'out',
]);
export function canIndex(path: string) {
    return /\.(vue|css)$/i.test(path) && canPreview(path);
}
export function indexable(path: string) {
    return canIndex(path) || (/\.[jt]sx$/.test(path) && canPreview(path) && ! /\.(test|spec|stories)\.[jt]sx$/.test(path));
}
export async function inspectFile(path: string, text: string) {
    const item = catalogFile(path, text);
    if (/\.[jt]sx$/.test(path)) {
        const { reactComponent } = await import('../react/inspect.ts');
        const component = reactComponent(text);
        if (! component) return;
        item.exportName = component.name;
    }
    return item;
}
export function canPreview(path: string) {
    const parts = path.toLowerCase().split(/[\\/]/);
    return (
        /\.(vue|css|js|ts|jsx|tsx)$/i.test(path) &&
        parts.every((s) => s && ! s.startsWith('.') && ! ignored.has(s))
    );
}

function pagePath(path: string) {
    const sections = path.toLowerCase().split('/');
    if (sections.some((n) => ['components', 'partials', 'stories', 'layouts'].includes(n))) return false;
    return /^page\.(vue|tsx|jsx)$/.test(sections.at(- 1)!) || sections.some((n) => n === 'pages' || n === 'views');
}
export function catalogFile(path: string, source: string): Entry {
    const tokens: Token[] = [];
    const name = path.split('/').at(- 1)!;
    const uses = new Set<string>();
    const type = /\.css$/i.test(name) ? 'css' : pagePath(path) ? 'page' : 'component';
    function css(text: string, offset: number) {
        postcss.parse(text).walkDecls(/^--/, (d) => {
            tokens.push({
                name: d.prop,
                value: d.value,
                path,
                line: offset + (d.source?.start?.line ?? 1),
            });
        });
    }
    function visit(nodes: TemplateChildNode[]) {
        for (const n of nodes) {
            if (n.type !== 1) continue;
            if (/^[A-Z]|-/.test(n.tag)) uses.add(n.tag);
            visit(n.children);
        }
    }
    if (type === 'css') css(source, 0);
    else if (/\.[jt]sx$/.test(name)) {
        for (const [, tag] of source.matchAll(/<([A-Z]\w*)[\s/>]/g)) uses.add(tag);
    } else {
        const ast = parse(source, { parseMode: 'sfc' });
        for (const n of ast.children) {
            if (n.type !== 1) continue;
            if (n.tag === 'template') visit(n.children);
            if (n.tag === 'style' && n.children[0]?.type === 2) {
                css(n.children[0].content, n.children[0].loc.start.line - 1);
            }
        }
    }
    return { name, path, type, uses: [...uses], tokens };
}
export function resolveColor(token: Token, tokens: Token[]) {
    const seen = new Set<string>();
    let value = token.value.trim();
    while (value.startsWith('var(')) {
        const name = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
        if (! name || seen.has(name)) return;
        const choices = tokens.filter((t) => t.name === name);
        if (choices.length !== 1) return;
        seen.add(name);
        value = choices[0].value.trim();
    }
    if (/^#[\da-f]{6}$/i.test(value)) return value;
    if (/^#[\da-f]{3}$/i.test(value)) return '#' + [...value.slice(1)].map((c) => c + c).join('');
}
