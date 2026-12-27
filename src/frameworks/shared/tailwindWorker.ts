import { parentPort } from 'node:worker_threads';

import { loadConfig } from './config.ts';
import { type TailwindInput } from './tailwindThread.ts';

// Compile only the stylesheet of the project, with the plugins of the project.
async function compile({
    project,
    style,
    text,
    candidates,
    mode,
}: TailwindInput): Promise<string | undefined> {
    const { build } = await import('vite');
    const { config } = await loadConfig(project, mode);
    let compiled: string | undefined;

    await build({
        ...config,
        configFile: false,
        root: project.root,
        mode,
        logLevel: 'silent',
        publicDir: false,
        plugins: [
            {
                name: 'penbend-stylesheet',
                enforce: 'pre',
                load: (id) =>
                    id === style
                        ? text + '@source inline("' + candidates.join(' ') + '");\n'
                        : undefined,
            },
            ...(config.plugins ?? []),
            {
                name: 'penbend-compiled-stylesheet',
                enforce: 'pre',
                transform(code, id): void {
                    if (id === style) {
                        compiled = code;
                        throw new Error('The stylesheet is ready.');
                    }
                },
            },
        ],
        build: {
            write: false,
            emptyOutDir: false,
            copyPublicDir: false,
            // The styles stay readable, as in the build that uses them.
            cssMinify: false,
            manifest: false,
            rolldownOptions: { input: style },
        },
    }).catch(() => {});

    return compiled;
}

// One answer for each question, in the same order.
let last: Promise<unknown> = Promise.resolve();

parentPort!.on('message', (input: TailwindInput) => {
    last = last.then(async () => parentPort!.postMessage(await compile(input)));
});
