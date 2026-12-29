import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { traceToken } from '../src/core/styleSource.ts';
import { previewEdits } from '../src/core/utilities.ts';
import { patchEntry } from '../src/frameworks/shared/nested.ts';
import {
    applyDeclaration,
    buildPreview,
    reviewDeclaration,
    reviewPreview,
    viteProject,
} from '../src/frameworks/shared/vite.ts';
import { classesWith, fieldsOf } from './tailwindClasses.ts';

const tokens = `@import "tailwindcss";
@theme { --color-brand: var(--accent); }
:root { --accent: #ffeedd; --a: var(--b); --b: var(--a); --gone: var(--missing); }
.dark { --accent: oklch(70% 0.1 220); /* only dark */ }
`;
const sheet =
    '@media (min-width: 640px) { .card { /* keep */ gap: 12px !important; color: var(--color-brand); } }';
const classes =
    'p-4 pt-2 w-[320px] bg-blue-500 hover:bg-blue-400 md:hover:bg-blue-600 lg:hover:bg-blue-800';

for (const react of [true, false]) {
    const framework = react ? 'react' : 'vue';
    test(
        framework + ' source and state edits stay isolated through review and writes',
        async (context) => {
            const root = await mkdtemp(join(tmpdir(), 'penbend-rules-'));
            context.after(() => rm(root, { recursive: true, force: true }));
            await mkdir(join(root, 'src'));
            await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
            await writeFile(
                join(root, 'vite.config.ts'),
                'import host from "@vitejs/plugin-' +
                    framework +
                    '"; import tailwind from "@tailwindcss/vite"; export default { plugins: [host(), tailwind()] };',
            );
            const entry = react ? 'src/Card.tsx' : 'src/Card.vue';
            const path = react ? 'src/Card.module.css' : entry;
            const css = 'src/style.css';
            const source = react
                ? 'import styles from "./Card.module.css"; export default function Card(){ return <div className={styles.card}><button className="' +
                  classes +
                  '">Test</button></div>; }'
                : '<template><div class="card"><button class="' +
                  classes +
                  '">Test</button></div></template>\n<style scoped>' +
                  sheet +
                  '</style>';
            await writeFile(join(root, entry), source);
            await writeFile(join(root, css), tokens);

            if (react) {
                await writeFile(join(root, path), sheet);
            }

            const project = await viteProject(root, css);
            const baseline = await buildPreview(project, entry);
            const rules = baseline.styleSources!;
            const gap = rules.find((item) => item.path === path && item.property === 'gap')!;
            assert.ok(gap);
            assert.ok(baseline.css.includes(gap.origin));
            assert.ok(gap.scope.includes('min-width'));
            const site = baseline.entry!.elements.find((item) =>
                item.element?.classes?.places.some(({ value }) => value.includes('w-[320px]')),
            )!;
            const fields = fieldsOf(baseline.entry!, site);
            assert.equal(fields.find((item) => item.key === 'tw-width')?.current, 'w-[320px]');
            const state = fields.find((item) => item.current === 'md:hover:bg-blue-600')!;
            assert.equal(state?.state, 'hover');
            assert.match(state.media!, /48rem|768px/);
            const edits = { [site.id]: { [state.key]: 'md:hover:bg-blue-700' } };
            assert.equal(classesWith(baseline.entry!, site, edits), classes.replace('600', '700'));
            assert.equal(patchEntry(baseline.entry!, edits).code, source.replace('600', '700'));
            assert.equal(
                patchEntry(baseline.entry!, { [site.id]: { [state.key]: '' } }).code,
                source.replace(state.current, ''),
            );
            const styles = {
                'min-width': '12rem',
                'max-height': '80vh',
                'grid-template-rows': 'auto 1fr',
                overflow: 'clip',
                'box-shadow': '0 2px 6px #000',
                filter: 'blur(3px)',
                'border-width': '1px',
            };
            const styled = patchEntry(baseline.entry!, { [site.id]: styles });
            assert.ok(styled.code.includes(classes));
            assert.ok(styled.code.includes('12rem'));
            assert.ok(styled.code.includes('blur(3px)'));
            const shapeReview = await reviewPreview(project, entry, baseline.version!, {
                [site.id]: styles,
            });
            assert.equal(shapeReview.entry?.source, styled.code);
            const variantReview = await reviewPreview(project, entry, baseline.version!, edits);
            assert.equal(variantReview.entry?.source, source.replace('600', '700'));
            const width = { [site.id]: { 'tw-width': 'w-48' } };
            const widthReview = await reviewPreview(project, entry, baseline.version!, width);
            assert.equal(widthReview.entry?.source, source.replace('w-[320px]', 'w-48'));
            const resized = widthReview.entry!.elements.find((item) =>
                item.element?.classes?.places.some(({ value }) => value.includes('w-48')),
            )!;
            assert.equal(
                patchEntry(widthReview.entry!, { [resized.id]: { 'tw-width': 'w-[320px]' } }).code,
                source,
            );
            assert.deepEqual(previewEdits(baseline.entry, {}).classes, {});
            assert.equal(await readFile(join(root, entry), 'utf8'), source);
            const change = { ...gap, entry, value: '18px' };
            const review = await reviewDeclaration(project, change);
            assert.equal(review.after, review.before.replace('12px', '18px'));
            assert.match(review.preview.css, /gap:\s*18px/);
            assert.equal(await readFile(join(root, path), 'utf8'), review.before);
            await assert.rejects(
                applyDeclaration(project, change, review.fingerprint, () => false),
                /connection changed/,
            );
            await applyDeclaration(project, change, review.fingerprint, () => true);
            assert.equal(await readFile(join(root, path), 'utf8'), review.after);
            await assert.rejects(
                applyDeclaration(project, change, review.fingerprint, () => true),
                /changed/,
            );
            const dark = traceToken(rules, '--color-brand', '.dark');
            assert.equal(dark.target?.value, 'oklch(70% 0.1 220)');
            assert.equal(traceToken(rules, '--a', ':root').reason, 'tokenCycle');
            assert.equal(traceToken(rules, '--gone', ':root').reason, 'missingToken');
            const theme = { ...dark.target!, entry, value: 'oklch(60% 0.1 220)' };
            const proposal = await reviewDeclaration(project, theme);
            assert.equal(proposal.after, tokens.replace('70%', '60%'));
            assert.equal(await readFile(join(root, css), 'utf8'), tokens);
            await applyDeclaration(project, theme, proposal.fingerprint, () => true);
            assert.equal(await readFile(join(root, css), 'utf8'), proposal.after);
        },
    );
}
