import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

// Node does not strip TypeScript inside node_modules. Ship compiled engine entry points.
const stage = mkdtempSync(join(tmpdir(), 'penbend-package-'));
execFileSync(process.execPath, [
    'node_modules/typescript/bin/tsc',
    '--outDir', stage, '--target', 'es2023', '--module', 'esnext', '--moduleResolution', 'bundler',
    '--rewriteRelativeImportExtensions', '--skipLibCheck', '--strict', '--types', 'node,vite/client',
    'engine/local/cli.ts', 'engine/mcp/local.ts', 'engine/command.ts', 'engine/vite-command.ts',
], { stdio: 'inherit' });
const demos = execFileSync('git', ['ls-files', '-z', 'example', 'samples']).toString().split('\0').filter(Boolean);
for (const path of [...demos, 'resources/ts/preview/boot.js', 'resources/ts/preview/react.js', 'LICENSE', 'THIRD_PARTY.md', 'README.md'])
    cpSync(path, join(stage, path));
cpSync('dist', join(stage, 'dist'), { recursive: true });
const { name, license, engines, dependencies, devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
for (const key of ['@babel/parser', '@tailwindcss/oxide', '@tailwindcss/vite', '@vitejs/plugin-vue', '@vue/compiler-dom',
    '@vue/compiler-sfc', 'postcss', 'tailwindcss', 'vite']) dependencies[key] = devDependencies[key];
const bin = { penbend: 'engine/local/cli.js', 'penbend-mcp': 'engine/mcp/local.js' };
for (const path of Object.values(bin)) chmodSync(join(stage, path), 0o755);
writeFileSync(join(stage, 'package.json'), JSON.stringify({
    name, private: true, version: '0.0.0-local', type: 'module', bin, license, engines, dependencies,
}, null, 2));
execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--ignore-scripts', '--cache', mkdtempSync(join(tmpdir(), 'penbend-cache-')),
    '--pack-destination', process.cwd()], { cwd: stage, stdio: 'inherit' });
