import { readFileSync } from 'node:fs';

import tailwind from '@tailwindcss/vite';
import vue from '@vitejs/plugin-vue';
import { defineConfig, type Plugin, type Rolldown } from 'vite';

import { reactSandbox } from '../src/frameworks/react/sandboxPlugin.ts';

// The page of the local editor, with the code of this build.
function editorPage(): Plugin {
    return {
        name: 'editor-page',
        generateBundle(_, bundle): void {
            const entry = Object.values(bundle).find(
                (file) => file.type === 'chunk' && file.isEntry,
            ) as Rolldown.OutputChunk;
            // The other styles load with the parts of the editor that need them.
            const styles = [...entry.viteMetadata!.importedCss];
            const links = styles.map((file) => `<link rel="stylesheet" href="/${file}">`);
            const source = readFileSync('index.html', 'utf8').replace(
                '<script type="module" src="/src/editor/local/main.ts"></script>',
                links.join('') + `<script type="module" src="/${entry.fileName}"></script>`,
            );
            this.emitFile({ type: 'asset', fileName: 'index.html', source });
        },
    };
}

// Compile the editor without the home screen. Its canvases stay in the storage of the browser.
export default defineConfig({
    publicDir: 'public',
    build: {
        outDir: 'output/editor',
        rolldownOptions: { input: 'tests/fixtures/editor.ts' },
    },
    plugins: [reactSandbox(), vue(), tailwind(), editorPage()],
});
