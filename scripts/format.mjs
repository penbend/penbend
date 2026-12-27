import console from 'node:console';
import { createHash } from 'node:crypto';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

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

function hash(...parts) {
    return createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 24);
}

// Remember which contents are correct. Another version of a tool or a rule starts again.
const rules = [
    fileURLToPath(import.meta.url),
    ...globSync(['{package-lock,.prettierrc}.json', 'eslint.config.js', '{scripts,tools}/**/*.{js,mjs}']).sort(),
];
const version = hash(process.version, ...rules.map((path) => readFileSync(path, 'utf8')));
const memory = 'node_modules/.cache/penbend/format.json';
const saved = existsSync(memory) ? JSON.parse(readFileSync(memory, 'utf8')) : {};
const known = new Set(saved.version === version ? saved.contents : []);
const correct = new Set(selected ? known : []);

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
    const key = hash(path, source);

    if (known.has(key)) {
        correct.add(key);
        continue;
    }

    const [initial] = await eslint.lintText(source, { filePath: path });
    const formatted = await formatScripts(initial.output ?? source, path);
    const [result] = await eslint.lintText(formatted, { filePath: path });
    const output = result.output ?? formatted;

    if (source === output) {
        correct.add(key);
        continue;
    }

    if (checking) {
        console.error('Run npm run format for ' + path);
        process.exitCode = 1;
    } else {
        await writeFile(path, output);
        correct.add(hash(path, output));
    }
}

await mkdir(dirname(memory), { recursive: true });
await writeFile(memory, JSON.stringify({ version, contents: [...correct] }));
