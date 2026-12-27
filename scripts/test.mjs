// Run test files with Node, which keeps the compiled code of all their programs.
import { spawnSync } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import process from 'node:process';

const env = { ...process.env, NODE_COMPILE_CACHE: resolve('node_modules/.cache/node') };
// Node reads its options only before the files.
const given = process.argv.slice(2);
const options = given.filter((argument) => argument.startsWith('--'));
const files = given.filter((argument) => !options.includes(argument));

// Most of the time a test waits for another program. On a small machine, Node starts only one file.
if (!options.some((option) => option.startsWith('--test-concurrency'))) {
    options.push(`--test-concurrency=${Math.max(3, availableParallelism() - 1)}`);
}

const { status } = spawnSync(process.execPath, ['--test', ...options, ...files], {
    stdio: 'inherit',
    env,
});

process.exitCode = status ?? 1;
