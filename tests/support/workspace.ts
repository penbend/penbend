import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { type TestContext } from 'node:test';

import { type Locator, type Page } from 'playwright-core';

import { createDocument } from '../../src/core/document.ts';
import { add, setViewport } from '../../src/core/model.ts';
import { connections } from '../../src/server/connections.ts';
import { createLibrary } from '../../src/server/library.ts';
import { launch } from '../../src/server/server.ts';
import { openBrowser } from './browser.ts';
import { builder } from './engine.ts';
import { sameTimes, testFolder } from './folder.ts';

import type { CompiledPreview } from '../../src/frameworks/shared/vite.ts';

export interface Workspace {
    page: Page;
    frame: (index: number) => Locator;
    button: (name: string) => Locator;
    select: () => Promise<void>;
    source: string;
    base: string;
    shot: (name: string) => Promise<void>;
    definition: string;
}

export async function workspace(
    t: TestContext,
    react: boolean,
    review: string | boolean,
): Promise<Workspace> {
    const dir = await testFolder();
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
    await sameTimes(root);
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
        const child = (await builder.command(
            { action: 'preview', id, path: childPath },
            config,
        )) as Pick<CompiledPreview, 'entry' | 'version'>;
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
    const preview = (await builder.command(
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
    const host = await launch({
        builder,
        dir,
        dist: 'dist',
        port: 0,
        projects: folders.projects,
        folders,
    });
    const browser = await openBrowser(t);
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

    t.after(() => host.close());
    await page.goto(host.url + '#file=Demo.penbend');
    await frame(0).getByText(/short/).first().waitFor();
    await select();

    return { page, frame, button, select, source, base, shot, definition: join(root, childPath) };
}
