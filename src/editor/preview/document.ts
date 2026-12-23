// A project bundle is a module, because a start file can wait at its top level.
export function sandboxDocument(...scripts: (string | { module: string })[]): string {
    function script(source: string | { module: string }): string {
        const module = typeof source !== 'string';
        // An HTML parser can read these characters in a text as the start or the end of a script.
        const code = (module ? source.module : source).replace(/<(?=!--|\/?script)/gi, '\\x3C');

        return `<script${module ? ' type="module"' : ''}>${code}\n</script>`;
    }

    return (
        `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<style>body{margin:0}html{overflow:hidden}</style><div id="preview"></div>` +
        scripts.map(script).join('')
    );
}

// The host loads these fonts. A sandbox cannot follow remote stylesheet imports.
export function sandboxStyles(css: string, families?: Set<string>): string {
    const imports =
        /@import\s+(?:url\(\s*)?["']?(https:\/\/fonts\.googleapis\.com\/css2?\?[^"'\s)]+)["']?\s*\)?\s*;/gi;

    return css.replace(imports, (_, url: string) => {
        if (families) {
            for (const value of new URL(url).searchParams.getAll('family')) {
                families.add(value.split(':')[0]);
            }
        }

        return '';
    });
}
