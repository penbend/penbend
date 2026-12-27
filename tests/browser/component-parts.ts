import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { createDocument } from '../../src/core/document.ts';
import { viteProject } from '../../src/frameworks/shared/vite.ts';
import { projectTool } from '../../src/mcp/project.ts';
import { render } from '../../src/mcp/render.ts';
import { shot, studio } from '../support/appStudio.ts';
import { createGate } from '../support/browser.ts';
import { testFont } from '../support/font.ts';

test('the canvas shows that it waits, and builds a component only once', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    const builds: string[] = [];
    const gate = createGate();
    await page.context().route('**/vite-preview', async (route) => {
        builds.push(route.request().postData()!);
        await gate.opened;
        await route.continue();
    });
    await add('Orders');
    await page.locator('aside.left').getByText('Building').waitFor();
    gate.open();
    await frame.locator('#preview').getByText('Bestellingen').waitFor();
    // The app opens its first page out of sight, and the component does not need that page.
    assert.equal(builds.length, 1);
});

test('the prepared layers open each deeper component without another request', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    const paths: string[] = [];
    page.on('requestfinished', (request) => {
        if (request.url().endsWith('/vite-outlines')) {
            paths.push(...request.postDataJSON().paths);
        }
    });
    await add('Market');
    await frame.locator('#preview').getByText('Fresh bread').waitFor();

    // The page itself uses the first two. The last one is in the stall.
    while (paths.length < 3) {
        await page.waitForEvent('requestfinished');
    }

    assert.deepEqual(paths.toSorted(), ['web/Frame.vue', 'web/Offer.vue', 'web/Stall.vue']);
    await page.context().route(/vite-(preview|outlines)$/, () => {});

    for (const name of ['Stall', 'Offer']) {
        await page.locator('.layer-tree').getByText(name, { exact: true }).dblclick();
        await page.locator('.component-path b').getByText(name).waitFor();
    }

    await page.locator('.layer-tree').getByText('Fresh bread').waitFor();
});

test('a component opens and changes before a large app is built again', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    // A person can open a component before its layers are prepared.
    await page.context().route('**/vite-outlines', (route) => route.abort());
    await add('Shop');
    await frame.locator('#preview').getByText('Fresh bread').waitFor();
    // Hold each complete build until the end. A large app needs many seconds for it.
    const gate = createGate();
    const outline = createGate();
    await page.context().route('**/vite-preview', async (route) => {
        await (route.request().postDataJSON().outline ? outline : gate).opened;
        await route.continue();
    });
    const layers = page.locator('.layer-tree');
    await layers.getByText('Offer', { exact: true }).dblclick();
    await layers.locator('.animate-spin').waitFor();
    outline.open();
    await page.getByRole('button', { name: 'Done', exact: true }).waitFor();
    await layers.getByText('Fresh bread').first().click();
    await page.keyboard.press('ControlOrMeta+d');
    await page.getByRole('button', { name: 'Review 1' }).waitFor();
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    // The layers follow the frame a moment later.
    await layers.getByText('Fresh bread').nth(1).waitFor();
    assert.equal(await layers.getByText('Fresh bread').count(), 2);
    await page.keyboard.press('ControlOrMeta+z');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor({ state: 'detached' });
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    gate.open();
    await page.getByRole('button', { name: 'Done', exact: true }).click();
    assert.equal(await frame.locator('#preview').getByText('Fresh bread').count(), 2);

    // The review shows the change at once too. Only a complete build allows a download.
    const check = createGate();
    await page.context().route('**/vite-changes', async (route) => {
        await check.opened;
        await route.continue();
    });
    await page.getByRole('button', { name: 'Review 1' }).click();
    const review = page.locator('dialog.project-changes');
    const reviewed = review.locator('iframe').contentFrame().locator('#preview');
    await reviewed.getByText('Fresh bread').nth(1).waitFor();
    await review.getByText('Checking these changes in a complete build…').waitFor();
    const download = review.getByRole('button', { name: 'Download patch' });
    assert.equal(await download.isDisabled(), true);
    await review.getByRole('button', { name: 'Show patch' }).click();
    assert.match(await review.locator('pre').innerText(), /\+.*Fresh bread/);
    await review.getByRole('button', { name: 'Show preview' }).click();
    check.open();
    await page.waitForFunction(
        () =>
            ! document.querySelector<HTMLButtonElement>(
                'dialog.project-changes footer button:last-of-type',
            )!.disabled,
    );
    assert.equal(await reviewed.getByText('Fresh bread').count(), 2);
    await review.getByRole('button', { name: 'Close' }).click();
});

// A component can load an image or a font while the person opens a part of it.
test('a component opens when its height changes in the meantime', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    await page.context().route('**/vite-outlines', (route) => route.abort());
    await add('Shop');
    const root = frame.locator('#preview > *').first();
    await root.getByText('Fresh bread').waitFor();
    const outline = createGate();
    await page.context().route('**/vite-preview', async (route) => {
        await outline.opened;
        await route.continue();
    });
    const layers = page.locator('.layer-tree');
    await layers.getByText('Offer', { exact: true }).dblclick();
    await layers.locator('.animate-spin').waitFor();
    const size = page.locator('.world iframe').last();
    const { height } = (await size.boundingBox())!;
    await root.evaluate((element: HTMLElement) => (element.style.paddingBottom = '90px'));

    while ((await size.boundingBox())!.height < height + 50) {
        await page.waitForTimeout(20);
    }

    outline.open();
    await page.locator('.component-path b').getByText('Offer').waitFor();
});

// A frame has no network. The editor downloads an image only when the project names its address.
for (const framework of ['vue', 'react'] as const) {
    test(framework + ' shows the images of other websites that the project names', async (t) => {
        const files: Record<string, string> =
            framework === 'vue'
                ? {
                      'web/Gallery.vue': `<template><main>
                              <img class="logo" src="https://pictures.test/logo.png?a=1&amp;b=2" alt="Logo">
                              <img class="photo" :src="$say('photo')" alt="Photo">
                              <img class="none" src="https://pictures.test/none.png" alt="None">
                              <img class="made" :src="'https://pictures.test/' + $say('welcome') + '.png'" alt="Made">
                              <p class="cover">Cover</p><p class="inline" :style="{ backgroundImage: 'url(https://pictures.test/inline.png)' }">Inline</p>
                          </main></template>`,
                  }
                : {
                      'web/Gallery.jsx': `import { useSay } from './words.js';
                          export default function Gallery() { const say = useSay(); return <main>
                              <img className="logo" src="https://pictures.test/logo.png?a=1&amp;b=2" alt="Logo" />
                              <img className="photo" src={say('photo')} alt="Photo" />
                              <img className="none" src="https://pictures.test/none.png" alt="None" />
                              <img className="made" src={'https://pictures.test/' + say('welcome') + '.png'} alt="Made" />
                              <p className="cover">Cover</p><p className="inline" style={{ backgroundImage: 'url(https://pictures.test/inline.png)' }}>Inline</p>
                          </main> }`,
                  };
        const { page, frame, add } = await studio(t, framework, {
            ...files,
            'web/site.css': '.cover{background-image:url(https://pictures.test/cover.png)}',
        });
        const picture =
            'data:image/svg+xml,' +
            encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="37" height="19"/>');
        const asked: string[] = [];
        await page.context().route('**/local/web-images', async (route) => {
            const { addresses } = route.request().postDataJSON();
            asked.push(...addresses);
            const images = addresses.map((name: string) => [
                name,
                name.includes('none') ? null : picture,
            ]);
            await route.fulfill({ json: { images: Object.fromEntries(images) } });
        });
        await add('Gallery');
        const preview = frame.locator('#preview');
        await preview.getByText('Inline').waitFor();

        async function widths(): Promise<number[]> {
            return preview
                .locator('img')
                .evaluateAll((images: HTMLImageElement[]) =>
                    images.map(({ naturalWidth }) => naturalWidth),
                );
        }

        // The last two have no image, and show a neutral picture and not a broken one.
        for (let step = 0; step < 50 && (await widths())[1] !== 37; step++) {
            await page.waitForTimeout(50);
        }

        const [logo, photo, none, made] = await widths();
        assert.deepEqual([logo, photo], [37, 37]);
        assert.ok(none > 0 && made > 0);

        for (const name of ['cover', 'inline']) {
            const image = await preview
                .locator('.' + name)
                .evaluate((element) => getComputedStyle(element).backgroundImage);
            assert.match(image, /^url\("data:image\/svg/, name);
        }

        assert.deepEqual([...new Set(asked)].toSorted(), [
            'https://pictures.test/cover.png',
            'https://pictures.test/inline.png',
            'https://pictures.test/logo.png?a=1&b=2',
            'https://pictures.test/none.png',
            'https://pictures.test/photo.png?name=A+B',
        ]);
        assert.equal(asked.length, new Set(asked).size);
        await shot(page, 'web-images-' + framework);
    });
}

test('a component with a changed part opens again without a build of that component', async (t) => {
    const { page, frame, add } = await studio(t, 'vue');
    await add('Market');
    const layers = page.locator('.layer-tree');

    async function open(): Promise<void> {
        for (const name of ['Stall', 'Offer']) {
            await layers.getByText(name, { exact: true }).dblclick();
            await page.locator('.component-path b').getByText(name).waitFor();
        }
    }

    await open();
    await layers.getByText('Fresh bread').first().click();
    await page.keyboard.press('ControlOrMeta+d');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    await page.waitForFunction(() =>
        Object.values(localStorage).some((text) => text.includes('"definitionVersion"')),
    );
    const complete: string[] = [];
    page.on('request', (request) => {
        if (request.url().endsWith('/vite-preview') && ! request.postDataJSON().outline) {
            complete.push(request.postDataJSON().path);
        }
    });
    await page.reload();
    await page.getByRole('button', { name: 'Untitled' }).click();
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor();
    await page.locator('.world iframe:not([data-pending])').waitFor();
    assert.deepEqual(complete, ['web/Market.vue']);

    // The component opens and changes from there.
    await open();
    await layers.getByText('Fresh bread').nth(1).click();
    await page.keyboard.press('Backspace');
    await frame.locator('#preview').getByText('Fresh bread').nth(1).waitFor({ state: 'detached' });
});

// Real components have layout components, tables and lists. A new component must find a place there.
for (const framework of ['vue', 'react'] as const) {
    test(framework + ' takes a component from the list in a real layout', async (t) => {
        const isVue = framework === 'vue';
        const files: Record<string, string> = isVue
            ? {
                  'web/Home.vue': `<script setup>import Box from './Box.vue'; import Plans from './Plans.vue'</script>
                      <template><Box><Box><p>Intro</p></Box><Plans /></Box></template>`,
                  'web/Box.vue': '<template><div style="padding:20px"><slot /></div></template>',
                  'web/Plans.vue': `<script setup>const plans = ['One', 'Two']</script>
                      <template><table style="width:600px"><tbody><tr><th style="height:80px">Plan</th>
                      <td v-for="plan in plans" :key="plan.id"><div style="height:120px"><b>{{ plan }}</b></div></td></tr></tbody></table></template>`,
                  'web/Chip.vue':
                      '<template><i style="display:block;height:20px">Chip</i></template>',
              }
            : {
                  'web/Home.jsx': `import Box from './Box.jsx'; import Plans from './Plans.jsx';
                      export default function Home() { return <Box><Box><p>Intro</p></Box><Plans /></Box> }`,
                  'web/Box.jsx':
                      'export default function Box({ children }) { return <div style={{ padding: 20 }}>{children}</div> }',
                  'web/Plans.jsx': `const plans = ['One', 'Two'];
                      export default function Plans() { return <table style={{ width: 600 }}><tbody><tr><th style={{ height: 80 }}>Plan</th>
                      {plans.map((plan) => <td key={plan}><div style={{ height: 120 }}><b>{plan}</b></div></td>)}</tr></tbody></table> }`,
                  'web/Chip.jsx':
                      'export default function Chip() { return <i style={{ display: "block", height: 20 }}>Chip</i> }',
              };
        const { page, frame, sidebar, add } = await studio(t, framework, files);
        await add('Home');
        const preview = frame.locator('#preview');
        await preview.getByText('Two').waitFor();
        await page.waitForTimeout(400);

        // Drag the component to a height in or below a text, and give the words at the pointer.
        async function drag(text: string, at: number, name?: string): Promise<string> {
            await sidebar.getByRole('button', { name: 'Components', exact: true }).click();
            await sidebar.getByRole('searchbox', { name: /Find a component/ }).fill('Chip');
            const row = sidebar.locator('.component-grip').filter({ hasText: 'Chip' }).first();
            const from = (await row.boundingBox())!;
            const to = (await preview.getByText(text, { exact: true }).first().boundingBox())!;
            await page.mouse.move(from.x + 20, from.y + from.height / 2);
            await page.mouse.down();
            await page.mouse.move(to.x + 6, to.y + to.height * at, { steps: 8 });
            const words = await page.locator('.template-hint').innerText();

            if (name) {
                await shot(page, name);
            }

            await page.mouse.up();

            return words.replaceAll(/\s+/g, ' ');
        }

        // In the contents of a layout component, before anything is open.
        assert.match(await drag('Intro', 0.8), /after p/);
        await preview.getByText('Chip').waitFor();
        const intro = (await preview.getByText('Intro').boundingBox())!;
        assert.ok((await preview.getByText('Chip').boundingBox())!.y > intro.y);

        // In a cell of a table that opens on the page. The code has one row, so each row gets it.
        await page.locator('.layer-tree').getByText('Plans', { exact: true }).dblclick();
        await page.locator('.component-path b').getByText('Plans').waitFor();
        assert.match(await drag('One', 3, 'drop-' + framework), /inside div · in each row/);
        await preview.getByText('Chip').nth(2).waitFor();
        assert.equal(await preview.getByText('Chip').count(), 3);
        // The first new layer is selected, so its text and values are at hand.
        await page.locator('.layer-tree .selected').getByText('Chip').first().waitFor();
        await page.getByRole('button', { name: /^Review \d+$/ }).click();
        const review = page.locator('dialog.project-changes');
        const plans = isVue ? 'Plans.vue' : 'Plans.jsx';
        await review.getByRole('button', { name: plans, exact: true }).click();
        await review.getByRole('button', { name: 'Show patch' }).click();
        assert.match(await review.locator('pre').innerText(), /<\/b>\s*<Chip \/>/);
    });
}

// A frame has no network, so the editor gives it the fonts of the project.
for (const framework of ['vue', 'react'] as const) {
    test(framework + ' shows each text in its own weight before its component opens', async (t) => {
        const imported =
            'https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,100..1000&family=Lora:wght@400;700&display=swap';
        const { page, frame, add } = await studio(t, framework, {
            'web/site.css': `@import url('${imported}'); main { font-family: 'DM Sans' } b { font-family: Lora }`,
            ...(framework === 'vue'
                ? {
                      'web/Home.vue': `<script setup>import Card from './Card.vue'</script>
                          <template><main><h1 style="font-weight:400">Title</h1><Card /></main></template>`,
                      'web/Card.vue':
                          '<template><section><p style="font-weight:600">Medium text</p><b>Strong text</b></section></template>',
                  }
                : {
                      'web/Home.jsx': `import Card from './Card.jsx';
                          export default function Home() { return <main><h1 style={{ fontWeight: 400 }}>Title</h1><Card /></main> }`,
                      'web/Card.jsx':
                          'export default function Card() { return <section><p style={{ fontWeight: 600 }}>Medium text</p><b>Strong text</b></section> }',
                  }),
        });
        const asked: string[] = [];
        const headers = { 'Access-Control-Allow-Origin': '*' };
        await page.context().route('https://fonts.googleapis.com/**', (route) => {
            asked.push(route.request().url());

            return route.fulfill({
                contentType: 'text/css',
                headers,
                body: [
                    ['DM Sans', '100 1000', 'sans'],
                    ['Lora', '400', 'regular'],
                    ['Lora', '700', 'bold'],
                ]
                    .map(([name, weight, file]) => {
                        return `@font-face { font-family: '${name}'; font-weight: ${weight}; font-style: normal; src: url(https://fonts.gstatic.com/s/${file}.woff2) }`;
                    })
                    .join('\n'),
            });
        });
        const files: string[] = [];
        await page.context().route('https://fonts.gstatic.com/**', (route) => {
            files.push(route.request().url().split('/').at(-1)!);

            return route.fulfill({ body: testFont(), headers });
        });
        await add('Home');
        const preview = frame.locator('#preview');
        await preview.getByText('Strong text').waitFor();

        async function faces(): Promise<string[]> {
            return preview.evaluate(() =>
                [...document.fonts]
                    .filter((face) => face.status === 'loaded')
                    .map((face) => face.family.replaceAll('"', '') + ' ' + face.weight)
                    .sort(),
            );
        }

        for (let step = 0; step < 60 && (await faces()).length < 2; step++) {
            await page.waitForTimeout(50);
        }

        // The project names these files, and no text has the regular Lora.
        assert.deepEqual(await faces(), ['DM Sans 100 1000', 'Lora 700']);
        assert.deepEqual([...new Set(asked)], [imported]);
        assert.deepEqual(files.toSorted(), ['bold.woff2', 'sans.woff2']);
        const width = (await preview.getByText('Medium text').boundingBox())!;
        await page.locator('.layer-tree').getByText('Card', { exact: true }).dblclick();
        await page.locator('.component-path b').getByText('Card').waitFor();
        await page.waitForTimeout(400);
        assert.deepEqual(await preview.getByText('Medium text').boundingBox(), width);
        assert.equal((await faces()).length, 2);
        assert.equal(files.length, 2);
    });
}

// A package does not show its code, but its contents are in the file of the project.
test('the layers show what is inside a component of a package', async (t) => {
    const { page, frame, inspector, add } = await studio(t, 'vue', {
        'web/kit.js': `import { defineComponent, h } from 'vue';
            export const Link = defineComponent({ props: ['href'], setup: (props, { slots }) => () => h('a', { href: props.href }, slots.default?.()) });`,
        'web/Home.vue': `<script setup>import Bar from './Bar.vue'</script>
            <template><main><Bar /></main></template>`,
        'web/Bar.vue': `<script setup>import { Transition } from 'vue'; import { Link } from './kit.js'</script>
            <template><header><Link href="/" class="home"><img src="./logo.svg" alt="Logo" width="80" height="40"><b>Start</b></Link>
            <Transition><p>Inside</p></Transition></header></template>`,
        'web/logo.svg':
            '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="teal"/></svg>',
    });
    await add('Home');
    await frame.locator('#preview').getByText('Start').waitFor();
    const layers = page.locator('.layer-tree');
    await layers.getByText('Bar', { exact: true }).dblclick();
    await page.locator('.component-path b').getByText('Bar').waitFor();
    await layers.getByText('Link', { exact: true }).waitFor();
    const names = await layers.locator('.tree-line').allInnerTexts();
    const titles = names.map((name) => name.trim().split(/\s+/)[0]);
    assert.deepEqual(titles, ['Bar', 'header', 'Link', 'img', 'b', 'p']);

    // A click on the picture finds its layer, and the inspector shows the picture.
    const box = (await frame.locator('#preview img').boundingBox())!;
    await page.keyboard.down('ControlOrMeta');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.up('ControlOrMeta');
    await layers.locator('.selected, [aria-selected="true"]').getByText('img').waitFor();
    await inspector.getByLabel('Alt text').waitFor();
    assert.equal(await inspector.getByLabel('Alt text').inputValue(), 'Logo');
    // A wide picture shows complete in a square.
    const thumb = inspector.locator('.picture-thumb');
    const { width, height } = (await thumb.boundingBox())!;
    assert.equal(width, height);
    assert.equal(
        await thumb.locator('img').evaluate((image) => getComputedStyle(image).objectFit),
        'contain',
    );
    await shot(page, 'package-layers');

    // The link passes its attributes on, so it can get styles too.
    await layers.getByText('Link', { exact: true }).click();
    await inspector.getByLabel('Radius', { exact: true }).waitFor();

    // A change goes to the tag inside the link, in the file of the project.
    await layers.getByText('img', { exact: true }).click();
    await inspector.getByLabel('Alt text').fill('Home page');
    await inspector.getByLabel('Alt text').press('Enter');
    await page.getByRole('button', { name: 'Review 1' }).click();
    const review = page.locator('dialog.project-changes');
    await review.getByRole('button', { name: 'Show patch' }).click();
    assert.match(await review.locator('pre').innerText(), /\+.*<Link .*alt="Home page"/);
});

for (const place of ['list', 'canvas'] as const) {
    test(`a double-click in the ${place} opens the component under the pointer, at each depth`, async (t) => {
        const { page, frame, add } = await studio(t, 'vue');
        await add('Market');
        const text = frame.locator('#preview').getByText('Fresh bread');
        await text.waitFor();
        await page.keyboard.press('Escape');
        const path = page.locator('.component-path');

        async function open(name: string): Promise<void> {
            await page.locator('.layer-tree').getByText(name, { exact: true }).waitFor();

            if (place === 'list') {
                await page.locator('.layer-tree').getByText(name, { exact: true }).dblclick();
            } else {
                const box = (await text.boundingBox())!;
                await page.mouse.dblclick(box.x + 200, box.y + box.height / 2);
            }

            await path.locator('b').getByText(name).waitFor();
        }

        await open('Stall');
        assert.match(await path.innerText(), /Market\s*\/\s*Stall/);
        await open('Offer');
        assert.match(await path.innerText(), /Market\s*\/\s*Stall\s*\/\s*Offer/);
        await path.getByRole('button', { name: 'Stall' }).click();
        assert.match(await path.innerText(), /Market\s*\/\s*Stall\s/);
        assert.doesNotMatch(await path.innerText(), /Offer/);
        await open('Offer');
        await path.getByRole('button', { name: 'Market' }).click();
        await path.waitFor({ state: 'detached' });
    });
}

test('an agent gets a picture with the state of the app, and hears about an empty part', async (t) => {
    const { root } = await studio(t, 'vue');
    const { name } = await viteProject(root);
    const { page } = createDocument().canvases[0];
    const path = name + '/web/Orders.vue';
    await projectTool({ root }, 'insert_component', { path, token: '' }, page);
    const { png, warnings } = await render(page, {}, [{ root }]);
    assert.ok(png);
    assert.deepEqual(warnings, ['The preview does not have these parts, so they do nothing: user']);

    if (process.env.SHOTS) {
        await writeFile(join(process.env.SHOTS, 'agent.png'), Buffer.from(png, 'base64'));
    }
});

// A person who adds a button expects a button, and not an empty box in a wide frame.
for (const framework of ['vue', 'react'] as const) {
    test(framework + ' shows an empty component with its name and in its own size', async (t) => {
        const style = 'display:inline-block;padding:10px 16px;background:#0a7;color:#fff';
        const files: Record<string, string> =
            framework === 'vue'
                ? {
                      'web/Button.vue': `<template><button style="${style}"><slot /></button></template>`,
                      'web/Bar.vue': '<template><div style="padding:8px"><slot /></div></template>',
                      'web/Hint.vue': `<script setup>import { h } from 'vue'; const Root = (_, { slots }) => h('p', slots.default())</script>
                          <template><Root><slot /></Root></template>`,
                      // The app needs an element that is not on the canvas, so it does not start.
                      'web/main.js': `import { createApp } from 'vue'; import './site.css';
                          const words = JSON.parse(document.querySelector('#other').textContent);
                          createApp({ render: () => words.title }).mount('#app');`,
                  }
                : {
                      'web/Button.jsx':
                          'export default function Button({ children }) { return <button style={{ display: \'inline-block\', padding: \'10px 16px\', background: \'#0a7\', color: \'#fff\' }}>{children}</button> }',
                      'web/Bar.jsx':
                          'export default function Bar({ children }) { return <div style={{ padding: 8 }}>{children}</div> }',
                      'web/Hint.jsx': `import { createElement } from 'react'; const Root = ({ children }) => createElement('p', {}, children);
                          export default function Hint({ children }) { return <Root>{children}</Root> }`,
                      'web/main.jsx': `import { createRoot } from 'react-dom/client'; import './site.css';
                          const words = JSON.parse(document.querySelector('#other').textContent);
                          createRoot(document.getElementById('app')).render(<p>{words.title}</p>);`,
                  };
        const { page, frame, inspector, add } = await studio(t, framework, files);
        await add('Button');
        const button = frame.locator('#preview button');
        await button.getByText('Button', { exact: true }).waitFor();
        const box = (await page.locator('.world iframe').first().boundingBox())!;
        const own = (await button.boundingBox())!;
        assert.ok(Math.abs(box.width - own.width) < 3, `${box.width} is not ${own.width}`);
        assert.ok(box.width < 140);
        const text = inspector
            .locator('label.prop')
            .filter({ hasText: 'Default' })
            .locator('input');
        await text.waitFor();
        await page.waitForTimeout(300);
        assert.equal(await inspector.getByText(/Your app did not start/).count(), 0);

        // The size is a part of the same step.
        await page.keyboard.press('ControlOrMeta+z');
        await button.waitFor({ state: 'detached' });
        await page.keyboard.press('ControlOrMeta+Shift+z');
        await button.getByText('Button', { exact: true }).waitFor();
        assert.equal((await page.locator('.world iframe').first().boundingBox())!.width, box.width);
        await page.locator('.layer-tree').getByText('Button', { exact: true }).first().click();

        // The text is a normal text of the component, and the box follows it.
        await text.fill('Save the changes');
        await text.press('Enter');
        await button.getByText('Save the changes', { exact: true }).waitFor();
        await page.waitForFunction(
            (width) => document.querySelector('.world iframe')!.clientWidth > width + 20,
            box.width,
        );
        await add('Bar');
        await frame.locator('#preview').getByText('Bar', { exact: true }).waitFor();
        const [first, second] = await page
            .locator('.world iframe')
            .evaluateAll((views) => views.map((view) => view.getBoundingClientRect().toJSON()));
        assert.ok(second.left > first.right, 'the next component stands beside the longer button');

        // Dark text on the dark canvas is not readable. This root is a component of a package.
        await add('Hint');
        await frame.locator('#preview').getByText('Hint', { exact: true }).waitFor();
        const surface = page.locator('.world iframe').last();
        await page.waitForTimeout(200);
        assert.equal(
            await surface.evaluate((element) => getComputedStyle(element).backgroundColor),
            'rgb(247, 247, 248)',
        );
        await shot(page, 'first-' + framework);
    });
}

test('an empty component also starts with its name in the code of another one', async (t) => {
    const { page, frame, sidebar, add } = await studio(t, 'vue', {
        'web/Home.vue': '<template><main style="padding:20px"><p>Intro</p></main></template>',
        'web/Button.vue': '<template><button><slot /></button></template>',
    });
    await add('Home');
    await frame.locator('#preview').getByText('Intro').waitFor();
    await page.locator('.layer-tree').getByText('main', { exact: true }).click();
    await sidebar.getByRole('button', { name: 'Components', exact: true }).click();
    await sidebar.locator('.component-grip').filter({ hasText: 'Button' }).first().click();
    await frame.locator('#preview button').getByText('Button', { exact: true }).waitFor();
    await page.getByRole('button', { name: /^Review \d+$/ }).click();
    const review = page.locator('dialog.project-changes');
    await review.getByRole('button', { name: 'Show patch' }).click();
    assert.match(await review.locator('pre').innerText(), /<Button>Button<\/Button>/);
});

test('a color of an element can use each color token of the project', async (t) => {
    const { page, frame, inspector, add } = await studio(t, 'vue', {
        'web/site.css': `:root { --gray-300: oklch(0.872 0.01 258.338); --line: var(--gray-300);
            --ink: 222 47% 11%; --text-strong: hsl(var(--ink)) }`,
        'web/Note.vue': '<template><main><p>Read this</p></main></template>',
    });
    await add('Note');
    const text = frame.locator('#preview p');
    await text.waitFor();
    await page.locator('.layer-tree').getByText('p', { exact: true }).click();
    await inspector.getByRole('button', { name: 'Choose text color token' }).click();
    const tokens = page.locator('.token-list button');
    await tokens.first().waitFor();
    assert.deepEqual(await tokens.locator('span.truncate').allInnerTexts(), [
        'gray-300',
        'line',
        'text-strong',
    ]);
    await tokens.filter({ hasText: 'text-strong' }).click();
    await frame.locator('p[style*="--text-strong"]').waitFor();
    assert.equal(
        await text.evaluate((element) => getComputedStyle(element).color),
        'rgb(15, 23, 41)',
    );
});
