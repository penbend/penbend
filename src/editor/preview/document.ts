export function sandboxDocument(...scripts: string[]): string {
    function script(source: string): string {
        return '<script>' + source.replace(/<\/script/gi, '<\\/script') + '\n</script>';
    }

    return (
        `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
<style>body{margin:0}html{overflow:hidden}</style><div id="preview"></div>` +
        scripts.map(script).join('')
    );
}
