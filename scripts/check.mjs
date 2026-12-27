// Run every check at the same time. Show the time of each one, and the output of a check that fails.
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import console from 'node:console';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';

// The other checks also need a processor.
const files = Math.max(3, availableParallelism() - 3);
const checks = {
    format: ['npm run format:check'],
    lint: ['npm run lint', 'npm run test:lint'],
    types: ['npx vue-tsc --noEmit'],
    // Some tests start the program, which needs the build.
    tests: ['npx vite build', `npm test -- --test-concurrency=${files}`],
};
const env = { ...process.env, NODE_COMPILE_CACHE: resolve('node_modules/.cache/node') };

function run(command) {
    return new Promise((done) => {
        const child = spawn(command, { shell: true, env });
        const output = [];
        child.stdout.on('data', (data) => output.push(data));
        child.stderr.on('data', (data) => output.push(data));
        child.on('close', (code) => done({ code, output: Buffer.concat(output).toString() }));
    });
}

async function check([name, commands]) {
    const start = performance.now();

    for (const command of commands) {
        const { code, output } = await run(command);

        if (code) {
            console.error(output);
            console.error(`${name} failed: ${command}`);
            process.exitCode = 1;

            return;
        }
    }

    console.log(`${name} passed in ${((performance.now() - start) / 1000).toFixed(1)} s`);
}

await Promise.all(Object.entries(checks).map(check));
