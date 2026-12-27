// Run test files with Node, which keeps the compiled code of all their programs.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import process from 'node:process';

const env = { ...process.env, NODE_COMPILE_CACHE: resolve('node_modules/.cache/node') };
// Node reads its options only before the files.
const given = process.argv.slice(2);
const options = given.filter((argument) => argument.startsWith('--'));
const files = given.filter((argument) => !options.includes(argument));
const { status } = spawnSync(process.execPath, ['--test', ...options, ...files], {
    stdio: 'inherit',
    env,
});

process.exitCode = status ?? 1;
