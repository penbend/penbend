import { openResults } from './resultCache.ts';

function respond(text: string): void {
    // Config files and plugins can log to stdout before the response.
    process.stdout.write('\nCANVAS_RESULT ' + text + '\n');
}

// Answer one command for the connection in this file. A saved result does not need Vite.
export async function answerCommand(line: string, config: string): Promise<void> {
    const input = JSON.parse(line);
    let results: Awaited<ReturnType<typeof openResults>>;

    try {
        results = await openResults(config, input);
    } catch {
        // Files can go away at any moment, for example when a person opens another branch. The
        // command itself gives the reason, and the ones behind it need this program too.
    }

    const saved = await results?.read();

    if (saved !== undefined) {
        return respond(saved);
    }

    // Vite and the compilers need a moment to load.
    const { run } = await import('./runCommand.ts');
    let save: Promise<void> | undefined;
    await run(
        input,
        config,
        (data, used) => {
            const text = JSON.stringify(data);
            respond(text);
            save = 'error' in data ? undefined : results?.save(text, used);
        },
        results?.state,
    );
    await save;
}
