import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

function locate(address: string, file: string): string | undefined {
    if (/^\.{0,2}\//.test(address)) {
        return resolve(dirname(file), address);
    }

    for (let folder = dirname(file); ; folder = dirname(folder)) {
        const path = join(folder, 'node_modules', address);

        if (existsSync(path)) {
            return path;
        }

        if (folder === dirname(folder)) {
            return undefined;
        }
    }
}

// The text of a stylesheet with the text of the files that it imports. A project often keeps its
// tokens in a file of their own, or in a package.
export async function importedCss(
    file: string,
    text: string,
    seen: Set<string> = new Set(),
): Promise<string> {
    const texts = [text];
    seen.add(file);

    for (const [, address] of text.matchAll(/@import\s+(?:url\(\s*)?["']([^"']+\.css)["']/g)) {
        const path = locate(address, file);

        if (path && ! seen.has(path)) {
            const imported = await readFile(path, 'utf8').catch(() => '');
            texts.push(await importedCss(path, imported, seen));
        }
    }

    return texts.join('\n');
}

// The tokens that the project itself declares. The compiled stylesheet also has those of Tailwind.
export function declaredTokens(css: string): Set<string> {
    return new Set(
        Array.from(css.matchAll(/(--[a-z][\w-]*)\s*:/gi), ([, name]) => name).filter(
            (name) => ! /^--(?:tw|animate|breakpoint)-/.test(name),
        ),
    );
}

// Tailwind only keeps the tokens that a page uses. A person can choose each token of the project, so
// use them all in a rule that matches no element.
export function keepTokens(names: Set<string>): string {
    const uses = Array.from(names, (name) => 'var(' + name + ')').join(' ');

    return names.size ? '\npenbend-tokens{--used:' + uses + '}\n' : '';
}
