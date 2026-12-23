const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { dirname, join, resolve } = require('node:path');
const test = require('node:test');
const { crc32, deflateSync } = require('node:zlib');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

function png(width, height, color) {
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]);
        const size = Buffer.alloc(4);
        const sum = Buffer.alloc(4);
        size.writeUInt32BE(data.length);
        sum.writeUInt32BE(crc32(body));
        return Buffer.concat([size, body, sum]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2], 8);
    const row = Buffer.concat([Buffer.from([0]), ...Array(width).fill(Buffer.from(color))]);
    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(Buffer.concat(Array(height).fill(row)))),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

// Files on the desktop of a person, a design and an editor that shows it.
async function start(t, edit, project) {
    const { launch } = await import('../../src/server/server.ts');
    const { connections } = await import('../../src/server/connections.ts');
    const { createLibrary } = await import('../../src/server/library.ts');
    const { createDocument } = await import('../../src/core/document.ts');
    const dir = await fs.mkdtemp(join(tmpdir(), 'penbend-images-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    const desktop = join(dir, 'desktop');
    await fs.mkdir(desktop);
    const files = {
        'Wide photo.png': png(800, 200, [220, 40, 40]),
        'small.png': png(60, 40, [40, 90, 220]),
        'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="30"><rect width="90" height="30"/></svg>',
        'notes.txt': 'Not a picture',
        'broken.png': 'Not a picture',
    };
    for (const [name, contents] of Object.entries(files)) await fs.writeFile(join(desktop, name), contents);
    const folders = project ? await connections(dir, [{ dir: project, writable: true }], dir, dir) : undefined;
    const doc = createDocument();
    await edit(doc.canvases[0].page, folders?.projects[0]);
    await createLibrary(dir).save('Sketch.penbend', { format: 'penbend', version: 1, ...doc }, null);
    const host = await launch({ dir, dist: 'dist', port: 0, projects: folders?.projects ?? [], folders });
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
    t.after(async () => {
        await browser.close();
        host.close();
    });
    const context = await browser.newContext({ viewport: { width: 1440, height: 940 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: host.url });
    const page = await context.newPage();
    page.setDefaultTimeout(9000);
    page.on('pageerror', error => console.log(error.message));
    await page.goto(host.url + '#file=Sketch.penbend');
    await page.locator('.world [data-layer]').first().waitFor();
    const client = await context.newCDPSession(page);

    async function drag(type, names, x, y) {
        const data = { items: [], files: names.map(name => join(desktop, name)), dragOperationsMask: 1 };
        await client.send('Input.dispatchDragEvent', { type, x, y, data });
    }

    return {
        dir,
        page,
        async over(names, x, y) {
            await drag('dragEnter', names, x, y);
            await drag('dragOver', names, x, y);
        },
        async drop(names, x, y) {
            await drag('dragEnter', names, x, y);
            await drag('dragOver', names, x, y);
            await drag('drop', names, x, y);
        },
        async fromComputer(name, multiple) {
            const dialog = page.getByRole('dialog', { name: 'Choose an image' });
            const [chooser] = await Promise.all([
                page.waitForEvent('filechooser'),
                dialog.getByRole('button', { name: 'From your computer…' }).click(),
            ]);
            assert.equal(chooser.isMultiple(), multiple);
            await dialog.waitFor({ state: 'detached' });
            await chooser.setFiles(join(desktop, name));
        },
        async nodes() {
            const saved = JSON.parse(await fs.readFile(join(dir, 'Sketch.penbend'), 'utf8'));
            return saved.canvases[0].page.nodes;
        },
        async until(check) {
            const end = Date.now() + 9000;
            for (;;) {
                const nodes = await this.nodes();
                if (check(nodes)) return nodes;
                if (Date.now() > end) assert.fail('The design did not change: ' + JSON.stringify(nodes));
                await page.waitForTimeout(50);
            }
        },
    };
}

test('drop, paste and choose pictures on the canvas', async t => {
    const { add } = await import('../../src/core/model.ts');
    const { render } = await import('../../src/mcp/render.ts');
    let frame;
    const editor = await start(t, page => {
        frame = add(page, 'frame', 0, 0);
        Object.assign(frame, { name: 'Hero', w: 400, h: 300, layout: 'free' });
    });
    const { page } = editor;
    const box = await page.locator('.world [data-layer="' + frame.id + '"]:not(.board-name)').first().boundingBox();
    const scale = box.width / 400;
    const outside = [box.x + box.width / 2, box.y - 90];
    const hint = page.locator('.template-hint');

    // The place shows before the drop, and goes away when the pointer leaves.
    await editor.over(['Wide photo.png'], ...outside);
    await hint.getByText('On the canvas').waitFor();
    await editor.over(['Wide photo.png'], box.x + 100, box.y + 100);
    await hint.getByText('Inside Hero').waitFor();
    await editor.over(['Wide photo.png'], 60, 600);
    await hint.waitFor({ state: 'detached' });

    await editor.drop(['Wide photo.png'], ...outside);
    let nodes = await editor.until(list => list.length === 2);
    const picture = nodes[1];
    assert.deepEqual([picture.kind, picture.name, picture.w, picture.h, picture.parent], ['image', 'Wide photo', 800, 200, null]);
    assert.match(picture.image, /^wide-photo-[a-f0-9]{8}\.png$/);
    const shown = page.locator('.world [data-layer="' + picture.id + '"] img');
    await page.waitForFunction(image => image.complete && image.naturalWidth === 800, await shown.elementHandle());

    // A large picture gets the size of the frame.
    await page.keyboard.press('Control+z');
    await editor.until(list => list.length === 1);
    await editor.drop(['Wide photo.png'], box.x + box.width / 2, box.y + box.height / 2);
    nodes = await editor.until(list => list.length === 2);
    const inside = nodes[1];
    assert.equal(inside.parent, frame.id);
    assert.deepEqual([inside.w, inside.h], [400, 100]);

    // Another picture on an image keeps the size of the layer.
    const place = await page.locator('.world [data-layer="' + inside.id + '"]').first().boundingBox();
    const middle = [place.x + place.width / 2, place.y + place.height / 2];
    await editor.over(['logo.svg'], ...middle);
    await hint.getByText('Replace Wide photo').waitFor();
    await editor.drop(['logo.svg'], ...middle);
    nodes = await editor.until(list => list[1]?.image?.startsWith('logo-'));
    assert.deepEqual([nodes.length, nodes[1].id, nodes[1].w, nodes[1].h], [2, inside.id, 400, 100]);

    // Files that are not pictures change nothing.
    for (const name of ['notes.txt', 'broken.png']) {
        await editor.drop([name], ...outside);
        const toast = page.getByText('Use a PNG, JPG, WebP, AVIF, GIF or SVG image').first();
        await toast.waitFor();
        await toast.waitFor({ state: 'detached' });
    }
    assert.equal((await editor.nodes()).length, 2);

    // Several files at once stay visible next to each other.
    await editor.drop(['Wide photo.png', 'small.png'], ...outside);
    nodes = await editor.until(list => list.length === 4);
    assert.notDeepEqual([nodes[2].x, nodes[2].y], [nodes[3].x, nodes[3].y]);
    assert.deepEqual([nodes[3].w, nodes[3].h], [60, 40]);

    // Paste a picture from the clipboard of the computer.
    const data = png(50, 50, [20, 160, 60]).toString('base64');
    await page.evaluate(async source => {
        const blob = await (await fetch('data:image/png;base64,' + source)).blob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    }, data);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+v');
    nodes = await editor.until(list => list.length === 5);
    assert.deepEqual([nodes[4].kind, nodes[4].w, nodes[4].h], ['image', 50, 50]);

    // A layer that somebody copies later wins from the older picture.
    await page.locator('.layer-tree').getByText('Hero', { exact: true }).first().click();
    await page.keyboard.press('ControlOrMeta+c');
    await page.waitForFunction(async () => (await navigator.clipboard.readText()) === 'Hero');
    await page.keyboard.press('ControlOrMeta+v');
    nodes = await editor.until(list => list.length === 8);
    assert.equal(nodes.filter(node => node.kind === 'frame').length, 2);

    // Choose another file for the selected image. A sample is only for an image without a file.
    await page.keyboard.press('ControlOrMeta+z');
    await editor.until(list => list.length === 5);
    await page.locator('.layer-tree').getByText('Hero', { exact: true }).first().click();
    await page.locator('.layer-tree').getByText('Wide photo', { exact: true }).first().click();
    const inspector = page.locator('aside.right');
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'images-canvas.png') });
    await inspector.getByRole('button', { name: 'Replace', exact: true }).click();
    await editor.fromComputer('small.png', false);
    const changed = list => list.find(node => node.id === inside.id);
    nodes = await editor.until(list => changed(list).image.startsWith('small-'));
    assert.deepEqual([changed(nodes).w, changed(nodes).h], [400, 100]);
    assert.equal(await inspector.locator('.photo-choice').count(), 0);

    // The export has the picture next to the code.
    await page.locator('.layer-tree').getByText('Hero', { exact: true }).first().click();
    await page.locator('aside.right header').getByRole('button', { name: 'Export' }).click();
    const dialog = page.locator('dialog.review');
    await dialog.getByText('<img').waitFor();
    const link = dialog.getByRole('link', { name: /^Download image-/ });
    const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
    assert.equal(download.suggestedFilename(), nodes[4].image);
    assert.deepEqual(await fs.readFile(await download.path()), await fs.readFile(join(editor.dir, 'penbend-images', nodes[4].image)));
    await dialog.getByRole('button', { name: 'Close' }).click();

    // The same contents are one file, and the pictures are there after a reload.
    const saved = await fs.readdir(join(editor.dir, 'penbend-images'));
    assert.equal(saved.filter(name => name.startsWith('wide-photo-')).length, 1);
    await page.reload();
    const again = page.locator('.world [data-layer="' + nodes[2].id + '"] img');
    await page.waitForFunction(image => image.complete && image.naturalWidth === 800, await again.elementHandle());

    // A picture that is not there has a name for its problem.
    await fs.rm(join(editor.dir, 'penbend-images', nodes[2].image));
    await page.reload();
    await page.locator('.world').getByText('Image not found').first().waitFor();
    assert.ok(scale > 0 && (await render({ nodes: [], ...{ nodes } }, {}, undefined, join(editor.dir, 'penbend-images'))).png);
});

test('pictures on a shape and in a padded row get a place and a size', async t => {
    const { add } = await import('../../src/core/model.ts');
    const layers = [];
    const editor = await start(t, page => {
        layers.push(add(page, 'rect', 0, 0), add(page, 'frame', 0, 300));
        Object.assign(layers[0], { w: 200, h: 120 });
        Object.assign(layers[1], { name: 'Row', w: 400, h: 240, layout: 'row', padding: 20 });
    });
    const boxes = [];
    for (const { id } of layers) {
        const { x, y, width, height } = await editor.page.locator('.world [data-layer="' + id + '"]:not(.board-name)').first().boundingBox();
        boxes.push([x + width / 2, y + height / 2]);
    }
    const hint = editor.page.locator('.template-hint');
    await editor.over(['small.png'], ...boxes[0]);
    await hint.getByText('On the canvas').waitFor();
    await editor.drop(['small.png'], ...boxes[0]);
    await editor.until(list => list.length === 3);
    await editor.drop(['Wide photo.png', 'small.png'], ...boxes[1]);
    const nodes = await editor.until(list => list.length === 5);
    assert.deepEqual(nodes.slice(2).map(node => [node.parent, node.w, node.h]), [
        [null, 60, 40],
        [layers[1].id, 360, 90],
        [layers[1].id, 60, 40],
    ]);

    // The command puts the files in the selected frame.
    await editor.page.locator('.layer-tree').getByText('Row', { exact: true }).first().click();
    await editor.page.keyboard.press('ControlOrMeta+k');
    await editor.page.keyboard.type('Add image');
    await editor.page.keyboard.press('Enter');
    await editor.fromComputer('logo.svg', true);
    const [added] = (await editor.until(list => list.length === 6)).slice(-1);
    assert.deepEqual([added.name, added.parent, added.w, added.h], ['logo', layers[1].id, 90, 30]);
});

const pages = {
    vue: '<template><main style="display: block; padding: 40px">\n    <h1>Title</h1>\n    <p>Words</p>\n</main></template>',
    react: 'export default function Home() {\n    return (\n        <main style={{ display: \'block\', padding: 40 }}>\n            <h1>Title</h1>\n            <p>Words</p>\n        </main>\n    );\n}\n',
};

for (const [framework, code] of Object.entries(pages)) {
    test('drop pictures in a page of a ' + framework + ' project and apply them', async t => {
        const root = await fs.mkdtemp(join(tmpdir(), 'penbend-app-'));
        t.after(() => fs.rm(root, { recursive: true, force: true }));
        const file = framework === 'vue' ? 'src/pages/Home.vue' : 'src/pages/Home.jsx';
        const all = {
            'package.json': JSON.stringify({ dependencies: { [framework]: '*' } }),
            'vite.config.ts': `import plugin from '@vitejs/plugin-${framework}'; export default { plugins: [plugin()] };`,
            [file]: code,
            [file.replace('pages/Home', 'components/Tag')]: code,
        };
        for (const [path, contents] of Object.entries(all)) {
            await fs.mkdir(dirname(join(root, path)), { recursive: true });
            await fs.writeFile(join(root, path), contents);
        }
        await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
        const { add } = await import('../../src/core/model.ts');
        const editor = await start(t, (page, { id, name }) => {
            const layer = add(page, 'vue', 0, 0);
            Object.assign(layer, { name: 'Home', w: 700, h: 500 });
            layer.source = { vite: id, path: name + '/' + file, values: {} };
            Object.assign(add(page, 'frame', 0, 560), { name: 'Banner', w: 300, h: 120, layout: 'free' });
        }, root);
        const { page } = editor;
        const view = page.frameLocator('.world [data-layer] iframe').first();
        const hint = page.locator('.template-hint');
        await view.getByText('Title').waitFor();
        await page.waitForTimeout(400);

        // The preview can load again, with a new element in the place of the old one.
        async function shows(image, width) {
            const end = Date.now() + 9000;
            while (await image.evaluate(element => element.naturalWidth).catch(() => 0) !== width) {
                if (Date.now() > end) assert.fail('No image with a width of ' + width);
                await page.waitForTimeout(50);
            }
        }

        async function middle(locator) {
            const { x, y, width, height } = await locator.boundingBox();
            return [x + width / 2, y + height - 2];
        }

        // Two pictures after the title, in the order of the files.
        const title = await middle(view.locator('h1'));
        await editor.over(['Wide photo.png'], ...title);
        await hint.getByText('after h1').waitFor();
        await editor.drop(['Wide photo.png', 'logo.svg'], ...title);
        const images = view.locator('main > img');
        await images.nth(1).waitFor();
        const order = await view.locator('main > *').evaluateAll(list => list.map(item => item.tagName));
        assert.deepEqual(order, ['H1', 'IMG', 'IMG', 'P']);
        await shows(images.first(), 800);

        // Another picture on the second one.
        const [x, y] = await middle(images.nth(1));
        await editor.over(['small.png'], x, y - 8);
        await hint.getByText('Replace img').waitFor();
        await editor.drop(['small.png'], x, y - 8);
        await shows(images.nth(1), 60);
        assert.equal(await images.count(), 2);

        // The selected image of the page takes a file from the inspector too.
        await page.locator('aside.right').getByRole('button', { name: 'Replace', exact: true }).click();
        await editor.fromComputer('logo.svg', false);
        await shows(images.nth(1), 90);
        await page.keyboard.press('ControlOrMeta+z');
        await shows(images.nth(1), 60);

        // Nothing is in the project before the review.
        assert.equal(await fs.readFile(join(root, file), 'utf8'), code);
        await assert.rejects(fs.readdir(join(root, 'public')));
        await page.locator('aside.right header').getByRole('button', { name: /^Review/ }).click();
        const review = page.locator('dialog.project-changes');
        await review.getByText('New images for your project').waitFor();
        await review.getByRole('link', { name: /^Download wide-photo-/ }).waitFor();
        await review.getByRole('link', { name: /^Download small-/ }).waitFor();
        await review.getByText(/^Insert wide-photo-/).waitFor();
        await review.getByText(/^Replace with small-/).waitFor();
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'images-review-' + framework + '.png') });
        await review.getByRole('button', { name: /^Apply/ }).click();
        await review.getByRole('button', { name: 'Confirm update' }).click();
        await review.waitFor({ state: 'detached' });
        const written = await fs.readFile(join(root, file), 'utf8');
        const names = [...written.matchAll(/<img src="\/([^"]+)"/g)].map(match => match[1]);
        assert.equal(names.length, 2);
        for (const [index, source] of ['Wide photo.png', 'small.png'].entries()) {
            const copy = await fs.readFile(join(root, 'public', names[index]));
            assert.deepEqual(copy, await fs.readFile(join(editor.dir, 'desktop', source)));
        }
        await view.locator('main > img').nth(1).waitFor();

        // A new component brings the image of its frame.
        const banner = page.locator('.world [data-layer="layer2"]:not(.board-name)').first();
        const { x: left, y: top, width, height } = await banner.boundingBox();
        await editor.drop(['Wide photo.png', 'logo.svg'], left + width / 2, top + height / 2);
        await editor.until(list => list.length === 4);
        await page.getByRole('button', { name: 'Project menu' }).click();
        await page.getByRole('menuitem', { name: /^New (Vue|React) files$/ }).click();
        const creation = page.locator('dialog.new-files');
        await creation.getByRole('button', { name: 'Component', exact: true }).click();
        await creation.getByLabel('Component name').fill('Banner');
        await creation.getByLabel('Start from').selectOption({ label: 'Banner · 300 × 120' });
        await creation.getByRole('button', { name: 'Build & review' }).click();
        await creation.getByRole('link', { name: /^Download logo-/ }).waitFor();
        // The other image is in the project already.
        assert.equal(await creation.getByRole('link').count(), 1);
        await creation.getByLabel('Save in').selectOption('src/assets');
        await creation.getByText(/^src\/assets\/logo-/).waitFor();
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'images-new-' + framework + '.png') });
        await creation.getByRole('button', { name: 'Create 1 file' }).click();
        await creation.waitFor({ state: 'detached' });
        assert.equal((await fs.readdir(join(root, 'public'))).length, 2);
        assert.equal((await fs.readdir(join(root, 'src/assets'))).length, 1);
    });
}

for (const [framework, code] of Object.entries(pages)) {
    test('use the images of a ' + framework + ' project from the Assets tab', async t => {
        const root = await fs.mkdtemp(join(tmpdir(), 'penbend-assets-'));
        t.after(() => fs.rm(root, { recursive: true, force: true }));
        const file = framework === 'vue' ? 'src/pages/Home.vue' : 'src/pages/Home.jsx';
        const svg = (width, height) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="teal"/></svg>`;
        const all = {
            'package.json': JSON.stringify({ dependencies: { [framework]: '*' } }),
            'vite.config.ts': `import plugin from '@vitejs/plugin-${framework}'; export default { plugins: [plugin()] };`,
            [file]: code,
            'public/logo.svg': svg(120, 40),
            'src/assets/hero shot.png': png(500, 250, [230, 120, 40]),
            'src/assets/icons/star.svg': svg(30, 30),
        };
        for (const [path, contents] of Object.entries(all)) {
            await fs.mkdir(dirname(join(root, path)), { recursive: true });
            await fs.writeFile(join(root, path), contents);
        }
        await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
        const { add } = await import('../../src/core/model.ts');
        const editor = await start(t, (page, { id, name }) => {
            const layer = add(page, 'vue', 0, 0);
            Object.assign(layer, { name: 'Home', w: 700, h: 500 });
            layer.source = { vite: id, path: name + '/' + file, values: {} };
            Object.assign(add(page, 'frame', 0, 560), { name: 'Banner', w: 300, h: 160, layout: 'free' });
        }, root);
        const { page } = editor;
        const view = page.frameLocator('.world [data-layer] iframe').first();
        const hint = page.locator('.template-hint');
        const sidebar = page.locator('aside.left');
        const images = view.locator('main > img');
        await view.getByText('Title').waitFor();
        await page.waitForTimeout(400);
        await sidebar.getByRole('button', { name: 'Assets', exact: true }).click();
        const asset = name => sidebar.locator('.asset').filter({ hasText: name });
        await asset('star').waitFor();
        assert.deepEqual(await sidebar.locator('.asset').evaluateAll(list => list.map(item => item.dataset.tooltip)), [
            'public/logo.svg', 'src/assets/hero shot.png', 'src/assets/icons/star.svg',
        ]);
        await page.waitForFunction(() => [...document.querySelectorAll('.asset img')].every(image => image.naturalWidth));
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'assets-' + framework + '.png') });

        async function center(locator) {
            const { x, y, width, height } = await locator.boundingBox();
            return [x + width / 2, y + height / 2];
        }

        async function move(name, x, y) {
            await page.mouse.move(...await center(asset(name)));
            await page.mouse.down();
            await page.mouse.move(x, y, { steps: 5 });
        }

        async function shows(image, width) {
            const end = Date.now() + 9000;
            while (await image.evaluate(element => element.naturalWidth).catch(() => 0) !== width) {
                if (Date.now() > end) assert.fail('No image with a width of ' + width);
                await page.waitForTimeout(50);
            }
        }

        // The search finds a name and a folder.
        await sidebar.getByLabel('Find an image or folder').fill('star');
        await asset('logo').waitFor({ state: 'detached' });
        await sidebar.getByLabel('Find an image or folder').fill('nothing');
        await sidebar.getByText('No matching images').waitFor();
        await sidebar.getByLabel('Find an image or folder').fill('src/assets');
        await asset('star').waitFor();
        assert.equal(await sidebar.locator('.asset').count(), 2);
        await sidebar.getByLabel('Find an image or folder').fill('');

        // Go back to the list to cancel a drag.
        const heading = await view.locator('h1').boundingBox();
        const below = [heading.x + heading.width / 2, heading.y + heading.height - 2];
        await move('hero shot', ...below);
        await hint.getByText('after h1').waitFor();
        await page.mouse.move(...await center(asset('hero shot')));
        await page.mouse.up();
        await hint.waitFor({ state: 'detached' });
        assert.equal(await images.count(), 0);
        assert.equal(await page.getByText('Select a frame or drag').count(), 0);

        // Move an image after the title, and another image onto it.
        await move('hero shot', ...below);
        await hint.getByText('after h1').waitFor();
        await page.mouse.up();
        await shows(images.first(), 500);
        await move('logo', ...await center(images.first()));
        await hint.getByText('Replace img').waitFor();
        await page.mouse.up();
        await shows(images.first(), 120);

        // The new image is the selection. The dialog replaces it with the same list.
        await page.locator('aside.right').getByRole('button', { name: 'Replace', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Choose an image' });
        await dialog.locator('.asset').nth(2).waitFor();
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'assets-dialog-' + framework + '.png') });
        await dialog.locator('.asset').filter({ hasText: 'hero shot' }).click();
        await dialog.waitFor({ state: 'detached' });
        await shows(images.first(), 500);
        assert.equal(await images.count(), 1);

        // A frame gets a copy in the design. A click adds an image to the selected frame.
        await sidebar.getByRole('button', { name: 'Assets', exact: true }).click();
        const frame = page.locator('.world [data-layer="layer2"]:not(.board-name)').first();
        await move('star', ...await center(frame));
        await hint.getByText('Inside Banner').waitFor();
        await page.mouse.up();
        let nodes = await editor.until(list => list.length === 3);
        assert.match(nodes[2].image, /^star-[a-f0-9]{8}\.svg$/);
        assert.deepEqual([nodes[2].name, nodes[2].parent, nodes[2].w], ['star', 'layer2', 30]);
        assert.ok((await fs.readdir(join(editor.dir, 'penbend-images'))).includes(nodes[2].image));

        // The samples are only for a design without a project.
        assert.equal(await page.locator('aside.right .photo-choice').count(), 0);

        // A new image shows in the list.
        await editor.drop(['Wide photo.png'], ...await center(view.locator('p')));
        await shows(images.nth(1), 800);
        await sidebar.getByRole('button', { name: 'Assets', exact: true }).click();
        await sidebar.locator('h4').getByText('Design images').waitFor();
        await asset('wide-photo').waitFor();
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'assets-new-' + framework + '.png') });

        await page.locator('.world .board-name').first().click();
        await page.locator('aside.right header').getByRole('button', { name: /^Review/ }).click();
        const review = page.locator('dialog.project-changes');
        await review.getByText(/^public\/wide-photo-/).waitFor();
        assert.equal(await review.getByRole('link', { name: /^Download / }).count(), 1);
        // The person chooses its folder in the review, and the code follows.
        await review.getByLabel('Save in').selectOption('src/assets');
        await review.getByText(/^src\/assets\/wide-photo-/).waitFor();
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'assets-review-' + framework + '.png') });
        await review.getByRole('button', { name: /^Apply/ }).click();
        await review.getByRole('button', { name: 'Confirm update' }).click();
        await review.waitFor({ state: 'detached' });
        const written = await fs.readFile(join(root, file), 'utf8');
        const [image] = (await fs.readdir(join(root, 'src/assets'))).filter(name => name.startsWith('wide-photo-'));
        assert.ok(image);
        if (framework === 'vue') {
            assert.match(written, /<img src="\.\.\/assets\/hero shot\.png"/);
            assert.ok(written.includes(`<img src="../assets/${image}"`));
        } else {
            assert.ok(written.includes('import heroShot from "../assets/hero shot.png";'));
            assert.ok(written.includes(`import widePhoto from "../assets/${image}";`));
            assert.match(written, /<img src=\{heroShot\}[^]*<img src=\{widePhoto\}/);
        }
        await shows(images.nth(1), 800);

        // The image is in the project now, so the list shows it once, in its folder.
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'assets-after-' + framework + '.png') });
        await sidebar.getByRole('button', { name: 'Assets', exact: true }).click();
        await sidebar.locator(`.asset[data-tooltip="src/assets/${image}"]`).waitFor();
        assert.equal(await sidebar.locator(`.asset[data-tooltip$="${image}"]`).count(), 1);
    });
}

// The same steps for an image on the canvas and for one in a page.
async function setImage(page, color) {
    const inspector = page.locator('aside.right');
    const field = name => inspector.getByLabel(name, { exact: true });
    const button = name => inspector.getByRole('button', { name, exact: true });
    const enter = async (name, value) => {
        await field(name).fill(value);
        await field(name).press('Enter');
    };
    await button('Use the size of the file').click();
    await field('Ratio').selectOption({ label: '16:9' });
    await field('Fit').selectOption({ label: 'Fit' });
    await button('Align top left').click();
    await enter('Image position Y', '25');
    await enter('Alt text', 'A red field');
    await button('Add border').click();
    await enter('Border width', '3');
    await field('Border side').selectOption('bottom');
    await enter('Border color', '#336699');
    await button('Add shadow').click();
    await button('Shadow size').click();
    await inspector.page().getByRole('menuitemradio', { name: 'Large', exact: true }).click();
    await button('Add background').click();
    await enter(color, '#dddddd');
    await enter('Opacity of background', '50');
    await button('Flip horizontally').click();
    assert.equal(await inspector.getByRole('heading', { name: 'Typography' }).count(), 0);
    assert.equal(await inspector.getByRole('heading', { name: 'Text color' }).count(), 0);
}

const drawn = {
    objectFit: 'contain',
    objectPosition: '0% 25%',
    borderWidth: '0px 0px 3px',
    borderBottomColor: 'rgb(51, 102, 153)',
    backgroundColor: 'rgba(221, 221, 221, 0.5)',
    scale: '-1 1',
};

async function look(locator) {
    return locator.evaluate((element, keys) => {
        const style = getComputedStyle(element);
        return Object.fromEntries(keys.map(key => [key, style[key]]));
    }, Object.keys(drawn));
}

async function eventually(check) {
    const end = Date.now() + 9000;
    for (;;) {
        try {
            return await check();
        } catch (error) {
            if (Date.now() > end) throw error;
            await new Promise(done => setTimeout(done, 100));
        }
    }
}

test('an image on the canvas gets a place, a ratio, a text and a look', async t => {
    const { add } = await import('../../src/core/model.ts');
    const editor = await start(t, page => {
        Object.assign(add(page, 'image', 0, 0), { w: 300, h: 300 });
    });
    const { page } = editor;
    const [{ id }] = await editor.nodes();
    await page.locator('.layer-tree button.item').first().click();
    await page.locator('aside.right').getByRole('button', { name: 'Choose image…' }).click();
    await editor.fromComputer('Wide photo.png', false);
    await editor.until(([node]) => node.image);
    await setImage(page, 'Custom fill');
    const layer = page.locator('.world [data-layer="' + id + '"]:not(.board-name)').first();
    await eventually(async () => assert.deepEqual(await look(layer), drawn));
    // The picture itself follows the layer.
    const picture = await look(layer.locator('img'));
    assert.deepEqual([picture.objectFit, picture.objectPosition], ['contain', '0% 25%']);
    const [node] = await editor.until(([node]) => node.styles?.scale);
    assert.deepEqual([node.w, node.h, node.alt], [800, 450, 'A red field']);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'image-options-canvas.png') });

    // The eye keeps the value of a part, and the size of the file comes back.
    const inspector = page.locator('aside.right');
    await inspector.getByRole('button', { name: 'Hide border', exact: true }).click();
    await eventually(async () => assert.equal((await look(layer)).borderWidth, '0px'));
    await inspector.getByRole('button', { name: 'Show border', exact: true }).click();
    await eventually(async () => assert.equal((await look(layer)).borderWidth, '0px 0px 3px'));
    await inspector.getByRole('button', { name: 'Use the size of the file' }).click();
    await editor.until(([node]) => node.h === 200);
    await inspector.getByRole('checkbox', { name: 'Decorative' }).check();
    await editor.until(([node]) => node.alt === '');

    await page.locator('aside.right header').getByRole('button', { name: 'Export' }).click();
    const code = await page.locator('.vue-source').innerText();
    for (const part of ['alt=""', 'object-fit: contain', 'object-position: 0% 25%', 'border-width: 0px 0px 3px', 'scale: -1 1']) {
        assert.ok(code.includes(part), part + ' is not in ' + code);
    }
});

const withImage = {
    vue: '<template><main style="padding: 40px"><img src="/photo.png" alt="Old" style="width: 300px; height: 200px"><p>Words</p></main></template>',
    react: 'export default function Home() {\n    return <main style={{ padding: 40 }}><img src="/photo.png" alt="Old" style={{ width: 300, height: 200 }} /><p>Words</p></main>;\n}\n',
};

for (const [framework, code] of Object.entries(withImage)) {
    test('an image in a page of a ' + framework + ' project gets the same options', async t => {
        const root = await fs.mkdtemp(join(tmpdir(), 'penbend-options-'));
        t.after(() => fs.rm(root, { recursive: true, force: true }));
        const file = framework === 'vue' ? 'src/pages/Home.vue' : 'src/pages/Home.jsx';
        const all = {
            'package.json': JSON.stringify({ dependencies: { [framework]: '*' } }),
            'vite.config.ts': `import plugin from '@vitejs/plugin-${framework}'; export default { plugins: [plugin()] };`,
            [file]: code,
            'public/photo.png': png(500, 250, [230, 120, 40]),
        };
        for (const [path, contents] of Object.entries(all)) {
            await fs.mkdir(dirname(join(root, path)), { recursive: true });
            await fs.writeFile(join(root, path), contents);
        }
        await fs.symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
        const { add } = await import('../../src/core/model.ts');
        const { page } = await start(t, (page, { id, name }) => {
            const layer = add(page, 'vue', 0, 0);
            Object.assign(layer, { name: 'Home', w: 700, h: 500 });
            layer.source = { vite: id, path: name + '/' + file, values: {} };
        }, root);
        const image = page.frameLocator('.world [data-layer] iframe').first().locator('main > img');
        await image.waitFor();
        await page.locator('.layer-tree').getByText('img', { exact: true }).first().click();
        const inspector = page.locator('aside.right');
        await inspector.getByText('500 × 250').waitFor();
        await inspector.getByText('photo.png', { exact: true }).waitFor();
        assert.equal(await inspector.getByLabel('Alt text', { exact: true }).inputValue(), 'Old');
        await setImage(page, 'Background');
        await eventually(async () => assert.deepEqual(await look(image), drawn));
        const size = await image.evaluate(element => [element.offsetWidth, element.offsetHeight]);
        // The border is a part of the height.
        assert.ok(Math.abs(size[0] / (size[1] - 3) - 16 / 9) < 0.02, String(size));
        assert.equal(await inspector.getByLabel('Alt text', { exact: true }).inputValue(), 'A red field');
        assert.equal(await inspector.getByLabel('Ratio', { exact: true }).inputValue(), '16 / 9');
        if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'image-options-' + framework + '.png') });

        await inspector.locator('header').getByRole('button', { name: /^Review/ }).click();
        const review = page.locator('dialog.project-changes');
        await review.getByRole('button', { name: /^Apply/ }).click();
        await review.getByRole('button', { name: 'Confirm update' }).click();
        await review.waitFor({ state: 'detached' });
        const written = await fs.readFile(join(root, file), 'utf8');
        assert.match(written, /alt="A red field"/);
        assert.match(written, /contain/);
        assert.match(written, /0% 25%/);
        assert.match(written, /0px 0px 3px/);
        assert.doesNotMatch(written, /off:/);
        await eventually(async () => assert.deepEqual(await look(image), drawn));
    });
}
