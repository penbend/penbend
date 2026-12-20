import console from 'node:console';
import { globSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';

import { parse } from '@vue/compiler-sfc';
import { ESLint } from 'eslint';
import { format, resolveConfig } from 'prettier';

const checking = process.argv.includes('--check');
const targets = process.argv.slice(2).filter((argument) => argument !== '--check');
const patterns = [
    '*.ts',
    '{src,tests,engine,resources,design}/**/*.{ts,vue}',
];

const selected = targets.length ? new Set(globSync(targets)) : undefined;
const eslint = new ESLint({ fix: true });

async function formatTypeScript(source, path) {
    const options = await resolveConfig(resolve(path));

    return format(source, { ...options, tabWidth: 4, parser: 'typescript' });
}

// Limit Prettier to script blocks. ESLint handles Vue template conventions.
// The TypeScript block has its own indentation, independent of the Vue template.
async function formatScripts(source, path) {
    if (!path.endsWith('.vue')) {
        return formatTypeScript(source, path);
    }

    const { descriptor, errors } = parse(source, { filename: path });

    if (errors.length) {
        throw errors[0];
    }

    const scripts = [descriptor.script, descriptor.scriptSetup]
        .filter((block) => block?.lang === 'ts')
        .sort((left, right) => right.loc.start.offset - left.loc.start.offset);

    for (const { content, loc } of scripts) {
        const formatted = await formatTypeScript(content, path);

        source = source.slice(0, loc.start.offset) + '\n' + formatted + source.slice(loc.end.offset);
    }

    return source;
}

for (const path of globSync(patterns)) {
    if (selected && !selected.has(path)) {
        continue;
    }

    const source = await readFile(path, 'utf8');
    const [initial] = await eslint.lintText(source, { filePath: path });
    const formatted = await formatScripts(initial.output ?? source, path);
    const [result] = await eslint.lintText(formatted, { filePath: path });
    const output = result.output ?? formatted;

    if (source === output) {
        continue;
    }

    if (checking) {
        console.error('Run npm run format for ' + path);
        process.exitCode = 1;
    } else {
        await writeFile(path, output);
    }
}
