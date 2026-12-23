// Plain CSS fixture. Build a disposable Vite application from Weekend and
// compare its real entry point with the sandbox at identical viewports.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
test('Weekend with a provider and plain CSS matches the app before and after grouped edits and creation', async (t) => {
    const { viteProject, buildPreview } = await import('../../src/frameworks/shared/vite.ts');
    const { reviewChanges } = await import('../../src/server/changeSet.ts');
    const { applyChanges } = await import('../../src/server/changeRecovery.ts');
    const { reviewFiles, createFiles } = await import('../../src/server/newFiles.ts');
    const { sandboxDocument } = await import('../../src/editor/preview/document.ts');
    const { build } = await import('vite');
    const temp = fs.mkdtempSync(path.join(tmpdir(), 'vue-weekend-'));
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const root = path.join(temp, 'weekend');
    fs.cpSync('examples/vue/weekend', root, { recursive: true });
    fs.symlinkSync(path.resolve('node_modules'), path.join(root, 'node_modules'), 'dir');
    const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
    const write = (file, source) => fs.writeFileSync(path.join(root, file), source);
    const file = 'pages/Itinerary.vue',
        component = 'components/TripPass.vue';
    write(
        'vite.config.ts',
        `import vue from '@vitejs/plugin-vue'
 export default {plugins: [vue()]}`,
    );
    write(
        'index.html',
        '<!doctype html><meta charset="utf-8"><style>body{margin:0}</style><div id="app"></div><script type="module" src="/main.ts"></script>',
    );
    write(
        'penbend.preview.ts',
        "export default function setup(app) { app.provide('country', 'Portugal') }",
    );
    write(
        file,
        read(file)
            .replace(
                'import TripPass',
                "import {inject} from 'vue'\nconst country=inject('country', 'Unknown')\nimport TripPass",
            )
            .replace('/ &nbsp; Portugal', '/ &nbsp; {{ country }}'),
    );
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH,
        args: process.env.CHROMIUM_SINGLE_PROCESS ? ['--single-process', '--disable-gpu'] : [],
    });
    t.after(() => browser.close());
    const page = await browser.newPage();
    page.setDefaultTimeout(6000);
    let doc = '';
    await page.route('**/*', (r) => {
        const u = new URL(r.request().url()),
            p = u.pathname;
        if (u.hostname !== 'localhost') return r.abort();
        if (p === '/test')
            return r.fulfill({
                contentType: 'text/html; charset=utf-8',
                body:
                    '<style>body{margin:0}iframe{border:0;display:block;width:100%;height:100vh}</style><iframe sandbox="allow-scripts"></iframe><script>window.onmessage=e=>{if(e.data.fields)e.source.postMessage({action:"props",values:{}},"*")};document.querySelector("iframe").srcdoc=' +
                    JSON.stringify(doc).replaceAll('<', '\\u003c') +
                    '</script>',
            });
        if (p !== '/' && !/^\/assets\/[\w.-]+\.(js|css)$/.test(p)) return r.abort();
        return r.fulfill({ path: path.join(root, 'dist', p === '/' ? 'index.html' : p) });
    });
    async function compare(entry, preview, step) {
        write(
            'main.ts',
            `import {createApp} from 'vue'
 import './theme.css'
 import Page from './${entry}'
 const app=createApp(Page)
 app.provide('country','Portugal')
 app.mount('#app')`,
        );
        await build({
            root,
            mode: 'development',
            logLevel: 'error',
            configLoader: 'runner',
            build: { outDir: root + '/dist', minify: false },
        });
        doc = sandboxDocument(
            'document.head.appendChild(document.createElement("style")).textContent=' +
                JSON.stringify(preview.css),
            { module: preview.js },
        );
        for (const width of [390, 768, 1440]) {
            await page.setViewportSize({ width, height: 960 });
            async function measure(sandbox) {
                await page.goto('http://localhost/' + (sandbox ? 'test' : ''));
                const f = sandbox ? page.frameLocator('iframe') : page;
                await f.locator('article').nth(1).waitFor();
                if (step !== 'new') assert.match(await f.locator('small').innerText(), /portugal/i);
                const boxes = await f
                    .locator('main,small,h1,section,article,header,h2,footer,b,p')
                    .evaluateAll((nodes) =>
                        nodes.map((el) => {
                            const { x, y, width, height } = el.getBoundingClientRect(),
                                s = getComputedStyle(el);
                            return [
                                el.tagName,
                                el.textContent.trim(),
                                x,
                                y,
                                width,
                                height,
                                s.color,
                                s.backgroundColor,
                                s.fontSize,
                                s.borderRadius,
                                s.padding,
                            ];
                        }),
                    );
                const image = await page.screenshot();
                if (process.env.SHOTS) {
                    fs.mkdirSync(process.env.SHOTS, { recursive: true });
                    if (sandbox && width === 390 && step !== 'original') {
                        await page.screenshot({
                            path: path.join(process.env.SHOTS, 'weekend-' + step + '.png'),
                            clip: { x: 0, y: 0, width, height: step === 'changed' ? 745 : 535 },
                        });
                    }
                    fs.writeFileSync(
                        path.join(
                            process.env.SHOTS,
                            'weekend-' +
                                step +
                                '-' +
                                width +
                                (sandbox ? '-preview' : '-app') +
                                '.png',
                        ),
                        image,
                    );
                }
                return { boxes, image };
            }
            const app = await measure(false),
                previewed = await measure(true);
            assert.deepEqual(previewed.boxes, app.boxes);
            assert.ok(
                app.image.equals(previewed.image),
                step + ' at ' + width + ' differed from Vite',
            );
        }
    }
    const project = await viteProject(root, 'theme.css');
    const initial = await buildPreview(project, file);
    await compare(file, initial, 'original');
    const card = await buildPreview(project, component);
    const changes = [
        {
            path: file,
            version: initial.version,
            edits: { [initial.entry.sites[1].id]: { price: 129 } },
        },
        {
            path: component,
            version: card.version,
            edits: { [card.entry.elements[0].id]: { 'border-radius': '40px' } },
        },
    ];
    const review = await reviewChanges(project, changes);
    await applyChanges(project, changes, review.fingerprint, () => true, temp);
    assert.match(read(file), /:price="129"/);
    assert.match(read(component), /40px/);
    await compare(file, review.files[0].preview, 'changed');
    const spec = {
        page: 'pages/Coast.vue',
        component: 'components/TravelNote.vue',
        include: component,
        heading: 'On the coast',
        title: 'Late departure',
        description: 'Last train at 19:45.',
        accent: '#33496e',
        values: { destination: 'Faro', route: 'FAO', price: 76 },
    };
    const pair = await reviewFiles(project, spec);
    await createFiles(project, spec, pair.fingerprint, () => true);
    await compare(spec.page, pair.files.find((f) => f.isPage).preview, 'new');
});
