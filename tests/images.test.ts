import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import { imageFolder, imagePath, validImage } from '../src/core/images.ts';
import { add, empty } from '../src/core/model.ts';
import { exportReact } from '../src/frameworks/react/export.ts';
import { instrumentReact } from '../src/frameworks/react/instrument.ts';
import { patchEntry, targets } from '../src/frameworks/shared/nested.ts';
import { projectImages } from '../src/frameworks/shared/projectImages.ts';
import { restructure } from '../src/frameworks/shared/transform.ts';
import { buildPreview, viteProject } from '../src/frameworks/shared/vite.ts';
import { exportVue } from '../src/frameworks/vue/export.ts';
import { instrumentEntry } from '../src/frameworks/vue/instrument.ts';
import { applyChanges } from '../src/server/changeRecovery.ts';
import { reviewChanges } from '../src/server/changeSet.ts';
import { saveImage } from '../src/server/images.ts';
import { decode } from '../src/server/library.ts';
import { createFiles, reviewFiles } from '../src/server/newFiles.ts';
import { command } from '../src/server/projectCommand.ts';

import type { Kind, Layer, Page } from '../src/core/model.ts';
import type { Project } from '../src/frameworks/shared/project.ts';
import type { Structure } from '../src/frameworks/shared/structure.ts';
import type { TestContext } from 'node:test';

const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
);
const svg = Buffer.from(
    '<?xml version="1.0"?>\n<!-- Logo -->\n<svg xmlns="http://www.w3.org/2000/svg"/>',
);

function save(folder: string, name: string, bytes: Buffer): Promise<string> {
    return saveImage(folder, name, bytes.toString('base64'));
}

async function temporary(t: TestContext): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), 'penbend-images-'));
    t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

    return folder;
}

// A copy of an example with a design folder outside of it.
async function connected(
    t: TestContext,
    example: string,
): Promise<{ project: Project; image: string; storage: string }> {
    const base = await temporary(t);
    const root = join(base, 'app');
    await cp(resolve('examples', example), root, { recursive: true });
    await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
    const images = join(base, 'designs', imageFolder);
    const image = await save(images, 'Beach.png', png);

    return { project: { ...(await viteProject(root)), images }, image, storage: base };
}

test('an image gets a safe name with a part of its hash', async (t) => {
    const folder = join(await temporary(t), imageFolder);
    const image = await save(folder, '../My Photo (1).PNG', png);
    assert.match(image, /^my-photo-1-[a-f0-9]{8}\.png$/);
    assert.ok(validImage(image));
    assert.deepEqual(await readFile(join(folder, image)), png);
    assert.equal(await save(folder, 'My photo 1.png', png), image);
    assert.deepEqual(await readdir(folder), [image]);
    assert.match(await save(folder, 'Größe.jpeg', png), /^gro-e-[a-f0-9]{8}\.png$/);
    assert.match(await save(folder, '写真.png', png), /^image-[a-f0-9]{8}\.png$/);
});

test('only the contents decide if a file is an image', async (t) => {
    const folder = join(await temporary(t), imageFolder);
    assert.match(await save(folder, 'logo.png', svg), /\.svg$/);

    for (const [name, contents] of [
        ['page.svg', '<html><svg/></html>'],
        ['script.png', 'alert(1)'],
        ['empty.png', ''],
    ]) {
        await assert.rejects(save(folder, name, Buffer.from(contents)), /PNG, JPG, WebP/);
    }

    await assert.rejects(
        save(folder, 'large.png', Buffer.concat([png, Buffer.alloc(10 * 1024 * 1024)])),
        /10 MB/,
    );

    for (const name of ['../a-12345678.png', 'a.png', 'a-12345678.html', 'A-12345678.png', 4]) {
        assert.equal(validImage(name), false);
    }
});

test('a design file refuses an image with an unsafe name', () => {
    const page = empty();
    const layer = add(page, 'image', 0, 0);
    const design = {
        format: 'penbend',
        version: 1,
        active: 'playground',
        canvases: [{ id: 'playground', name: 'Canvas 1', page }],
    };
    layer.image = 'beach-12345678.png';
    decode(design);
    layer.image = '../../secret.png';
    assert.throws(() => decode(design), /image/i);
});

test('an image layer becomes an <img> in the exported code', () => {
    const page = empty();
    const frame = add(page, 'frame', 0, 0);
    const layer = add(page, 'image', 10, 10, frame.id);
    layer.image = 'beach-12345678.png';
    const vue = exportVue(page, frame.id);
    assert.match(vue, /<img class="layer\d+" src="\/beach-12345678\.png" alt="" \/>/);
    assert.match(vue, /object-fit: cover/);
    assert.doesNotMatch(vue, /photos/);
    assert.match(
        exportReact(page, frame.id),
        /<img className="[^"]+" src="\/beach-12345678\.png" alt="" \/>/,
    );
});

const cases = {
    vue: {
        file: 'Page.vue',
        source: '<template>\n    <main>\n        <p>One</p>\n        <img src="/old.png" alt="Old" class="wide">\n        <img :src="photo">\n    </main>\n</template>',
        added: '<img src="/beach-12345678.png" alt="" style="max-width: 100%" />',
        replaced: '<img src="/beach-12345678.png" alt="Old" class="wide">',
    },
    react: {
        file: 'Page.tsx',
        source: 'export default function Page({ photo }) {\n    return (\n        <main>\n            <p>One</p>\n            <img src="/old.png" alt="Old" className="wide" />\n            <img src={photo} />\n        </main>\n    );\n}\n',
        added: '<img src="/beach-12345678.png" alt="" style={{ maxWidth: "100%" }} />',
        replaced: '<img src="/beach-12345678.png" alt="Old" className="wide" />',
    },
};

for (const [name, { source, added, replaced }] of Object.entries(cases)) {
    test('add and replace an image in the code of ' + name, () => {
        const react = name === 'react';
        const file = 'beach-12345678.png';

        function change(steps: Structure['steps']): ReturnType<typeof restructure> {
            const images = new Map([[file, 'src="/' + file + '"']]);
            const imports = { names: new Map(), images, sync: (code: string) => code };

            return restructure(source, steps, undefined, imports, undefined, react);
        }

        const sites = targets((react ? instrumentReact : instrumentEntry)(source).entry);
        const main = sites.find((site) => site.name === 'main')!.id;
        const text = sites.find((site) => site.name === 'p')!.id;
        const [image, bound] = sites.filter((site) => site.name === 'img').map((site) => site.id);

        for (const [id, placement] of [
            [main, 'inside'],
            [text, 'before'],
            [text, 'after'],
        ] as const) {
            const { entry } = change([{ kind: 'image', id, placement, image: file }]);
            assert.ok(entry.source.includes(added), entry.source);
            assert.equal(targets(entry).find((site) => site.id === 'n0')?.name, 'img');
        }

        const next = change([{ kind: 'image', id: image, placement: 'replace', image: file }]);
        assert.ok(next.entry.source.includes(replaced), next.entry.source);
        assert.ok(! next.entry.source.includes('old.png'));

        for (const step of [
            { id: bound, placement: 'replace', image: file },
            { id: text, placement: 'replace', image: file },
            { id: text, placement: 'after', image: '../../secret.png' },
        ] as const) {
            assert.throws(() => change([{ kind: 'image', ...step }]));
        }
    });
}

for (const [example, path] of [
    ['vue/atlas', 'src/components/Board.vue'],
    ['react/studio', 'src/components/Overview.jsx'],
]) {
    test('a review of ' + example + ' lists a new image and saves it with the page', async (t) => {
        const { project, image, storage } = await connected(t, example);
        const page = await buildPreview(project, path);
        const id = page.entry!.elements.find((site) => site.tree?.close !== undefined)!.id;
        const structure: Structure = {
            version: page.version!,
            steps: [{ kind: 'image', id, placement: 'inside', image }],
        };
        const draft = await buildPreview(project, path, { draft: structure });
        assert.match(draft.js, /data:image\/png;base64/);
        const proposals = [{ path, version: page.version!, edits: {}, structure }];
        const plan = await reviewChanges(project, proposals);
        const saved = join(project.root, 'public', image);
        assert.deepEqual(plan.images, ['public/' + image]);
        assert.equal(existsSync(saved), false);

        await assert.rejects(
            applyChanges(
                project,
                proposals,
                plan.fingerprint,
                () => true,
                storage,
                async () => {
                    throw new Error('interrupted');
                },
            ),
            /interrupted/,
        );
        assert.equal(existsSync(saved), false);

        await applyChanges(project, proposals, plan.fingerprint, () => true, storage);
        assert.deepEqual(await readFile(saved), png);
        assert.ok((await readFile(join(project.root, path), 'utf8')).includes(imagePath(image)));

        // The project has the image now, so a second use adds no file.
        const next = await buildPreview(project, path);
        const again = await reviewChanges(project, [
            {
                path,
                version: next.version!,
                edits: {},
                structure: {
                    version: next.version!,
                    steps: [
                        {
                            kind: 'image',
                            id: next.entry!.elements.find(
                                (site) => site.tree && site.name === 'img',
                            )!.id,
                            placement: 'after',
                            image,
                        },
                    ],
                },
            },
        ]);
        assert.deepEqual(again.images, []);
    });
}

for (const [name, tag, write] of [
    [
        'Vue',
        (rest: string) => '<template><img src="/beach.png"' + rest + '></template>',
        instrumentEntry,
    ],
    [
        'React',
        (rest: string) =>
            'export default function Page({ label }) { return <img src="/beach.png"' +
            rest +
            ' />; }',
        instrumentReact,
    ],
] as const) {
    function change(rest: string, values: Record<string, string>): string {
        const { entry } = write(tag(rest));

        return patchEntry(entry, { [entry.elements[0].id]: values }).code;
    }

    test('the text of an image goes into the code of ' + name, () => {
        const { entry } = write(tag(' alt="Old"'));

        assert.equal(entry.elements[0].element?.image?.address, '/beach.png');
        assert.equal(entry.elements[0].element?.alt?.value, 'Old');
        assert.equal(
            change(' alt="Old"', { alt: 'A "new" text' }),
            tag(' alt="A &quot;new&quot; text"'),
        );
        assert.equal(change(' alt="Old"', { alt: '' }), tag(' alt=""'));
        assert.equal(change('', { alt: 'The beach' }), tag(' alt="The beach"'));
        assert.equal(
            change('', { alt: 'The beach', 'object-fit': 'contain' }).match(/ alt="The beach"/g)
                ?.length,
            1,
        );
    });

    test('a hidden style stays out of the code of ' + name, () => {
        assert.equal(change('', { 'off:box-shadow': '0px 1px 2px 0px #000000' }), tag(''));
    });

    test('the code of ' + name + ' can choose the text of an image', () => {
        const rest = name === 'Vue' ? ' :alt="label"' : ' alt={label}';

        assert.throws(() => change(rest, { alt: 'New' }), /Unsupported image text/);
    });
}

test('a review never overwrites a file and needs the image in the design folder', async (t) => {
    const { project, image, storage } = await connected(t, 'vue/atlas');
    const path = 'src/components/Board.vue';
    const page = await buildPreview(project, path);
    const id = page.entry!.elements.find((site) => site.tree?.close !== undefined)!.id;

    function proposal(name: string): Parameters<typeof reviewChanges>[1] {
        const steps: Structure['steps'] = [{ kind: 'image', id, placement: 'inside', image: name }];

        return [
            {
                path,
                version: page.version!,
                edits: {},
                structure: { version: page.version!, steps },
            },
        ];
    }

    await assert.rejects(
        reviewChanges(project, proposal('missing-12345678.png')),
        /missing-12345678\.png/,
    );
    const plan = await reviewChanges(project, proposal(image));
    await assert.rejects(
        applyChanges(
            project,
            proposal(image),
            plan.fingerprint,
            () => true,
            storage,
            async () => {
                throw new Error('interrupted');
            },
        ),
    );
    // Another program can make this file after the review.
    const other = await save(join(storage, 'other'), 'Other.png', png);
    assert.notEqual(other, image);
    const target = join(project.root, 'public', image);
    await cp(join(storage, 'other', other), target);
    await writeFile(target, 'mine');
    await assert.rejects(
        applyChanges(project, proposal(image), plan.fingerprint, () => true, storage),
    );
    assert.equal(await readFile(target, 'utf8'), 'mine');
    assert.equal(await readFile(join(project.root, path), 'utf8'), page.entry!.source);
});

for (const [example, component] of [
    ['vue/atlas', 'src/components/Poster.vue'],
    ['react/studio', 'src/components/Poster.tsx'],
]) {
    test('a new component of ' + example + ' brings the images of its frame', async (t) => {
        const { project, image, storage } = await connected(t, example);
        const frame = empty();
        const root = add(frame, 'frame', 0, 0);
        const layer = add(frame, 'image', 8, 8, root.id);
        const spec = {
            component,
            frame,
            title: '',
            description: '',
            accent: '#123456',
        };
        await assert.rejects(reviewFiles(project, spec), /sample images/);
        layer.image = image;
        const plan = await reviewFiles(project, spec);
        assert.deepEqual(plan.images, ['public/' + image]);
        assert.match(plan.files[0].preview.js, /data:image\/png;base64/);
        await createFiles(project, spec, plan.fingerprint, () => true, undefined, storage);
        assert.deepEqual(await readFile(join(project.root, 'public', image)), png);
        assert.ok(existsSync(join(project.root, component)));
    });
}

function layerOf(page: Page, kind: Kind, parent?: string): Layer {
    return add(page, kind, 0, 0, parent);
}

// The preview has its own code with the word data:image, so look for a complete type.
const inlined = /"data:image\/(?:png;base64|svg\+xml)/;

async function write(root: string, files: Record<string, string | Buffer>): Promise<void> {
    for (const [path, contents] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), contents);
    }
}

test('the images of a project come from all its folders', async (t) => {
    const root = await temporary(t);
    await write(root, {
        'package.json': '{ "penbend": { "exclude": ["public/private"] } }',
        'public/logo.svg': svg,
        'public/images/my photo.JPEG': png,
        'src/assets/hero.png': png,
        'src/Page.vue': '',
        'public/private/secret.png': png,
        'public/what?.png': png,
        '.cache/hidden.png': png,
        'node_modules/kit/icon.png': png,
        'dist/logo.svg': svg,
    });
    await symlink(join(root, 'public/logo.svg'), join(root, 'public/linked.svg'));
    assert.deepEqual(await projectImages(root), [
        'public/images/my photo.JPEG',
        'public/logo.svg',
        'src/assets/hero.png',
    ]);
});

// A page, the code for an image of the project and the code after a second image replaces it.
const pages = {
    vue: {
        path: 'src/pages/Home.vue',
        code: '<script setup>\nimport old from \'../assets/old.png\'\n</script>\n<template>\n    <main>\n        <p>One</p>\n        <img :src="old" alt="Old">\n    </main>\n</template>\n',
        lines: {
            'public/images/logo.svg':
                '<img src="/images/logo.svg" alt="" style="max-width: 100%" />',
            'src/assets/hero shot.png':
                '<img src="../assets/hero shot.png" alt="" style="max-width: 100%" />',
            'src/assets/old.png': '<img src="../assets/old.png" alt="" style="max-width: 100%" />',
        },
        replaced: '<img src="../assets/hero shot.png" alt="Old">',
        imported: '',
    },
    react: {
        path: 'src/pages/Home.tsx',
        code: 'import old from \'../assets/old.png\';\n\nexport default function Home() {\n    return (\n        <main>\n            <p>One</p>\n            <img src={old} alt="Old" />\n        </main>\n    );\n}\n',
        lines: {
            'public/images/logo.svg':
                '<img src="/images/logo.svg" alt="" style={{ maxWidth: "100%" }} />',
            'src/assets/hero shot.png':
                '<img src={heroShot} alt="" style={{ maxWidth: "100%" }} />',
            'src/assets/old.png': '<img src={old} alt="" style={{ maxWidth: "100%" }} />',
        },
        replaced: '<img src={heroShot} alt="Old" />',
        imported: 'import heroShot from "../assets/hero shot.png";',
    },
};

for (const [framework, { path, code, lines, replaced, imported }] of Object.entries(pages)) {
    async function app(
        t: TestContext,
        config = '',
    ): Promise<Awaited<ReturnType<typeof connected>>> {
        const storage = await temporary(t);
        const root = join(storage, 'app');
        await write(root, {
            'package.json': JSON.stringify({ dependencies: { [framework]: '*' } }),
            'vite.config.ts': `import plugin from '@vitejs/plugin-${framework}'; export default { plugins: [plugin()], ${config} };`,
            'public/images/logo.svg': svg,
            'src/assets/hero shot.png': png,
            'src/assets/old.png': Buffer.concat([png, Buffer.from('old')]),
            [path]: code,
            ['src/components/Note.' + path.split('.')[1]]: code,
        });
        await symlink(resolve('node_modules'), join(root, 'node_modules'), 'dir');
        const images = join(storage, 'designs', imageFolder);
        const image = await save(images, 'Beach.png', Buffer.concat([png, Buffer.from('new')]));

        return { project: { ...(await viteProject(root)), images }, image, storage };
    }

    async function use(
        project: Project,
        steps: { image: string; name: string; placement: 'after' | 'replace' }[],
    ): Promise<{
        code: string;
        review: Awaited<ReturnType<typeof reviewChanges>>;
        proposals: Parameters<typeof reviewChanges>[1];
    }> {
        const page = await buildPreview(project, path);
        const sites = page.entry!.elements;
        const structure: Structure = {
            version: page.version!,
            steps: steps.map(({ image, name, placement }) => ({
                kind: 'image',
                id: sites.find((site) => site.tree && site.name === name)!.id,
                placement,
                image,
            })),
        };
        const proposals = [{ path, version: page.version!, edits: {}, structure }];
        const review = await reviewChanges(project, proposals);

        return { code: review.files[0].preview.entry!.source, review, proposals };
    }

    test('a ' + framework + ' page uses an image that is in the project', async (t) => {
        const { project } = await app(t);

        for (const [image, line] of Object.entries(lines)) {
            const result = await use(project, [{ image, name: 'p', placement: 'after' }]);
            assert.ok(result.code.includes(line), result.code);
            assert.deepEqual(result.review.images, []);
            assert.match(result.review.files[0].preview.js, inlined);
        }

        const change = await use(project, [
            { image: 'src/assets/hero shot.png', name: 'img', placement: 'replace' },
        ]);
        assert.ok(change.code.includes(replaced), change.code);
        assert.ok(change.code.includes(imported), change.code);

        for (const image of ['src/assets/none.png', '../secret.png', path, 'vite.config.ts']) {
            await assert.rejects(use(project, [{ image, name: 'p', placement: 'after' }]));
        }
    });

    test('a new image of a ' + framework + ' page goes to the chosen folder', async (t) => {
        const { project, image, storage } = await app(t);

        for (const folder of ['public/images', 'src/assets']) {
            project.imageFolder = folder;
            const source = await readFile(join(project.root, path), 'utf8');
            const { review, proposals } = await use(project, [
                { image, name: 'p', placement: 'after' },
            ]);
            const target = folder + '/' + image;
            assert.deepEqual(review.images, [target]);
            assert.match(review.files[0].preview.js, inlined);
            await applyChanges(project, proposals, review.fingerprint, () => true, storage);
            const next = await readFile(join(project.root, path), 'utf8');
            assert.notEqual(next, source);
            assert.ok(existsSync(join(project.root, target)));
            await buildPreview(project, path);
            // Start again without the image, so the next folder is a new choice.
            await rm(join(project.root, target));
            await writeFile(join(project.root, path), source);
        }
    });

    test('a ' + framework + ' project never gets the same picture twice', async (t) => {
        const { project, storage } = await app(t);
        const image = await save(join(storage, 'designs', imageFolder), 'Copy.png', png);
        const { code: page, review } = await use(project, [
            { image, name: 'p', placement: 'after' },
        ]);
        assert.deepEqual(review.images, []);
        assert.ok(page.includes(lines['src/assets/hero shot.png']), page);
    });

    test('a ' + framework + ' server can serve the public folder instead of Vite', async (t) => {
        const { project, image } = await app(t, 'publicDir: false');
        const first = await use(project, [
            { image: 'public/images/logo.svg', name: 'p', placement: 'after' },
        ]);
        assert.ok(first.code.includes(lines['public/images/logo.svg']), first.code);
        const next = await use(project, [{ image, name: 'p', placement: 'after' }]);
        assert.deepEqual(next.review.images, ['public/' + image]);
    });

    test('a ' + framework + ' project can be without a public folder', async (t) => {
        const { project, image } = await app(t, 'publicDir: false');
        await rm(join(project.root, 'public'), { recursive: true });
        const { review } = await use(project, [{ image, name: 'p', placement: 'after' }]);
        assert.deepEqual(review.images, ['src/assets/' + image]);
    });

    test('a new ' + framework + ' component uses the image that the project has', async (t) => {
        const { project, image, storage } = await app(t);
        project.imageFolder = 'src/assets';
        const frame = empty();
        const root = layerOf(frame, 'frame');
        layerOf(frame, 'image', root.id).image = image;
        layerOf(frame, 'image', root.id).image = await save(
            join(storage, 'designs', imageFolder),
            'Copy.png',
            png,
        );
        const component = 'src/components/Poster' + (framework === 'vue' ? '.vue' : '.tsx');
        const plan = await reviewFiles(project, {
            component,
            frame,
            title: '',
            description: '',
            accent: '#123456',
        });
        assert.deepEqual(plan.images, ['src/assets/' + image]);
        assert.ok(plan.files[0].code.includes('../assets/hero shot.png'), plan.files[0].code);
        assert.equal(plan.files[0].preview.js.split(inlined).length, 3);
    });
}

// A host with more teams gives the folder of the images to the engine. A browser never can.
test('a browser cannot choose the folder of the design images', async (t) => {
    const { launch } = await import('../src/server/server.ts');
    const { project, image, storage } = await connected(t, 'vue/atlas');
    const { id, root } = project;
    const [dir, config] = [join(storage, 'files'), join(storage, 'connection.json')];
    await mkdir(dir);
    await writeFile(join(dir, 'index.html'), '__TOKEN__');
    await writeFile(config, JSON.stringify({ root }));
    const server = await launch({
        dir,
        dist: dir,
        port: 0,
        home: storage,
        projects: [{ id, name: 'atlas', config, writable: false, root }],
    });
    t.after(() => server.close());
    const token = await (await fetch(server.url)).text();

    async function send(path: string, data: object): Promise<Record<string, unknown>> {
        const response = await fetch(server.url + path, {
            method: 'POST',
            headers: {
                origin: server.url,
                'X-CSRF-TOKEN': token,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(data),
        });

        return response.json();
    }

    const path = 'src/components/SessionCard.vue';
    const { version, entry } = await buildPreview(project, path);
    const step = { kind: 'image', image, id: entry!.elements![0].id, placement: 'inside' };
    const input = { id, path, structure: { version, steps: [step] } };
    const host = { images: project.images };
    assert.match(String((await send('/vite-preview', { ...input, host })).error), /Cannot find/);

    // The same folder from a host works.
    const result = await command({ ...input, action: 'preview', host }, config);
    assert.match(String(result.js), inlined);

    // The downloads have the same strict addresses here.
    const addresses = ['https://127.0.0.1/logo.png'];
    assert.deepEqual(await send('/local/web-images', { addresses }), {
        images: { [addresses[0]]: null },
    });
});
