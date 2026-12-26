// A script in the page. An HTML parser can read these characters in a text as the start or the end
// of a script.
function script(source: string | { module: string }): string {
    const module = typeof source !== 'string';
    const code = (module ? source.module : source).replace(/<(?=!--|\/?script)/gi, '\\x3C');

    return `<script${module ? ' type="module"' : ''}>${code}\n</script>`;
}

// Put changed components in a document that already has all other code.
export function documentWith(
    document: string,
    parts: { path: string; code: string }[],
    main?: string,
): string {
    const patches = parts.map(({ path, code }) => `[${JSON.stringify(path)},${code}]`);
    const start = document.indexOf('<script');

    return (
        document.slice(0, start) +
        script(
            `window.$canvasPatches=[${patches.join(',')}];window.$canvasMain=${JSON.stringify(main)};`,
        ) +
        document.slice(start)
    );
}

// A project bundle is a module, because a start file can wait at its top level.
export function sandboxDocument(...scripts: (string | { module: string })[]): string {
    return (
        `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<style>body{margin:0}html{overflow:hidden}</style><div id="preview"></div>` +
        scripts.map(script).join('')
    );
}

// The host loads these fonts. A sandbox cannot follow remote stylesheet imports. Collect the
// addresses that the project uses for each font.
export function sandboxStyles(css: string, families?: Map<string, string[]>): string {
    const imports =
        /@import\s+(?:url\(\s*)?["']?(https:\/\/fonts\.googleapis\.com\/(?:css2?|icon)\?[^"'\s)]+)["']?\s*\)?\s*;/gi;

    return css.replace(imports, (_, url: string) => {
        if (families) {
            // The older form has more fonts in one value.
            for (const value of new URL(url).searchParams.getAll('family')) {
                for (const name of value.split('|').map((item) => item.split(':')[0])) {
                    families.set(name, [...(families.get(name) ?? []), url]);
                }
            }
        }

        return '';
    });
}
