import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

// Node cannot strip TypeScript inside node_modules. Compile the CLI separately
// from the source consumed by Vue hosts so Vite never resolves adjacent JS copies.
const stage = mkdtempSync(join(tmpdir(), 'penbend-package-'));
execFileSync(process.execPath, [
    'node_modules/typescript/bin/tsc',
    '--rootDir', 'src', '--outDir', join(stage, 'runtime'), '--target', 'es2023', '--module', 'esnext', '--moduleResolution', 'bundler',
    '--rewriteRelativeImportExtensions', '--skipLibCheck', '--strict', '--types', 'node,vite/client',
    'src/cli/index.ts', 'src/mcp/local.ts', 'src/server/vite-command.ts', 'src/core/index.ts', 'src/frameworks/react/sandboxPlugin.ts',
    // A thread starts this file by its address, so no other file imports it.
    'src/frameworks/shared/tailwindWorker.ts',
], { stdio: 'inherit' });
const files = execFileSync('git', ['ls-files', '-z', 'docs', 'examples', 'src']).toString().split('\0').filter(Boolean);
for (const path of [...files, 'LICENSE', 'THIRD_PARTY.md', 'README.md', 'SECURITY.md', 'CONTRIBUTING.md', 'CLA.md']) cpSync(path, join(stage, path));
for (const framework of ['vue', 'react', 'shared']) {
    const boot = 'frameworks/' + framework + '/boot.js';
    cpSync('src/' + boot, join(stage, 'runtime', boot));
}
for (const file of ['frameworks/shared/browser.js', 'frameworks/shared/frameImages.js', 'frameworks/shared/runProject.js', 'frameworks/shared/missing.js', 'server/frame.html']) cpSync('src/' + file, join(stage, 'runtime', file));
cpSync('dist', join(stage, 'dist'), { recursive: true });
const { version, description, keywords, homepage, bugs, repository, license, author, engines, dependencies, devDependencies, exports } = JSON.parse(
    readFileSync('package.json', 'utf8'),
);
for (const key of ['@babel/parser', '@babel/types', '@tailwindcss/oxide', '@tailwindcss/vite', '@vitejs/plugin-vue', '@vue/compiler-dom',
    '@vue/compiler-sfc', 'postcss', 'react', 'react-dom', '@vitejs/plugin-react', 'sucrase', 'tailwindcss', 'typescript', 'vite']) dependencies[key] = devDependencies[key];
const bin = { penbend: 'runtime/cli/index.js', 'penbend-mcp': 'runtime/mcp/local.js' };
for (const path of Object.values(bin)) chmodSync(join(stage, path), 0o755);
exports['./core'] = { types: exports['./core'], default: './runtime/core/index.js' };
exports['./react-sandbox'] = { types: exports['./react-sandbox'], default: './runtime/frameworks/react/sandboxPlugin.js' };
writeFileSync(join(stage, 'package.json'), JSON.stringify({
    // The checkout keeps the short name, because the hosts import it. Only this package can go to npm.
    name: '@penbend/penbend', version, description, keywords, homepage, bugs, repository, license, author, type: 'module', exports, bin, engines, dependencies,
    publishConfig: { access: 'public' },
}, null, 2));
execFileSync(process.execPath, [process.env.npm_execpath, 'pack', '--ignore-scripts', '--cache', mkdtempSync(join(tmpdir(), 'penbend-cache-')),
    '--pack-destination', process.cwd()], { cwd: stage, stdio: 'inherit' });
