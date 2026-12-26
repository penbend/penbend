import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';

import { chromium, type Locator, type Page, type Request } from 'playwright-core';

import { createDocument } from '../../src/core/document.ts';
import { add, setViewport } from '../../src/core/model.ts';
import { connections } from '../../src/server/connections.ts';
import { createLibrary } from '../../src/server/library.ts';
import { command } from '../../src/server/projectCommand.ts';
import { launch } from '../../src/server/server.ts';
import { boxOf, createGate, failed } from '../support/browser.ts';

import type { CompiledPreview } from '../../src/frameworks/shared/vite.ts';

interface Workspace {
    page: Page;
    frame: (index: number) => Locator;
    button: (name: string) => Locator;
    select: () => Promise<void>;
    source: string;
    base: string;
    shot: (name: string) => Promise<void>;
    definition: string;
}

async function workspace(
    t: TestContext,
    react: boolean,
    review: string | boolean,
): Promise<Workspace> {
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-structured-'));
    const root = join(dir, 'Demo');
    const ext = react ? 'tsx' : 'vue';
    const project = react ? 'examples/react/studio' : 'examples/vue/atlas';
    await fs.cp(project, root, {
        recursive: true,
        filter: (path) => ! ['node_modules', 'dist'].includes(basename(path)),
    });
    await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const sourcePath = 'src/components/Message.' + ext;
    const source = join(root, sourcePath);
    const imports = 'import type { Settings as Props } from \'../props\';';
    const text = react
        ? '<div ref={ref}>{mode} {options?.title} {links?.map(item=>item.label).join(", ")}</div>'
        : '<div>{{mode}} {{options?.title}} {{links?.map(item=>item.label).join(", ")}}</div>';
    const card = react
        ? imports +
          'import {memo,forwardRef} from \'react\';export default memo(forwardRef<HTMLDivElement,Props>(({mode=\'short\',options,links},ref)=>' +
          text +
          '))'
        : '<script setup lang="ts">' +
          imports +
          'const { mode=\'short\',options,links }=defineProps<Props>()</script><template>' +
          text +
          '</template>';
    await fs.writeFile(
        join(root, 'src/types.ts'),
        'export interface Inputs {mode?: \'short\'|\'long\'; options?: {title:string}; links?: {label:string}[]}',
    );
    await fs.writeFile(
        join(root, 'src/props.ts'),
        'export type { Inputs as Settings } from \'./types\'',
    );
    const childPath = 'src/components/Info.' + ext;
    await fs.writeFile(join(root, childPath), card);
    const row = '<main><p>First</p><p>Second</p></main>';
    let base = react
        ? 'export default function Message(){return ' + row + '}'
        : '<template>' + row + '</template>';

    if (review === 'heading') {
        base = react
            ? `export default function Message() {
                   const query = '';
                   const title = query ? 'Search results' : 'All files';
                   const count = 3;
                   return <main><h1>{title}</h1><p>short</p><span>{count}</span></main>;
               }`
            : `<script setup>
                   import { computed, ref } from 'vue';
                   const query = ref('');
                   const title = computed(() => query.value ? 'Search results' : 'All files');
                   const count = 3;
               </script>
               <template><main><h1>{{ title }}</h1><p>short</p><span>{{ count }}</span></main></template>`;
    }

    if (review === 'texts') {
        await fs.mkdir(join(root, 'src/locales'), { recursive: true });
        await fs.writeFile(
            join(root, 'src/locales/en.json'),
            '{ "page": { "title": "Welcome" } }\n',
        );
        await fs.writeFile(
            join(root, 'src/words.ts'),
            `import en from './locales/en.json';
            export const t = (key: string): string =>
                key.split('.').reduce((words: any, part) => words[part], en);`,
        );
        const script = `import { t } from '../words';
            const name = 'Ann';
            const visits = () => 2 + 1;`;
        base = react
            ? script +
              `export default function Message() {
                   return <main><h1>{t('page.title')}</h1><button><svg width="16" height="16" />Hello {name}</button><p>{visits()} visits</p><i>short</i></main>;
               }`
            : `<script setup>${script}</script>
               <template><main><h1>{{ t('page.title') }}</h1><button><svg width="16" height="16" />Hello {{ name }}</button><p>{{ visits() }} visits</p><i>short</i></main></template>`;
    }

    if (review === 'fonts') {
        const css = join(root, react ? 'src/theme.css' : 'src/style.css');
        await fs.appendFile(
            css,
            '\n:root { --font-brand: \'Brand Face\', serif }\n@font-face { font-family: \'Brand Face\'; src: local(\'serif\') }\n@font-face { font-family: Lobster; src: local(\'serif\') }',
        );
    }

    if (review === 'styles' || review === 'fonts') {
        const content = '<main><span>short</span><span>long</span></main>';
        base = react
            ? 'export default function Message(){return <div style={{fontSize:17}}>{true && ' +
              content +
              '}</div>}'
            : '<template><div style="font-size:17px"><template v-if="true">' +
              content +
              '</template></div></template>';
    }

    if (review === 'scope' || review === 'structure') {
        const tag = review === 'scope' ? 'button' : 'article';
        const content =
            '<' +
            tag +
            ' style=' +
            (react ? '{{display:"flex",gap:4}}' : '"display:flex;gap:4px"') +
            '><span>short</span>' +
            (react ? '{children}' : '<slot/>') +
            '</' +
            tag +
            '>';
        const definition = react
            ? 'export default function Info({children}){return ' + content + '}'
            : '<template>' + content + '</template>';
        await fs.writeFile(join(root, childPath), definition);
        const markup =
            '<main><h1>Heading</h1><Info><i>First</i></Info><Info><b>Second</b></Info></main>';
        base = react
            ? 'import Info from \'./Info\';export default function Message(){return ' + markup + '}'
            : '<script setup>import Info from \'./Info.vue\';</script><template>' +
              markup +
              '</template>';
    }

    if (review === 'shared-texts') {
        const script = 'const label = \'Open\'; const visits = () => 2 + 1;';
        const content = react
            ? '<button><svg width="16" height="16" />{label}<b>{visits()}</b></button>'
            : '<button><svg width="16" height="16" />{{ label }}<b>{{ visits() }}</b></button>';
        await fs.writeFile(
            join(root, childPath),
            react
                ? script + 'export default function Info(){return ' + content + '}'
                : '<script setup>' + script + '</script><template>' + content + '</template>',
        );
        const markup = '<main><i>short</i><Info /><Info /></main>';
        base = react
            ? 'import Info from \'./Info\';export default function Message(){return ' + markup + '}'
            : '<script setup>import Info from \'./Info.vue\';</script><template>' +
              markup +
              '</template>';
    }

    if (review === 'nested') {
        function write(name: string, code: string): Promise<void> {
            return fs.writeFile(join(root, childPath.replace('Info', name)), code);
        }

        const list = react
            ? '{colors.map(color => <u key={color}>{color}</u>)}'
            : '<u v-for="color in colors" :key="color">{{ color }}</u>';
        const markup =
            '<article><h3>short</h3><Badge label="One" />' +
            list +
            '<Tip><Badge label="Two" /></Tip><Pair /></article>';
        const script =
            ['Badge', 'Tip', 'Pair']
                .map((name) => `import ${name} from './${name}${react ? '' : '.vue'}';`)
                .join('') + 'const colors = [\'Red\', \'Blue\'];';

        if (react) {
            await write(
                'Badge',
                'export default function Badge({label="None",tone="calm"}){return <b title={tone}>{label}</b>}',
            );
            await write(
                'Tip',
                'import {memo,forwardRef} from \'react\';export default memo(forwardRef(({children},ref)=>children))',
            );
            await write(
                'Pair',
                'export default function Pair(){return <><i>Left</i><i>Right</i></>}',
            );
            await write('Info', script + 'export default function Info(){return ' + markup + '}');
        } else {
            await write(
                'Badge',
                '<script setup>defineProps({label:{type:String,default:"None"},tone:{type:String,default:"calm"}})</script><template><b :title="tone">{{ label }}</b></template>',
            );
            await write('Tip', '<template><slot /></template>');
            await write('Pair', '<template><i>Left</i><i>Right</i></template>');
            await write(
                'Info',
                '<script setup>' + script + '</script><template>' + markup + '</template>',
            );
        }

        const page = '<main><Info /><Info /></main>';
        base = react
            ? 'import Info from \'./Info\';export default function Message(){return ' + page + '}'
            : '<script setup>import Info from \'./Info.vue\';</script><template>' +
              page +
              '</template>';
    }

    if (review === 'cards' || review === 'untyped') {
        const types = review === 'cards' ? ': { title: string }' : '';
        const cards = 'const cards = [{ id: 1, title: \'Red\' }, { id: 2, title: \'Blue\' }];';
        await fs.writeFile(
            join(root, childPath),
            react
                ? `export default function Info({title}${types}){return <article><b>{title}</b><i>Open</i></article>}`
                : '<script setup>defineProps({title:String})</script><template><article><b>{{ title }}</b><i>Open</i></article></template>',
        );
        base = react
            ? 'import Info from \'./Info\';' +
              cards +
              'export default function Message(){return <main><h1>short</h1>{cards.filter(Boolean).map(({ id, ...card }, index) => <Info key={id} {...card} />)}</main>}'
            : '<script setup>import Info from \'./Info.vue\';' +
              cards +
              '</script><template><main><h1>short</h1><Info v-for="({ id, ...card }, index) in cards.filter(Boolean)" :key="id" v-bind="card" /></main></template>';
    }

    if (review === 'wrapper' || review === 'draft') {
        await fs.appendFile(join(root, 'src/style.css'), '\nsection { transition: color 0.4s }');
        await fs.writeFile(
            join(root, 'src/controls.ts'),
            `import { h } from 'vue'
            export const Query = ({ modelValue, ...rest }) => h('input', { ...rest, value: modelValue })
            Query.inheritAttrs = false`,
        );
        await fs.writeFile(
            join(root, 'src/components/Frame.vue'),
            `<script setup>defineProps({ label: String })</script>
            <template><div><label>{{ label }}</label><slot id="query" /></div></template>`,
        );
        await fs.writeFile(
            join(root, 'src/components/Badge.vue'),
            '<script setup>defineProps({ name: String })</script><template><b>{{ name }}</b></template>',
        );
        await fs.writeFile(
            join(root, childPath),
            `<script setup lang="ts">
                import { ref } from 'vue';
                import { Query } from '../controls';
                import Badge from './Badge.vue';
                import Frame from './Frame.vue';
                defineOptions({ inheritAttrs: false });
                const sizes = { md: 1, lg: 2 };
                withDefaults(defineProps<{ label: string; size?: keyof typeof sizes; hint?: string }>(), { size: 'md' });
                const value = defineModel<string>({ required: true });
                const field = ref();
            </script>
            <template>
                <Frame v-slot="{ id }" :label="label">
                    <section><Query :id="id" ref="field" v-model="value" v-bind="$attrs" /><Badge name="Show" /></section>
                </Frame>
            </template>`,
        );
        base = `<script setup lang="ts">
            import Info from './Info.vue';
            const props = withDefaults(
                defineProps<{ label?: string; modelValue?: string; size?: string }>(),
                { label: 'short', modelValue: 'Penbend' },
            );
        </script>
        <template><Info v-bind="props" /></template>`;
    }

    if (review === 'imported') {
        await fs.writeFile(
            join(root, 'src/controls.ts'),
            `import { h } from 'vue';
            export const Query = () => h('input');
            Query.inheritAttrs = false;
            export const Wrap = (props, { slots }) => h('div', slots.default());
            Wrap.inheritAttrs = false;`,
        );
        await fs.writeFile(
            join(root, childPath),
            '<script setup>import { Query } from \'../controls\';</script><template><Query /></template>',
        );
        await fs.writeFile(
            join(root, 'src/components/Bare.vue'),
            '<script setup>const tag = \'p\';</script><template><component :is="tag">Only a text</component></template>',
        );
        base = `<script setup>
            import Bare from './Bare.vue';
            import Info from './Info.vue';
            const wide = true;
        </script>
        <template><main><h1>short</h1><Info /><Bare /><component :is="wide ? 'span' : 'a'">Wide</component></main></template>`;
    }

    if (review === 'usage') {
        base = react
            ? 'import Info from \'./Info\';export default function Message(){return <Info options={{ title: \'First\' }} links={[{label:\'Studio\'}]} />}'
            : '<script setup>import Info from \'./Info.vue\';</script><template><Info :options="{ title: \'First\' }" :links="[{label:\'Studio\'}]" /></template>';
    }

    if (review === 'border') {
        base =
            '<template><main><p style="border-bottom:1px solid #336699">short</p>' +
            '<i style="border:1px solid #336699;border-top-color:#ff0000">long</i></main></template>';
    }

    if (review === 'unseen') {
        function styled(tag: string, css: string[], text: string): string {
            return react
                ? `<${tag} className="${css[0]}" style={{${css[1]}}}>${text}</${tag}>`
                : `<${tag} class="${css[0]}" style="${css[2]}">${text}</${tag}>`;
        }

        const markup =
            '<main>' +
            styled(
                'header',
                ['bar', 'display:\'flex\',alignItems:\'center\'', 'display:flex;align-items:center'],
                '<b>short</b>' +
                    styled('div', ['spacer', 'flex:1', 'flex:1'], '') +
                    styled('i', ['menu', 'display:\'none\'', 'display:none'], '<u>Menu</u>') +
                    styled(
                        'div',
                        ['group', 'display:\'contents\'', 'display:contents'],
                        '<button>Import</button><button>Create</button>',
                    ),
            ) +
            '<em>Small</em><strong>Large</strong></main>';
        await fs.appendFile(
            join(root, react ? 'src/theme.css' : 'src/style.css'),
            '\n@media (width < 640px) { strong { display: none } }\n@media (width >= 640px) { em { display: none } }\n',
        );
        base = react
            ? 'export default function Message(){return ' + markup + '}'
            : '<template>' + markup + '</template>';
    }

    if (review === 'layers') {
        await fs.writeFile(
            join(root, 'src/controls.ts'),
            `
            import { h } from 'vue'
            export const Glyph = props => h('svg', { ...props, width: 16, height: 16 })
            export const Query = props => h('input', props)
        `,
        );
        base = `<script setup>
            import Info from './Info.vue'
            import { Glyph, Query } from '../controls'
        </script>
        <template><main><Glyph /><Query /><Info /></main></template>`;
    }

    if (review === 'bound') {
        base = react
            ? `import Info from './Info';
               export default function Message() {
                   const options = { title: 'Dashboard' };
                   return <Info options={options} links={[{label:'Studio'}]} />;
               }`
            : `<script setup>
                   import Info from './Info.vue';
                   const options = { title: 'Dashboard' };
               </script>
               <template><Info :options="options" :links="[{label:'Studio'}]" /></template>`;
    }

    await fs.writeFile(source, base);
    const folders = await connections(dir, [{ dir: root, writable: true }], dir, dir);
    const [{ id, config }] = folders.projects;
    const doc = createDocument();
    const canvas = doc.canvases[0].page;

    if (review === 'styles') {
        // An export-only token has no source declaration and cannot be applied.
        canvas.viteTokens = { [id]: { '--color-removed': '#aabbcc' } };
    }

    if (review === 'draft') {
        // This page comes first and imports Info from an index file, but it does not show Info.
        await fs.writeFile(
            join(root, 'src/components/index.ts'),
            'export { default as Badge } from \'./Badge.vue\'; export { default as Info } from \'./Info.vue\';',
        );
        await fs.writeFile(
            join(root, 'src/components/Other.vue'),
            '<script setup>import { Badge } from \'../components\';</script><template><Badge name="short" /></template>',
        );
        const other = add(canvas, 'vue', 0, 400);
        other.source = { vite: id, path: 'Demo/src/components/Other.vue', values: {} };
        const child = (await command({ action: 'preview', id, path: childPath }, config)) as Pick<
            CompiledPreview,
            'entry' | 'version'
        >;
        const [section] = child.entry!.elements.filter(({ name }) => name === 'section');
        // A draft from before Penbend kept the values of the opened component.
        const draft = add(createDocument().canvases[0].page, 'vue', 0, 0);
        draft.id = 'definition-' + id + '-Demo/' + childPath;
        draft.definitionVersion = child.version;
        draft.source = {
            vite: id,
            path: 'Demo/' + childPath,
            values: {},
            nested: { [section.id]: { color: '#ff8800' } },
        };
        canvas.definitions = [draft];
    }

    const layer = add(canvas, 'vue', 0, 0);
    layer.name = review ? 'Message' : 'Info';
    layer.source = { vite: id, path: 'Demo/' + (review ? sourcePath : childPath), values: {} };
    const preview = (await command(
        { action: 'preview', id, path: review ? sourcePath : childPath },
        config,
    )) as Pick<CompiledPreview, 'entry' | 'version'> & { error?: string };
    assert.ok(preview.entry, preview.error);

    if (review === true) {
        const [main, , second] = preview.entry.elements;
        layer.source.structure = {
            version: preview.version ?? '',
            steps: [
                { kind: 'up', id: second.id },
                { kind: 'component', id: main.id, path: childPath, placement: 'inside' },
            ],
        };
        setViewport(canvas, layer.id, 'all');
    } else if (! review) {
        assert.deepEqual(preview.entry.schema?.mode.options, ['short', 'long']);
    }

    const library = createLibrary(dir);
    await library.save('Demo.penbend', { format: 'penbend', version: 1, ...doc }, null);
    const host = await launch({ dir, dist: 'dist', port: 0, projects: folders.projects, folders });
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
    page.setDefaultTimeout(16000);

    function frame(index: number): Locator {
        return page.locator('.world iframe').nth(index).contentFrame().locator('#preview');
    }

    function button(name: string): Locator {
        return page.getByRole('button', { name, exact: true }).first();
    }

    function select(): Promise<void> {
        return page.locator('.layer-tree').getByText(layer.name, { exact: true }).first().click();
    }

    async function shot(name: string): Promise<void> {
        if (process.env.SHOTS) {
            await page.screenshot({ path: join(process.env.SHOTS, ext + '-' + name + '.png') });
        }
    }

    t.after(async () => {
        if (failed(t)) {
            console.log((await page.locator('body').innerText()).slice(-900));
            await shot('failure');
        }

        await browser.close();
        await host.close();
        await fs.rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
    });
    await page.goto(host.url + '#file=Demo.penbend');
    await frame(0).getByText(/short/).first().waitFor();
    await select();

    return { page, frame, button, select, source, base, shot, definition: join(root, childPath) };
}

test('a wrapper shows the values that it passes on, and its component opens with its layers', async (t) => {
    const { page, frame, source, base, shot } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    const inspector = page.locator('aside.right');
    await rows.filter({ hasText: 'Info' }).click();
    await inspector.getByText('Set by Message', { exact: true }).waitFor();
    const list = inspector.locator('.controlled');
    assert.deepEqual(await list.locator('dt').allInnerTexts(), [
        'label',
        'hint',
        'modelValue',
        'size',
    ]);
    // The wrapper sets no size, so the component uses its own default.
    assert.deepEqual(await list.locator('dd').allInnerTexts(), [
        'short',
        'Not set',
        'Penbend',
        'md',
    ]);
    assert.equal(await inspector.getByRole('textbox').count(), 0);
    await shot('wrapper');

    await rows.filter({ hasText: 'Info' }).dblclick();
    await page.locator('.component-path').getByText('Done', { exact: true }).waitFor();
    await rows.filter({ hasText: 'Badge' }).waitFor();
    assert.deepEqual(
        await rows.evaluateAll((lines: HTMLElement[]) =>
            lines.map((line) => line.innerText.trim().split(/\s+/)[0]),
        ),
        ['Info', 'Frame', 'section', 'Query', 'Badge'],
    );
    await shot('wrapper-opened');

    // The frame has its own file, so it shows its props here and its styles after it opens.
    const wrapper = rows.filter({ hasText: 'Frame' });
    await wrapper.locator('svg.pink').waitFor();
    await wrapper.click();
    await inspector.getByText('Set by Info', { exact: true }).waitFor();
    assert.deepEqual(await list.locator('dd').allInnerTexts(), ['short']);
    assert.equal(await inspector.getByLabel('Text color', { exact: true }).count(), 0);
    assert.equal(await inspector.getByLabel('Radius', { exact: true }).count(), 0);

    await rows.filter({ hasText: 'Query' }).click();
    const box = await boxOf(page.locator('.selection'));
    const input = await boxOf(frame(0).locator('input'));
    assert.ok(Math.abs(box.x - input.x) < 2 && Math.abs(box.width - input.width) < 2);

    await rows.filter({ hasText: 'Badge' }).click();
    const name = inspector.getByRole('textbox', { name: 'name', exact: true });
    await name.fill('Hide');
    await name.press('Enter');
    await frame(0).getByText('Hide').waitFor();
    assert.equal(await frame(0).locator('input').inputValue(), 'Penbend');
    assert.equal(await fs.readFile(source, 'utf8'), base);
});

test('a component opens in place inside another one, and its styles show at once', async (t) => {
    const { page, frame, definition, source, base, shot } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    const path = page.locator('.component-path');
    const inspector = page.locator('aside.right');
    const builds: string[] = [];
    page.on('request', (request) => {
        const body = request.postData() ?? '';

        if (body.includes('"shared":[{')) {
            builds.push(body);
        }
    });

    async function change(layer: string, name: string, value: string): Promise<void> {
        await rows.filter({ hasText: layer }).click();
        const field = inspector.getByLabel(name, { exact: true }).first();
        await field.fill(value);
        await field.press('Enter');
    }

    const label = frame(0).locator('label');
    const before = await boxOf(label);
    await rows.filter({ hasText: 'Info' }).dblclick();
    await change('Query', 'Radius', '23');
    await frame(0).locator('input[style*="23px"]').waitFor();

    await rows.filter({ hasText: 'Frame' }).dblclick();
    await path.getByText('Frame').waitFor();
    await rows.filter({ hasText: 'label' }).waitFor();
    assert.deepEqual(await boxOf(label), before);
    assert.equal(await frame(0).locator('input').inputValue(), 'Penbend');
    await rows.filter({ hasText: 'label' }).click();
    const box = await boxOf(page.locator('.selection'));
    assert.ok(Math.abs(box.x - before.x) < 2 && Math.abs(box.y - before.y) < 2);
    await change('label', 'Text color', '#ff8800');
    await frame(0).locator('label[style*="rgb(255, 136, 0)"]').waitFor();
    await frame(0).locator('input[style*="23px"]').waitFor();
    assert.deepEqual(builds, []);
    await shot('wrapper-inside');

    await path.getByText('Info').click();
    await path.getByText('Message').waitFor();
    assert.equal(
        await rows.filter({ hasText: 'Frame' }).locator('button.item').getAttribute('aria-current'),
        'true',
    );
    await path.getByText('Done', { exact: true }).click();
    await path.waitFor({ state: 'detached' });
    await frame(0).locator('label[style*="rgb(255, 136, 0)"]').waitFor();
    assert.equal(await fs.readFile(source, 'utf8'), base);
    const file = join(dirname(definition), 'Frame.vue');
    assert.doesNotMatch(await fs.readFile(file, 'utf8'), /ff8800/);
});

test('a color stays after a drag in the picker, and a drag back adds no step', async (t) => {
    const { page, frame, button } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'section' }).click();
    await button('Edit text color').click();
    const square = await page.locator('.paint-picker:popover-open .spectrum').boundingBox();
    assert.ok(square);
    const { x, y } = square;
    const root = frame(0).locator('section');
    const field = page.locator('aside.right input[aria-label="Text color"]');

    async function drag(from: number, to: number): Promise<void> {
        await page.mouse.move(x + from, y + 40);
        await page.mouse.down();

        for (let step = 1; step <= 4; step++) {
            await page.mouse.move(x + from + ((to - from) * step) / 4, y + 40);
            await page.waitForTimeout(30);
        }

        await page.mouse.up();
        await page.waitForTimeout(200);
    }

    const before = await field.inputValue();
    await drag(40, 150);
    const first = await field.inputValue();
    assert.notEqual(first, before);
    assert.match((await root.getAttribute('style')) ?? '', /color: rgb/);

    await drag(150, 60);
    const second = await field.inputValue();
    assert.notEqual(second, first);

    // This drag ends at the color that is already there.
    await drag(60, 60);
    await button('Undo').click();
    await page.waitForFunction(
        (value) =>
            document.querySelector<HTMLInputElement>('aside.right input[aria-label="Text color"]')
                ?.value === value,
        first,
    );
});

test('a color token stays after a slow click', async (t) => {
    const { page, frame, button } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'section' }).click();
    await button('Edit text color').click();
    const picker = page.locator('.paint-picker:popover-open');
    await picker.getByRole('button', { name: 'Tokens', exact: true }).click();
    const name = '--color-black';
    const token = picker.locator(`.token-list [data-tooltip="${name}"]`);
    await token.hover();
    const root = frame(0).locator(`section[style*="var(${name})"]`);
    await root.waitFor();
    await token.click();
    await picker.waitFor({ state: 'detached' });
    await page.mouse.move(700, 850);
    await page.waitForTimeout(200);
    assert.equal(await root.count(), 1);

    // The page changes the color in steps. The field shows the last one.
    await page.waitForFunction(
        () =>
            document.querySelector<HTMLInputElement>('aside.right input[aria-label="Text color"]')
                ?.value === '#000000',
    );
});

test('a double-click on the canvas opens each component down to its layers', async (t) => {
    const { page, frame } = await workspace(t, false, 'wrapper');
    const path = page.locator('.component-path');
    const { x, y, width, height } = await boxOf(frame(0).locator('label'));

    function open(): Promise<void> {
        return page.mouse.dblclick(x + width / 2, y + height / 2);
    }

    await page.locator('.layer-tree .tree-line').filter({ hasText: 'Info' }).dblclick();
    await path.getByText('Info').waitFor();
    await page.locator('.world .site[data-site-name="Frame"]').waitFor();
    await open();
    await path.getByText('Frame').waitFor();
    await page.locator('.layer-tree .tree-line').filter({ hasText: 'label' }).waitFor();
    await page.locator('.world .site[data-site-name="label"]').waitFor();
    assert.equal(await page.getByText('This text comes from').count(), 0);

    // There is nothing left to open, so now the editor says where to change the text.
    await open();
    await page
        .getByText('This text comes from a prop. Change it where the component is used.')
        .first()
        .waitFor();
});

test('each layer of an opened component has a row or a reason, and one name', async (t) => {
    const { page } = await workspace(t, false, 'imported');
    const rows = page.locator('.layer-tree .tree-line');
    const inspector = page.locator('aside.right');
    const wide = rows.filter({ hasText: 'span' });
    await wide.click();
    await inspector.getByText('span', { exact: true }).first().waitFor();
    assert.equal(await page.locator('.world .site[data-site-name="component"]').count(), 1);
    await wide.hover();
    assert.equal(await rows.filter({ hasText: 'component' }).count(), 0);

    await rows.filter({ hasText: 'Info' }).dblclick();
    await page.locator('.component-path').getByText('Info').waitFor();
    await rows.filter({ hasText: 'Query' }).waitFor();
    await inspector
        .getByText('Query comes from ../controls. Penbend can show it', { exact: false })
        .waitFor();
    await rows.first().click();
    await page.getByRole('button', { name: 'Select root layer', exact: true }).click();
    await inspector.getByText('Query comes from ../controls.', { exact: false }).waitFor();
    await page.locator('.component-path').getByText('Done', { exact: true }).click();

    await rows.filter({ hasText: 'Bare' }).dblclick();
    await page.locator('.component-path').getByText('Bare').waitFor();
    await inspector
        .getByText('This component has no layers that you can edit here.', { exact: false })
        .waitFor();
    assert.equal(
        await page.getByRole('button', { name: 'Select root layer', exact: true }).count(),
        0,
    );
});

test('Review shows a shared component with its values, on the background of the canvas', async (t) => {
    const { page, shot } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'Frame' }).dblclick();
    await rows.filter({ hasText: 'label' }).click();
    const field = page.locator('aside.right').getByLabel('Text color', { exact: true }).first();
    await field.fill('#ff8800');
    await field.press('Enter');
    await page.locator('.component-path').getByText('Done', { exact: true }).click();
    await page
        .getByRole('button', { name: /^Review \d+$/ })
        .last()
        .click();
    const frame = page.locator('dialog .viewport iframe');
    await frame.contentFrame().locator('label').getByText('short').waitFor();
    await shot('review-shared');
    assert.equal(await frame.evaluate((el) => getComputedStyle(el).colorScheme), 'normal');

    function background(el: Element): string {
        return getComputedStyle(el).backgroundColor;
    }

    assert.equal(
        await frame.locator('..').evaluate(background),
        await page.locator('.studio').evaluate(background),
    );
});

test('Review takes the values of an older draft from the layer that shows the component', async (t) => {
    const { page, shot } = await workspace(t, false, 'draft');
    await page
        .getByRole('button', { name: /^Review \d+$/ })
        .last()
        .click();
    const frame = page.locator('dialog .viewport iframe').contentFrame();
    await frame.locator('section').waitFor();
    await shot('review-draft');
    await frame.locator('label').getByText('short').waitFor();
    assert.equal(await frame.locator('input').inputValue(), 'Penbend');
});

test('the number and the mode of a size have their own space', async (t) => {
    const { page } = await workspace(t, false, 'wrapper');
    const rows = page.locator('.layer-tree .tree-line');
    await rows.filter({ hasText: 'Info' }).dblclick();
    await rows.filter({ hasText: 'section' }).click();
    const sizes = page.locator('aside.right .sized.hugging');
    await sizes.first().waitFor();
    const gaps = await sizes.evaluateAll((fields) =>
        fields.map((field) => {
            const mode = field.querySelector('select')!;
            const input = field.querySelector('input')!;
            mode.add(new Option('spacing × 9', 'long', true, true));

            return mode.getBoundingClientRect().left - input.getBoundingClientRect().right;
        }),
    );
    assert.ok(gaps.length > 0 && gaps.every((gap) => gap >= -1), JSON.stringify(gaps));
});

for (const framework of ['Vue', 'React']) {
    test(`${framework} keeps the width of a new line, also the width that a browser gives it`, async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'scope');
        await page.locator('.layer-tree .tree-line').filter({ hasText: 'h1' }).first().click();
        const target = frame(0).locator('h1').first();

        for (const line of ['border', 'outline']) {
            await page.getByRole('button', { name: 'Add ' + line, exact: true }).click();
            const label = line === 'border' ? 'Border width' : 'Outline width';
            const field = page.locator('aside.right').getByLabel(label, { exact: true });

            // A line with a style and without a width has 3 pixels.
            for (const width of ['5', '3']) {
                await field.fill(width);
                await field.press('Enter');
                const style = await target.elementHandle();
                await page.waitForTimeout(250);
                assert.match(
                    (await style!.getAttribute('style')) ?? '',
                    new RegExp(`${line}(?:-width)?: [^;]*\\b${width}px`),
                );
            }
        }
    });

    for (const place of ['page', 'opened component']) {
        test(`${framework} has no change after each style of a ${place} goes back`, async (t) => {
            const { page, frame } = await workspace(t, framework === 'React', 'scope');
            const rows = page.locator('.layer-tree .tree-line');
            const inspector = page.locator('aside.right');
            const review = page.getByRole('button', { name: /^Review \d+$/ });
            const [layer, element] = place === 'page' ? ['h1', 'h1'] : ['button', 'main button'];

            if (place !== 'page') {
                await rows.filter({ hasText: 'Info' }).first().dblclick();
                await page.locator('.component-path').getByText('Done').waitFor();
            }

            await rows.filter({ hasText: layer }).first().click();
            const target = frame(0).locator(element).first();

            async function style(): Promise<string> {
                return (await target.getAttribute('style')) ?? '';
            }

            const before = await style();

            async function press(name: string): Promise<void> {
                await page.getByRole('button', { name, exact: true }).first().click();
            }

            // The page follows the design after a short time.
            async function follows(isReady: (value: string) => boolean): Promise<void> {
                for (let tries = 0; tries < 40 && ! isReady(await style()); tries++) {
                    await page.waitForTimeout(50);
                }
            }

            async function unchanged(step: string): Promise<void> {
                await follows((value) => value === before);
                assert.equal(await style(), before, step);
                await review.first().waitFor({ state: 'detached' });
            }

            for (const [on, off] of [
                ['Hide layer', 'Show layer'],
                ['Add shadow', 'Remove shadow'],
                ['Add border', 'Remove border'],
                ['Add fill', 'Remove fill'],
            ]) {
                const add = page.getByRole('button', { name: on, exact: true });

                if (! (await add.count())) {
                    // A button has a fill and a border from the browser.
                    assert.match(on, /fill|border/);
                    continue;
                }

                await press(on);
                await review.first().waitFor();
                await press(off);
                await unchanged(off);
            }

            for (const [name, value] of [
                ['Opacity', '40'],
                ['Radius', '9'],
                ['Text color', '#336699'],
            ]) {
                const field = inspector.getByLabel(name, { exact: true }).first();
                const old = await field.inputValue();
                const shown = await style();
                await field.fill(value);
                await field.press('Enter');
                await review.first().waitFor();

                // The answer of the page replaces the text of the color field.
                await follows((next) => next !== shown);
                await page.waitForTimeout(150);
                await field.fill(old);
                await field.press('Enter');
                await unchanged(name);
            }

            // The styles of a layer are not a change for the same layer, also before the page
            // answers the last edit.
            const color = inspector.getByLabel('Text color', { exact: true }).first();
            const old = await color.inputValue();
            const shown = await style();
            await color.fill('#336699');
            await color.press('Enter');
            await follows((next) => next !== shown);
            await page.waitForTimeout(150);
            await color.fill(old);
            await color.press('Enter');
            await page.keyboard.press('ControlOrMeta+Alt+KeyC');
            await page.waitForTimeout(300);
            await page.keyboard.press('ControlOrMeta+Alt+KeyV');
            await page.waitForTimeout(300);
            await unchanged('Paste style');
        });
    }
}

test('a component without known props says that the code sets them', async (t) => {
    const { page } = await workspace(t, true, 'untyped');
    await page.locator('.layer-tree .tree-line').filter({ hasText: 'Blue' }).click();
    await page
        .locator('aside.right')
        .getByText('The code sets the props of this component.', { exact: true })
        .waitFor();
});

test('a shared Tailwind preview keeps the inline gap and selection through cancellation', async (t) => {
    const { page, frame, button } = await workspace(t, false, 'scope');
    const rows = page.locator('.layer-tree button.item');
    await rows.filter({ hasText: 'Info' }).last().dblclick();
    const root = rows.filter({ hasText: 'button' }).first();
    await root.click();
    const gap = page.locator('aside.right input[aria-label="Gap"]');
    await gap.fill('18');
    await gap.press('Enter');
    const styled = frame(0).locator('button[style*="18px"]');
    await styled.nth(1).waitFor();

    await button('Component actions').click();
    await page.getByRole('menuitem', { name: 'Edit Tailwind classes' }).click();
    const radius = page.getByLabel('Tailwind Radius', { exact: true });
    await radius.click();
    await radius.locator('option[value="rounded-4xl"]').hover();
    await styled.and(frame(0).locator('.rounded-4xl')).nth(1).waitFor();
    await page.keyboard.press('Escape');
    await styled.and(frame(0).locator(':not(.rounded-4xl)')).nth(1).waitFor();
    assert.equal(await root.getAttribute('aria-current'), 'true');
});

for (const last of ['rounded-lg', 'rounded-4xl']) {
    test(
        'a shared Tailwind change to ' + last + ' keeps its tool open while the project builds',
        async (t) => {
            const { page, frame, button } = await workspace(t, false, 'scope');
            const rows = page.locator('.layer-tree button.item');
            await rows.filter({ hasText: 'Info' }).last().dblclick();
            await rows.filter({ hasText: 'button' }).first().click();
            await button('Component actions').click();
            await page.getByRole('menuitem', { name: 'Edit Tailwind classes' }).click();
            const radius = page.getByLabel('Tailwind Radius', { exact: true });
            await radius.waitFor();
            const opened = await radius.elementHandle();

            // The preview of the first change starts while the project still builds the second change.
            async function hold(
                url: RegExp,
                matches: (request: Request) => boolean = () => true,
            ): Promise<() => void> {
                const gate = createGate();
                await page.route(url, async (route) => {
                    if (matches(route.request())) {
                        await gate.opened;
                    }

                    await route.fallback();
                });

                return gate.open;
            }

            const startPreview = await hold(/penbend-frame/);
            await radius.selectOption('rounded-4xl');
            await page.locator('.world iframe').nth(1).waitFor({ state: 'attached' });
            const finishBuild = await hold(/vite/, (request) => request.method() === 'POST');
            await radius.selectOption('rounded-lg');
            startPreview();
            await frame(0).locator('button.rounded-4xl').first().waitFor();
            await page.waitForFunction(
                () => document.querySelectorAll('.world iframe').length === 1,
            );
            await radius.selectOption(last);
            finishBuild();
            await frame(0)
                .locator('button.' + last)
                .first()
                .waitFor();
            const size = last === 'rounded-lg' ? '8px' : '32px';
            await page
                .locator('aside.right')
                .getByText(size, { exact: true })
                .first()
                .waitFor({ timeout: 5000 });
            assert.equal(await opened.evaluate((element) => element.isConnected), true);
        },
    );
}

for (const react of [false, true]) {
    test(
        (react ? 'React' : 'Vue') + ' keeps the options in place while hovering previews one',
        async (t) => {
            const { page, frame } = await workspace(t, react, 'scope');
            const rows = page.locator('.layer-tree button.item');
            await rows.filter({ hasText: 'Info' }).last().dblclick();
            await rows.filter({ hasText: 'button' }).first().click();
            const align = page.getByLabel('Align items', { exact: true });
            await align
                .locator('option:checked')
                .filter({ hasText: 'normal' })
                .waitFor({ state: 'attached' });
            await align.click();
            const center = align.locator('option[value="center"]');
            const place = await boxOf(center);

            async function applied(value: string): Promise<void> {
                return frame(0)
                    .locator('button')
                    .first()
                    .evaluate(
                        (element, value) =>
                            new Promise<void>((done) => {
                                function check(): void {
                                    if (getComputedStyle(element).alignItems === value) {
                                        done();
                                    } else {
                                        setTimeout(check, 20);
                                    }
                                }

                                check();
                            }),
                        value,
                    );
            }

            await center.hover();
            await applied('center');
            await page.waitForTimeout(300);
            assert.deepEqual(await boxOf(center), place);
            await page.keyboard.press('Escape');
            await applied('normal');
            await align.selectOption('center');
            await applied('center');
            await align
                .locator('option:checked')
                .filter({ hasText: 'Center' })
                .waitFor({ state: 'attached' });
        },
    );
}

test('a chosen option fits on one line beside its reset button', async (t) => {
    const { page } = await workspace(t, false, 'scope');
    const rows = page.locator('.layer-tree button.item');
    await rows.filter({ hasText: 'Info' }).last().dblclick();
    await rows.filter({ hasText: 'button' }).first().click();
    const justify = page.getByLabel('Justify', { exact: true });
    await justify.selectOption('space-between');
    await page.getByRole('button', { name: 'Reset Justify', exact: true }).waitFor();
    const cut = await justify.evaluate((element: HTMLSelectElement) => {
        const style = getComputedStyle(element);
        const text = document.createElement('canvas').getContext('2d')!;
        text.font = style.font;
        const room =
            element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);

        return [...element.options]
            .map((option) => option.text.trim())
            .filter((name) => text.measureText(name).width > room);
    });
    assert.deepEqual(cut, []);
    const lines = await justify.evaluate((element: HTMLSelectElement) => {
        element.selectedOptions[0].textContent = 'An option with a very long name';

        return element.scrollHeight / element.clientHeight;
    });
    assert.equal(lines, 1);
});

test('the border fields describe the sides that have a border', async (t) => {
    const { page, frame } = await workspace(t, false, 'border');

    function row(name: string | RegExp): Locator {
        return page.locator('.layer-tree').getByRole('button', { name });
    }

    const color = page.getByLabel('Border color', { exact: true });
    await row(/^p short/).click();
    await color.waitFor();
    assert.equal(await color.inputValue(), '#336699');
    assert.equal(await page.getByLabel('Border side', { exact: true }).inputValue(), 'bottom');
    await page.getByRole('button', { name: 'Border style', exact: true }).click();
    assert.equal(await page.getByRole('menuitemradio', { checked: true }).innerText(), 'Solid');
    await page.keyboard.press('Escape');
    await color.fill('#ff8800');
    await page.keyboard.press('Enter');
    await frame(0).locator('p[style*="255, 136, 0"]').waitFor();
    assert.equal(
        await frame(0)
            .locator('p')
            .evaluate((element) => getComputedStyle(element).borderWidth),
        '0px 0px 1px',
    );
    await row(/^i long/).click();
    await page.waitForFunction(
        () =>
            document.querySelector<HTMLInputElement>('[aria-label="Border color"]')?.value ===
            'Mixed',
    );
});

for (const react of [false, true]) {
    test(
        (react ? 'React' : 'Vue') + ' lists the elements that the page shows at the current width',
        async (t) => {
            const { page, frame } = await workspace(t, react, 'unseen');
            const rows = page.locator('.layer-tree .tree-line');

            function row(name: string | RegExp): Locator {
                return page.locator('.layer-tree').getByRole('button', { name });
            }

            function names(): Promise<string[]> {
                return rows.evaluateAll((lines: HTMLElement[]) =>
                    lines.map((line) => line.innerText.trim().replace(/\s+/g, ' ')),
                );
            }

            // The wrapper of the buttons and the spacer are a part of the layout. The hidden menu is not.
            const header = [
                'Message',
                'main',
                'header',
                'b short',
                'spacer',
                'div',
                'button Import',
                'button Create',
            ];
            await row(/^em/).waitFor();
            assert.deepEqual(await names(), [...header, 'em Small']);
            assert.equal(await page.locator('.layer-tree .tree-line.muted').count(), 0);

            await row(/^Message/).click();
            await page.getByRole('button', { name: 'Desktop', exact: true }).click();
            await row(/^strong/).waitFor();
            assert.deepEqual(await names(), [...header, 'strong Large']);
            await page.getByRole('button', { name: 'Mobile', exact: true }).click();
            await row(/^em/).waitFor();
            assert.deepEqual(await names(), [...header, 'em Small']);

            // An empty flexible element has a width, so the canvas can point at it.
            await row(/^spacer/).click();
            await page.locator('.selection > span').filter({ hasText: 'spacer' }).waitFor();
            await page.getByLabel('Width', { exact: true }).first().waitFor();

            // A click on the canvas still passes a wrapper that has no box.
            await row(/^header/).click();
            await frame(0).getByText('Import').waitFor();
            await page
                .locator('.world [data-site-name="button"]')
                .first()
                .dblclick({ position: { x: 4, y: 4 } });
            await row(/^button Import/)
                .and(page.locator('[aria-current=true]'))
                .waitFor();
        },
    );
}

test('layer diamonds identify components that open on double-click', async (t) => {
    const { page } = await workspace(t, false, 'layers');

    function row(name: string): Locator {
        return page.locator('.layer-tree button.item').filter({ hasText: name });
    }

    const path = page.locator('.component-path');
    await row('Info').locator('svg.pink').waitFor();
    assert.match(
        (await row('Info').getAttribute('data-tooltip')) ?? '',
        /Double-click to edit component/,
    );

    for (const [name, icon] of [
        ['Glyph', 'spline'],
        ['Query', 'text-cursor-input'],
    ]) {
        const control = row(name);
        await control.locator('svg.lucide-' + icon).waitFor();
        await control.dblclick();
        assert.equal(await control.getAttribute('aria-current'), 'true');
        assert.equal(await path.count(), 0);
        assert.equal(await page.locator('.trail .lucide-diamond').count(), 0);
    }

    await row('Info').dblclick();
    await path.getByText('Done', { exact: true }).waitFor();
});

for (const framework of ['Vue', 'React']) {
    test(
        framework + ' double-click edits a computed heading in the code, with undo and reset',
        async (t) => {
            const { page, frame, button, source, base, shot } = await workspace(
                t,
                framework === 'React',
                'heading',
            );
            const preview = frame(0);
            const heading = preview.locator('h1');
            const hit = page.locator('.world .site[data-site-name="h1"] .text-hit').first();
            const editor = heading.getByRole('textbox', { name: /^Edit Text · Message/ });
            const original = preview.getByRole('heading', { name: 'All files', exact: true });
            const changed = preview.getByRole('heading', { name: 'My files', exact: true });
            await page.locator('.layer-tree').getByText('h1', { exact: true }).first().click();
            await original.waitFor();
            await hit.hover();
            assert.equal(await page.locator('.vue-spacing .fit, .quick-type').count(), 0);
            await page.getByRole('button', { name: 'Font', exact: true }).waitFor();
            await hit.dblclick();
            await editor.fill('Discard me');
            await page.keyboard.press('Escape');
            await original.waitFor();
            await hit.dblclick();
            await editor.fill('My files');
            await page.keyboard.press('Enter');
            await changed.waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await original.waitFor();
            await page.keyboard.press('ControlOrMeta+Shift+z');
            await changed.waitFor();
            await shot('heading');
            await button('Reset text').click();
            await original.waitFor();
            assert.equal(await page.getByText('Not saved to code').count(), 0);
            assert.equal(await fs.readFile(source, 'utf8'), base);
        },
    );

    test(
        framework +
            ' texts beside an icon have their own rows, and a translation saves to its file',
        async (t) => {
            const { page, frame, source, shot } = await workspace(
                t,
                framework === 'React',
                'texts',
            );
            const tree = page.locator('.layer-tree');
            const preview = frame(0);

            function row(name: string): Locator {
                return tree.getByRole('button', { name, exact: true });
            }

            function names(): Promise<string[]> {
                return tree
                    .locator('.tree-line')
                    .evaluateAll((rows: HTMLElement[]) =>
                        rows.map((item) => item.innerText.trim().split('\n')[0]),
                    );
            }

            async function type(value: string): Promise<void> {
                await preview.getByRole('textbox').fill(value);
                await page.keyboard.press('Enter');
            }

            await row('Hello').waitFor();
            const rows = await names();
            const button = rows.findIndex((name) => name.startsWith('button'));
            assert.match(rows[button + 1], /^svg/);
            assert.deepEqual(rows.slice(button + 2, button + 4), ['Hello', 'Ann']);

            // The space beside a short text belongs to it too.
            await tree.getByRole('button', { name: /^i short/ }).click();
            const short = await boxOf(page.locator('.world .site[data-site-name="i"]'));
            await page.mouse.dblclick(short.x + short.width - 4, short.y + short.height / 2);
            await type('brief');
            await preview.getByText('brief', { exact: true }).waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await preview.getByText('short', { exact: true }).waitFor();

            // A layer with one text has no row for it, so its own row starts the edit.
            await tree.getByRole('button', { name: /^i short/ }).dblclick();
            await type('brief');
            await preview.getByText('brief', { exact: true }).waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await preview.getByText('short', { exact: true }).waitFor();

            await row('Hello').dblclick();
            await type('Hi');
            await preview.getByRole('button', { name: 'Hi Ann', exact: true }).waitFor();
            await page.locator('.world .site[data-site-name="h1"]').click();
            await page.locator('.world .site[data-site-name="h1"] .text-hit').dblclick();
            await type('Good day');
            await preview.getByRole('heading', { name: 'Good day' }).waitFor();

            const total = page.locator('.world .site[data-site-name="p"] .text-hit').first();
            await tree.getByRole('button', { name: /^p/ }).first().click();
            await total.dblclick();
            await type('Many');
            await preview.getByText('Many visits', { exact: true }).waitFor();
            await page
                .getByText('Not saved to code. This text comes from data or a calculation.')
                .first()
                .waitFor();
            await shot('texts');

            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            const dialog = page.getByRole('dialog', { name: 'Project changes' });
            await dialog
                .getByRole('group')
                .filter({ hasText: 'Not saved to code' })
                .getByText('Many')
                .waitFor();
            await dialog.getByRole('button', { name: 'en.json' }).click();
            await dialog.getByText('+{ "page": { "title": "Good day" } }').waitFor();
            await dialog.getByRole('button', { name: /^Message\./ }).click();
            await shot('texts-review');
            const hello = dialog.getByRole('checkbox', { name: /button/ });
            await hello.uncheck();
            await dialog.getByRole('button', { name: 'Apply 1 change to en.json' }).waitFor();
            await hello.check();
            await dialog.getByRole('button', { name: 'Apply 2 changes to 2 files' }).click();
            await dialog
                .getByRole('button', { name: /^Apply|^Write|^Confirm/ })
                .last()
                .click();
            await dialog.waitFor({ state: 'detached' });
            assert.match(await fs.readFile(source, 'utf8'), /\/>Hi \{/);
            assert.match(
                await fs.readFile(join(source, '../../locales/en.json'), 'utf8'),
                /Good day/,
            );
            await preview.getByRole('heading', { name: 'Good day' }).waitFor();
            await preview.getByRole('button', { name: 'Hi Ann', exact: true }).waitFor();

            // A text of the design survives the save and a change of the file on disk.
            await preview.getByText('Many visits', { exact: true }).waitFor();
            const code = await fs.readFile(source, 'utf8');
            await fs.writeFile(source, code.replace('short', 'small'));
            await preview.getByText('small', { exact: true }).waitFor();
            await preview.getByText('Many visits', { exact: true }).waitFor();
        },
    );

    test(framework + ' edits a text of a shared component in every use', async (t) => {
        const { page, frame, source, base, shot } = await workspace(
            t,
            framework === 'React',
            'shared-texts',
        );
        const tree = page.locator('.layer-tree');
        const buttons = frame(0).locator('main button');
        await tree.getByText('Info', { exact: true }).first().dblclick();
        const text = page.locator('.world .site[data-site-name="button"] .text-hit');
        await tree.getByText('button', { exact: true }).click();
        await text.dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        await page.keyboard.press('Enter');
        await buttons.filter({ hasText: 'Close' }).nth(1).waitFor();
        assert.deepEqual(await buttons.allTextContents(), ['Close3', 'Close3']);
        await shot('shared-text');
        await tree.getByText('b', { exact: true }).click();
        await page.locator('.world .site[data-site-name="b"] .text-hit').dblclick();
        await page
            .getByText('Not saved to code. This text comes from data or a calculation.')
            .first()
            .waitFor();
        assert.equal(await frame(0).getByRole('textbox').count(), 0);
        assert.equal(await fs.readFile(source, 'utf8'), base);
    });

    test(framework + ' lists the components inside an opened component', async (t) => {
        const { page, frame, source, base } = await workspace(t, framework === 'React', 'nested');
        const rows = page.locator('.layer-tree .tree-line');

        function names(): Promise<string[]> {
            return rows.evaluateAll((lines: HTMLElement[]) =>
                lines.map((line) => line.innerText.trim().replace(/\s+/g, ' ')),
            );
        }

        await rows.filter({ hasText: 'Info' }).first().dblclick();
        await rows.filter({ hasText: 'h3' }).waitFor();
        await rows.filter({ hasText: 'Pair' }).waitFor();
        assert.deepEqual(
            (await names()).map((name) => name.split(' ')[0]),
            ['Info', 'article', 'h3', 'Badge', 'u', 'u', 'Tip', 'Badge', 'Pair'],
        );

        await rows.filter({ hasText: 'Badge' }).last().click();
        const box = await boxOf(page.locator('.selection'));
        const badge = await boxOf(frame(0).getByText('Two').first());
        assert.ok(Math.abs(box.x - badge.x) < 2 && Math.abs(box.width - badge.width) < 2);

        const inspector = page.locator('aside.right');
        const label = inspector.getByRole('textbox', { name: 'label', exact: true });
        assert.equal(await label.inputValue(), 'Two');
        assert.equal(
            await inspector.getByRole('textbox', { name: 'tone', exact: true }).inputValue(),
            'calm',
        );
        await label.fill('Changed');
        await label.press('Enter');
        await frame(0).getByText('Changed').nth(1).waitFor();
        assert.deepEqual(await frame(0).locator('b').allTextContents(), [
            'One',
            'Changed',
            'One',
            'Changed',
        ]);
        assert.equal(await fs.readFile(source, 'utf8'), base);
    });

    test(framework + ' opens a component inside an opened component in place', async (t) => {
        const { page, frame, source, base } = await workspace(t, framework === 'React', 'nested');
        const rows = page.locator('.layer-tree .tree-line');
        const second = frame(0).getByText('Two').first();
        await rows.filter({ hasText: 'Info' }).first().dblclick();
        await rows.filter({ hasText: 'Pair' }).waitFor();
        const before = await boxOf(second);
        await rows.filter({ hasText: 'Badge' }).last().dblclick();
        const layer = rows.filter({ hasText: /^\s*b\s*Two/ });
        await layer.waitFor();
        assert.equal(await page.locator('.world iframe').count(), 1);
        assert.deepEqual(await boxOf(second), before);
        await layer.click();
        const box = await boxOf(page.locator('.selection'));
        assert.ok(Math.abs(box.x - before.x) < 2 && Math.abs(box.y - before.y) < 2);

        const radius = page.locator('aside.right').getByLabel('Radius', { exact: true }).first();
        await radius.fill('9');
        await radius.press('Enter');
        await frame(0).locator('b[style*="9px"]').nth(3).waitFor();

        await page.locator('.component-path').getByText('Info').click();
        await rows.filter({ hasText: 'Pair' }).dblclick();
        await rows.filter({ hasText: 'Right' }).waitFor();
        assert.deepEqual(
            await rows
                .allInnerTexts()
                .then((lines) => lines.map((line) => line.trim().replace(/\s+/g, ' '))),
            ['Pair', 'i Left', 'i Right'],
        );
        assert.equal(await fs.readFile(source, 'utf8'), base);
    });

    test(
        framework + ' selects and opens a card of a list, without fields for its data',
        async (t) => {
            const { page, frame, source, base, shot } = await workspace(
                t,
                framework === 'React',
                'cards',
            );
            const rows = page.locator('.layer-tree .tree-line');
            await rows.filter({ hasText: 'Info' }).nth(1).waitFor();
            assert.deepEqual(
                await rows.evaluateAll((lines: HTMLElement[]) =>
                    lines.map((line) => line.innerText.trim().replace(/\s+/g, ' ')),
                ),
                ['Message', 'main', 'h1 short', 'Info Red Open', 'Info Blue Open'],
            );

            // Click the second card on the canvas. Its parent was the only layer there before.
            await rows.filter({ hasText: 'h1' }).click();
            const blue = await boxOf(frame(0).locator('article').nth(1));
            await page.mouse.click(blue.x + blue.width - 9, blue.y + 9);
            await page
                .locator('.layer-tree [aria-current=true]')
                .filter({ hasText: 'Blue' })
                .waitFor();
            const inspector = page.locator('aside.right');
            await inspector.getByText('Edit component', { exact: true }).waitFor();
            assert.equal(await inspector.getByRole('textbox').count(), 0);
            await inspector.getByText('Set by Message', { exact: true }).waitFor();
            assert.deepEqual(await inspector.locator('.controlled dd').allInnerTexts(), ['Blue']);
            await shot('card');

            await page.mouse.dblclick(blue.x + blue.width - 9, blue.y + 9);
            await page.locator('.component-path').getByText('Done', { exact: true }).waitFor();
            await rows.filter({ hasText: 'Open' }).last().dblclick();
            await frame(0).getByRole('textbox').fill('View');
            await page.keyboard.press('Enter');
            await frame(0).getByText('View').nth(1).waitFor();
            assert.deepEqual(
                await frame(0).locator('article').allInnerTexts(),
                ['Red\nView', 'Blue\nView'].map((text) => text.replace('\n', '')),
            );
            assert.equal(await fs.readFile(source, 'utf8'), base);
        },
    );

    test(
        framework + ' keeps the page and its layers on screen while a changed preview loads',
        async (t) => {
            const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
            const tree = page.locator('.layer-tree');
            await tree.getByText('Info', { exact: true }).first().dblclick();
            await tree.getByText('button', { exact: true }).click();
            const text = page.locator('.world .site[data-site-name="button"] .text-hit');
            await text.waitFor();
            await page.evaluate(() => {
                function rows(): number {
                    return document.querySelectorAll('.layer-tree .tree-line').length;
                }

                window.start = rows();
                window.fewest = window.start;
                window.placeholders = 0;
                requestAnimationFrame(function sample() {
                    window.fewest = Math.min(window.fewest, rows());
                    window.placeholders += document.querySelectorAll('.world .view-loading').length;
                    requestAnimationFrame(sample);
                });
            });
            await text.dblclick();
            await frame(0).getByRole('textbox').fill('Close');
            await page.keyboard.press('Enter');
            await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
            await page.waitForFunction(
                () => document.querySelectorAll('.world iframe').length === 1,
            );
            const seen = await page.evaluate(() => [
                window.placeholders,
                window.fewest - window.start,
            ]);
            assert.deepEqual(seen, [0, 0]);
        },
    );

    test(framework + ' shows the logo until the edited components are on screen', async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().dblclick();
        await page.locator('.world .site[data-site-name="button"] .text-hit').dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        const saved = page.waitForResponse('**/local/save');
        await page.keyboard.press('Enter');
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await saved;
        await page.addInitScript(() => {
            window.look = () => ({
                rows: document.querySelectorAll('.layer-tree .tree-line').length,
                placeholders: document.querySelectorAll('.world .view-loading').length,
                pages: [...document.querySelectorAll<HTMLIFrameElement>('.world iframe')].map(
                    (view) => view.srcdoc.length,
                ),
            });
            requestAnimationFrame(function sample() {
                const logo = document.querySelector('[data-ui="splash"]');
                window.covered ||= !! logo;

                if (
                    document.querySelector('.studio') &&
                    (! logo || Number(getComputedStyle(logo).opacity) < 1)
                ) {
                    window.opened = window.look();
                } else {
                    requestAnimationFrame(sample);
                }
            });
        });
        await page.reload();
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
        const [covered, opened, complete] = await page.evaluate(() => [
            window.covered,
            window.opened,
            window.look(),
        ]);
        assert.equal(covered, true);
        assert.deepEqual(opened, complete);
        assert.equal(complete.pages.length, 1);
        assert.ok(complete.rows > 1);

        // A preview that never answers does not keep the editor closed.
        await page.route('**/vite-preview', () => {});
        await page.clock.install();
        await page.reload();
        await page.locator('.world .view-loading').first().waitFor();
        assert.equal(await page.locator('[data-ui="splash"]').count(), 1);
        await page.clock.fastForward(10000);
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
    });

    test(framework + ' opens with one build and one page of the edited component', async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().dblclick();
        await page.locator('.world .site[data-site-name="button"] .text-hit').dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        const saved = page.waitForResponse('**/local/save');
        await page.keyboard.press('Enter');
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await saved;

        // The page arrives before its component, the slowest order.
        const builds: string[] = [];
        await page.route('**/vite-preview', async (route) => {
            const { path, shared, outline } = route.request().postDataJSON();

            // The layers of the component need no build.
            if (! outline) {
                builds.push(shared ? 'edited' : 'saved');
            }

            if (! shared && path.includes('Info')) {
                await new Promise((done) => setTimeout(done, 600));
            }

            await route.continue();
        });
        await page.addInitScript(() => {
            window.pages = new Set();
            new MutationObserver(() =>
                document
                    .querySelectorAll('.world iframe')
                    .forEach((view) => window.pages.add(view)),
            ).observe(document, { childList: true, subtree: true });
        });
        await page.reload();
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
        assert.ok(await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).isVisible());
        assert.deepEqual(builds, ['saved', 'edited']);
        assert.equal(await page.evaluate(() => window.pages.size), 1);
    });

    test(framework + ' keeps the saved page usable when its edits do not build', async (t) => {
        const { page, frame } = await workspace(t, framework === 'React', 'shared-texts');
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().dblclick();
        await page.locator('.world .site[data-site-name="button"] .text-hit').dblclick();
        await frame(0).getByRole('textbox').fill('Close');
        const saved = page.waitForResponse('**/local/save');
        await page.keyboard.press('Enter');
        await frame(0).locator('button').filter({ hasText: 'Close' }).nth(1).waitFor();
        await saved;
        await page.route('**/vite-preview', (route) =>
            route.request().postDataJSON().shared
                ? route.fulfill({ status: 422, json: { error: 'No build for these edits.' } })
                : route.continue(),
        );
        await page.reload();
        await page.locator('[data-ui="splash"]').waitFor({ state: 'detached' });
        await page.locator('.world').getByText('No build for these edits.').waitFor();
        await frame(0).locator('button').first().waitFor();
        await page.waitForFunction(
            () => document.querySelectorAll('.layer-tree .tree-line').length > 2,
        );
    });

    test(
        framework +
            ' font picker discovers project families and applies a Google font through review',
        async (t) => {
            const { page, frame, button, source, base, shot } = await workspace(
                t,
                framework === 'React',
                'fonts',
            );
            const requests: string[] = [];
            const headers = { 'Access-Control-Allow-Origin': '*' };
            await page.route('https://fonts.googleapis.com/**', (route) => {
                requests.push(route.request().url());

                return route.fulfill({
                    contentType: 'text/css',
                    headers,
                    body: '@font-face {font-family: \'DM Sans\'; font-weight: 400; font-style: normal; src: url(https://fonts.gstatic.com/s/test.ttf)}',
                });
            });
            await page.route('https://fonts.gstatic.com/**', (route) =>
                process.env.PB_FONT
                    ? route.fulfill({ path: process.env.PB_FONT, headers })
                    : route.abort(),
            );
            await page.locator('.layer-tree').getByText('main', { exact: true }).first().click();
            const picker = page.getByRole('button', { name: 'Font', exact: true });

            function option(name: string): Locator {
                return page.getByRole('option', { name, exact: true });
            }

            const search = page.getByRole('combobox', { name: 'Search fonts' });
            const request = page.waitForRequest((request) =>
                request.url().includes('DM+Sans:wght@400'),
            );
            await picker.click();
            await option('Brand Face').waitFor();
            await search.fill('Lobster');
            await option('Lobster').click();
            await frame(0).locator('main[style*="Lobster"]').waitFor();
            await picker.click();
            await option('--font-brand').click();
            const main = frame(0).locator('main');
            await frame(0).locator('main[style*="--font-brand"]').waitFor();
            assert.match(
                await main.evaluate((node) => getComputedStyle(node).fontFamily),
                /Brand Face/,
            );
            await picker.click();
            await search.fill('dm sans');
            await option('DM Sans').waitFor();
            await search.press('ArrowDown');
            await request;
            await frame(0).locator('main[style*="DM Sans"]').waitFor();
            await search.press('Escape');
            await frame(0).locator('main[style*="--font-brand"]').waitFor();
            await picker.click();
            await search.fill('dm sans');
            await option('DM Sans').click();
            await frame(0).locator('main[style*="DM Sans"]').waitFor();
            assert.ok(! requests.some((url) => url.includes('Lobster')));

            if (process.env.PB_FONT) {
                const preview = await (await page
                    .locator('.world iframe')
                    .first()
                    .elementHandle())!.contentFrame();
                await preview!.waitForFunction(() =>
                    [...document.fonts].some(
                        (face) => face.family.includes('DM Sans') && face.status === 'loaded',
                    ),
                );
                await picker.click();
                await search.fill('DM Sans');
                await page.waitForFunction(() =>
                    [...document.fonts].some(
                        (face) => face.family.includes('DM Sans') && face.status === 'loaded',
                    ),
                );
                await shot('font-menu');
                await search.press('Escape');
            }

            assert.equal(await fs.readFile(source, 'utf8'), base);
            const title = page.locator('aside.right header span.truncate').first();
            assert.ok((await boxOf(title)).width >= 40);
            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            const dialog = page.locator('dialog.project-changes');
            const include = dialog.getByRole('checkbox', { name: 'Import from Google Fonts' });
            await include.uncheck();
            await button(
                'Apply 1 change to Message.' + (framework === 'Vue' ? 'vue' : 'tsx'),
            ).waitFor();
            await include.check();
            await dialog
                .frameLocator('iframe')
                .first()
                .locator('#preview')
                .locator('main[style*="DM Sans"]')
                .waitFor();
            await button('Apply 2 changes to 2 files').click();
            await button('Confirm update').click();
            await dialog.waitFor({ state: 'detached' });
            const css = join(source, '../..', framework === 'React' ? 'theme.css' : 'style.css');
            assert.match(
                await fs.readFile(css, 'utf8'),
                /^@import url\("https:\/\/fonts.googleapis.com\/css2\?family=DM[+]Sans:/,
            );
            assert.match(await fs.readFile(source, 'utf8'), /font(?:-family|Family).*DM Sans/);
            await page.reload();
            await frame(0).locator('main[style*="DM Sans"]').waitFor();

            if (process.env.PB_FONT) {
                const preview = await (await page
                    .locator('.world iframe')
                    .first()
                    .elementHandle())!.contentFrame();
                await preview!.waitForFunction(() =>
                    [...document.fonts].some(
                        (face) => face.family.includes('DM Sans') && face.status === 'loaded',
                    ),
                );
            }
        },
    );

    test(
        framework + ' styles a conditional child like its parent and saves only explicit edits',
        async (t) => {
            const { page, frame, button, source, base } = await workspace(
                t,
                framework === 'React',
                'styles',
            );
            const inspector = page.locator('aside.right');

            function field(name: string): Locator {
                return inspector.getByLabel(name, { exact: true });
            }

            const main = frame(0).locator('main');
            await button('Desktop').click();
            await page.waitForFunction(
                () => document.querySelector<HTMLElement>('.world iframe')?.offsetWidth === 1440,
            );

            for (const name of ['div', 'main']) {
                await page.locator('.layer-tree').getByText(name, { exact: true }).first().click();
                await inspector.getByRole('group', { name: 'Layout' }).waitFor();
                assert.equal(await field('Font size').inputValue(), '17');
                assert.equal(await field('Gap').count(), 0);
                assert.equal(await field('Tailwind breakpoint').count(), 0);
            }

            await inspector.locator('.layout').getByText('Flex', { exact: true }).click();
            const points = inspector.locator('.points button');

            function positions(): Promise<number[][]> {
                return points.evaluateAll((buttons) =>
                    buttons.map((button) => {
                        const { x, y, width, height } = button.getBoundingClientRect();

                        return [x, y, width, height];
                    }),
                );
            }

            await points.first().waitFor();
            const initial = await positions();

            for (const point of await points.all()) {
                await point.hover();
                assert.deepEqual(await positions(), initial);
            }

            await field('Gap').fill('12');
            await field('Gap').press('Enter');
            await field('Font size').fill('21');
            await field('Font size').press('Enter');
            await frame(0).locator('main[style*="21px"]').waitFor();
            assert.deepEqual(
                await main.evaluate((node) => {
                    const style = getComputedStyle(node);

                    return [style.display, style.gap, style.fontSize];
                }),
                ['flex', '12px', '21px'],
            );
            await button('Reset typography').click();
            await frame(0).locator('main[style*="21px"]').waitFor({ state: 'detached' });
            assert.equal(await main.evaluate((node) => getComputedStyle(node).fontSize), '17px');
            await field('Font size').fill('22');
            await field('Font size').press('Enter');
            await frame(0).locator('main[style*="22px"]').waitFor();
            assert.equal(await fs.readFile(source, 'utf8'), base);
            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            const dialog = page.locator('dialog.project-changes');
            await dialog
                .locator('label.change')
                .filter({ hasText: 'font-size' })
                .getByRole('checkbox')
                .uncheck();
            await dialog
                .frameLocator('iframe')
                .locator('#preview')
                .locator('main[style*="12px"]:not([style*="22px"])')
                .waitFor();
            await dialog.getByRole('button', { name: /Apply \d+ change/ }).click();
            await button('Confirm update').click();
            await dialog.waitFor({ state: 'detached' });
            const saved = await fs.readFile(source, 'utf8');
            assert.equal(saved.replace(/<main .*?>/, '<main>'), base);
            const edited = saved.match(/<main .*?>/)![0];
            assert.match(edited, /flex/);
            assert.match(edited, /gap.*12/);
            assert.doesNotMatch(edited, /font|width|height/);
            await frame(0).locator('main[style*="22px"]').waitFor();
            await page
                .locator('aside.right header')
                .getByRole('button', { name: 'Review 1', exact: true })
                .waitFor();
        },
    );

    test(
        framework + ' edits structured instance props and keeps history through reload',
        async (t) => {
            const { page, frame, button, select, shot } = await workspace(
                t,
                framework === 'React',
                false,
            );
            const inspector = page.locator('aside.right');
            await inspector.locator('summary').filter({ hasText: 'options' }).click();
            const title = inspector.getByRole('textbox', { name: 'title', exact: true });
            await title.fill('Header');
            await title.press('Tab');
            await inspector.locator('summary').filter({ hasText: 'links' }).click();
            await button('Add item').click();
            const labels = inspector.getByRole('textbox', { name: 'label', exact: true });
            await labels.first().fill('Studio');
            await labels.first().press('Tab');
            await button('Add item').click();
            await labels.last().fill('Contact');
            await labels.last().press('Tab');
            await frame(0)
                .getByText(/Header Studio, Contact/)
                .waitFor();
            await inspector.getByRole('button', { name: 'Move item up' }).last().click();
            await frame(0)
                .getByText(/Header Contact, Studio/)
                .waitFor();
            await shot('props');
            await inspector.getByRole('button', { name: 'Remove item' }).first().click();
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await page.keyboard.press('ControlOrMeta+z');
            await frame(0)
                .getByText(/Header Contact, Studio/)
                .waitFor();
            await page.keyboard.press('ControlOrMeta+Shift+z');
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await page.getByText('Saved', { exact: true }).first().waitFor();
            await page.reload();
            await frame(0)
                .getByText(/Header Studio$/)
                .waitFor();
            await select();
            await inspector.locator('summary').filter({ hasText: 'links' }).click();
            await button('Reset links').click();
            await frame(0)
                .getByText(/short Header\s*$/)
                .waitFor();
        },
    );

    test(framework + ' edits the selected use in place without replacing its caller', async (t) => {
        const { page, frame, button, source, base, definition } = await workspace(
            t,
            framework === 'React',
            'scope',
        );
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await button('Tablet').click();
        const preview = page.locator('.world iframe');
        await page.waitForFunction(
            () => document.querySelector<HTMLElement>('.world iframe')?.offsetWidth === 768,
        );
        const second = frame(0).locator('button').nth(1);
        const before = await boxOf(second);
        await second.evaluate((node) => {
            window.originalButton = node;
        });
        const rows = page.locator('.layer-tree button.item');
        await rows.filter({ hasText: 'Info' }).last().dblclick();
        const done = page.locator('.component-path').getByText('Done', { exact: true });
        await done.waitFor();
        assert.equal(await preview.count(), 1);
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        assert.deepEqual(await boxOf(second), before);
        const root = rows.filter({ hasText: 'button' }).first();
        await root.click();
        const overlay = await boxOf(page.locator('.world .site[data-site-name="button"]'));
        assert.ok(Math.abs(overlay.y - before.y) < 2);
        await done.click();
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        assert.equal(
            await rows.filter({ hasText: 'Info' }).last().getAttribute('aria-current'),
            'true',
        );
        await rows.filter({ hasText: 'Info' }).last().dblclick();
        await root.click();
        const gap = page.locator('aside.right input[aria-label="Gap"]');

        async function expectGap(value: string): Promise<void> {
            const gaps = await frame(0)
                .locator('button')
                .evaluateAll((buttons) => buttons.map((node) => getComputedStyle(node).gap));
            assert.deepEqual(gaps, [value, value]);
        }

        const label = page.locator('aside.right .metric > span').filter({ hasText: /^Gap$/ });
        await label.scrollIntoViewIfNeeded();
        const box = await boxOf(label);
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 10, y, { steps: 5 });
        await frame(0).locator('button[style*="14px"]').first().waitFor({ timeout: 2500 });
        await expectGap('14px');
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        await page.keyboard.press('Escape');
        await page.mouse.up();
        await frame(0).locator('button[style*=": 4px"]').first().waitFor();
        await expectGap('4px');
        await gap.fill('18');
        await gap.press('Enter');
        await frame(0).locator('button[style*="18px"]').first().waitFor();
        await expectGap('18px');
        assert.equal(await second.evaluate((node) => node === window.originalButton), true);
        await fs.writeFile(source, base.replace('Heading', 'Changed'));
        await frame(0).getByText('Changed').waitFor();
        await expectGap('18px');
        await root.waitFor({ timeout: 3500 });
        const updated = await boxOf(page.locator('.world .site[data-site-name="button"]'));
        assert.ok(Math.abs(updated.y - (await boxOf(second)).y) < 2);
        await page.keyboard.press('Escape');
        await page.keyboard.press('ControlOrMeta+z');
        await frame(0).locator('button[style*=": 4px"]').first().waitFor();
        await expectGap('4px');
        await page.keyboard.press('ControlOrMeta+Shift+z');
        await frame(0).locator('button[style*="18px"]').first().waitFor();
        await page.getByText('Saved', { exact: true }).first().waitFor();
        await page.reload();
        await frame(0).locator('button[style*="18px"]').first().waitFor();
        assert.equal(await fs.readFile(source, 'utf8'), base.replace('Heading', 'Changed'));

        const original = await fs.readFile(definition, 'utf8');
        await fs.writeFile(definition, original.replace('short', 'Replacement'));
        const replacement = frame(0).getByText('Replacement').first();
        await replacement.waitFor({ timeout: 10000 });
        await expectGap('4px');
        await page.reload();
        await replacement.waitFor({ timeout: 10000 });
        await expectGap('4px');
        await fs.writeFile(definition, original);
        await frame(0).locator('button[style*="18px"]').first().waitFor({ timeout: 10000 });
        await expectGap('18px');
    });

    test(framework + ' keeps inserted layers selectable in a shared component', async (t) => {
        const { page, frame, button } = await workspace(t, framework === 'React', 'structure');
        const rows = page.locator('.layer-tree button.item');
        const component = rows.filter({ hasText: 'Info' }).last();
        const spans = rows.filter({ hasText: 'span' });
        await component.dblclick();
        await spans.first().click();
        await page.locator('.structure-toggle').click();
        await page.locator('.structure .duplicate').click();
        const duplicates = frame(0).locator('article > span:nth-child(2)');
        await duplicates.last().waitFor();
        assert.equal(await duplicates.count(), 2);
        await spans.nth(1).click();
        const selected = await boxOf(frame(0).locator('article').last().locator('span').nth(1));
        const overlay = await boxOf(page.locator('.world .site[data-site-name="span"]').nth(1));
        assert.ok(Math.abs(overlay.x - selected.x) < 2);
        await button('Done').click();
        await component.dblclick();
        await spans.nth(1).click();
        assert.equal(await page.locator('.world iframe').count(), 1);
        await page.keyboard.press('ControlOrMeta+z');
        await duplicates.first().waitFor({ state: 'detached' });
        await frame(0).getByText('Second').waitFor();
    });

    for (const key of ['Delete', 'Backspace']) {
        test(
            framework + ' ' + key + ' removes only the selected layer of a connected page',
            async (t) => {
                const { page, frame, source, base } = await workspace(
                    t,
                    framework === 'React',
                    'heading',
                );
                const layers = frame(0).locator('main > *');

                function tags(): Promise<string[]> {
                    return layers.evaluateAll((nodes) => nodes.map((node) => node.localName));
                }

                const paragraph = page
                    .locator('.layer-tree button.item')
                    .filter({ hasText: 'short' })
                    .last();
                await paragraph.click();
                assert.match((await paragraph.getAttribute('class')) ?? '', /\bselected\b/);
                await page.keyboard.press(key);
                await frame(0).getByText('short').waitFor({ state: 'detached' });
                assert.deepEqual(await tags(), ['h1', 'span']);

                // The parent is selected now. It is the root of the page, so it stays.
                await page.keyboard.press(key);
                await page
                    .getByText('Select a movable layer in a Local Vite template to remove it.')
                    .waitFor();
                assert.deepEqual(await tags(), ['h1', 'span']);
                assert.equal(await page.locator('.world iframe').count(), 1);

                await page.keyboard.press('ControlOrMeta+z');
                await frame(0).getByText('short').waitFor();
                assert.deepEqual(await tags(), ['h1', 'p', 'span']);
                assert.match((await paragraph.getAttribute('class')) ?? '', /\bselected\b/);

                await page.keyboard.press('ControlOrMeta+Shift+z');
                await frame(0).getByText('short').waitFor({ state: 'detached' });
                assert.deepEqual(await tags(), ['h1', 'span']);
                await page.keyboard.press('ControlOrMeta+z');
                await frame(0).getByText('short').waitFor();
                assert.match((await paragraph.getAttribute('class')) ?? '', /\bselected\b/);
                assert.equal(await fs.readFile(source, 'utf8'), base);
            },
        );
    }

    test(framework + ' keeps component focus aligned with the preview width', async (t) => {
        const { page, button } = await workspace(t, framework === 'React', 'usage');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await button('Tablet').click();

        const card = page.locator('.world .site[data-site-name="Info"]');
        const preview = page.locator('.world iframe');
        await page.waitForFunction(
            () => document.querySelector<HTMLElement>('.world iframe')?.offsetWidth === 768,
        );
        await page.locator('.layer-tree').getByText('Info', { exact: true }).click();
        const original = await boxOf(card);
        await card.dblclick({ position: { x: 5, y: 5 } });
        await page.locator('.component-path').waitFor();
        await preview
            .contentFrame()
            .locator('#preview')
            .getByText(/short First Studio/)
            .waitFor();
        assert.equal(await preview.count(), 1);
        assert.equal(await preview.evaluate((element: HTMLElement) => element.offsetWidth), 768);
        const focused = await boxOf(page.locator('.world .site[data-site-name="div"]'));

        for (const key of ['x', 'y', 'width'] as const) {
            assert.ok(Math.abs(original[key] - focused[key]) < 2, key + ' shifted during focus');
        }

        await page.locator('.component-path').getByText('Done', { exact: true }).click();
        await card.waitFor();
        assert.equal(await preview.evaluate((element: HTMLElement) => element.offsetWidth), 768);
    });

    test(
        framework + ' keeps bound props in source details and editable props in the inspector',
        async (t) => {
            const { page, shot } = await workspace(t, framework === 'React', 'bound');
            await page.locator('.layer-tree').getByText('Info', { exact: true }).first().click();

            const inspector = page.locator('aside.right');
            const fields = inspector.locator('.instance');
            const links = fields.getByText('links', { exact: true });
            await links.waitFor();
            assert.doesNotMatch(await fields.innerText(), /options|Controlled by code/i);
            await shot('design-props');

            assert.equal(
                await inspector.getByRole('button', { name: 'Inspect', exact: true }).count(),
                0,
            );
            assert.equal(
                await inspector.getByRole('button', { name: 'Design properties' }).count(),
                0,
            );
            await inspector.getByRole('button', { name: 'Component actions' }).click();
            await page.getByRole('menuitem', { name: 'View source' }).click();
            await fields.locator('.source-view pre').waitFor();
            await fields.getByText('Controlled by code · options', { exact: true }).waitFor();
            await shot('inspect-props');

            await inspector.getByRole('button', { name: 'Close details', exact: true }).click();
            await links.click();
            assert.equal(
                await fields.getByRole('textbox', { name: 'label' }).inputValue(),
                'Studio',
            );
            assert.doesNotMatch(await fields.innerText(), /options|Controlled by code/i);
        },
    );

    test(framework + ' previews and applies only a nested literal at its usage', async (t) => {
        const { page, frame, button, source, base, shot } = await workspace(
            t,
            framework === 'React',
            'usage',
        );
        await page.locator('.layer-tree').getByText('Info', { exact: true }).first().click();
        const inspector = page.locator('aside.right');
        await inspector.locator('summary').filter({ hasText: 'options' }).click();
        const title = inspector.getByRole('textbox', { name: 'title', exact: true });
        assert.equal(await title.inputValue(), 'First');
        await title.fill('Header');
        await title.press('Tab');
        await frame(0)
            .getByText(/Header Studio/)
            .waitFor();
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review \d+$/ })
            .click();
        const dialog = page.locator('dialog.project-changes');
        await dialog
            .frameLocator('iframe')
            .locator('#preview')
            .getByText(/Header Studio/)
            .waitFor();
        assert.equal(await fs.readFile(source, 'utf8'), base);
        await shot('caller');
        await dialog.getByRole('button', { name: /Apply 1 change/ }).click();
        await button('Confirm update').click();
        await dialog.waitFor({ state: 'detached' });
        const saved = await fs.readFile(source, 'utf8');
        assert.equal(saved, base.replace('First', 'Header'));
    });

    test(framework + ' invalidates partial review when its source changes', async (t) => {
        const { page, button, source, base } = await workspace(t, framework === 'React', true);
        const dialog = page.locator('dialog.project-changes');
        await page
            .locator('aside.right header')
            .getByRole('button', { name: /^Review \d+$/ })
            .click();
        await dialog.getByRole('checkbox').first().uncheck();
        await dialog.frameLocator('iframe').locator('#preview').getByText(/short/).waitFor();
        const external = base.replace('First', 'New title');
        await fs.writeFile(source, external);
        await dialog.getByText(/Close this review and review the full draft/).waitFor();
        assert.equal(await dialog.getByRole('button', { name: /Apply 1 change/ }).count(), 0);
        await button('Close project changes').click();
        assert.equal(await fs.readFile(source, 'utf8'), external);
    });

    test(
        framework + ' applies only a selected component insertion and retains the linked move',
        async (t) => {
            const { page, frame, button, source, base, shot } = await workspace(
                t,
                framework === 'React',
                true,
            );
            const dialog = page.locator('dialog.project-changes');

            async function chooseInsertion(): Promise<void> {
                await page
                    .locator('aside.right header')
                    .getByRole('button', { name: /^Review \d+$/ })
                    .click();
                await dialog.getByRole('checkbox').first().uncheck();
                const preview = dialog.frameLocator('iframe').locator('#preview');
                await preview.getByText(/short/).waitFor();
                assert.deepEqual(await preview.locator('main p').allTextContents(), [
                    'First',
                    'Second',
                ]);
                await button('Show patch').click();
                await dialog.locator('pre .add').filter({ hasText: 'Info' }).first().waitFor();
            }

            await chooseInsertion();
            await shot('operations');
            await button('Close project changes').click();
            assert.equal(await fs.readFile(source, 'utf8'), base);
            await chooseInsertion();
            await dialog.getByRole('button', { name: /Apply 1 change/ }).click();
            await button('Confirm update').click();
            await dialog.waitFor({ state: 'detached' });
            assert.match(await fs.readFile(source, 'utf8'), /First.*Second.*<Info/s);

            for (const index of [0, 1, 2]) {
                await frame(index).getByText(/short/).waitFor();
                assert.deepEqual(await frame(index).locator('main p').allTextContents(), [
                    'Second',
                    'First',
                ]);
            }

            await page
                .locator('aside.right header')
                .getByRole('button', { name: /^Review \d+$/ })
                .click();
            await dialog.getByRole('checkbox').first().waitFor();
            assert.equal(await dialog.getByRole('checkbox').count(), 1);
        },
    );
}
