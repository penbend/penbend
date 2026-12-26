import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';

import {
    isPublic,
    namedWebImages,
    type Network,
    storedWebImages,
    webImages,
} from '../src/server/webImages.ts';

import type { AddressInfo } from 'node:net';

const run = promisify(execFile);
const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
);

interface Site {
    folder: string;
    network: Network;
    visits: { url: string; headers: Record<string, unknown> }[];
}

// A website of its own certificate on this computer. Only the test may call this address public.
async function site(t: TestContext): Promise<Site> {
    const folder = await mkdtemp(join(tmpdir(), 'penbend-web-'));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
    await run('openssl', [
        ...['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1'],
        ...['-keyout', key, '-out', cert, '-subj', '/CN=pictures.test'],
        ...['-addext', 'subjectAltName=DNS:pictures.test,DNS:inside.test'],
    ]);
    const visits: Site['visits'] = [];
    const server = createServer(
        { key: await readFile(key), cert: await readFile(cert) },
        ({ url, headers }, response) => {
            visits.push({ url: url!, headers });
            const answers: Record<string, () => void> = {
                '/logo.png': () => response.end(png),
                '/api/?name=D+U&color=1': () => response.end(png),
                '/moved.png': () => response.writeHead(302, { Location: '/logo.png' }).end(),
                '/inside.png': () =>
                    response.writeHead(302, { Location: 'https://inside.test/logo.png' }).end(),
                '/plain.png': () =>
                    response.writeHead(302, { Location: 'http://pictures.test/logo.png' }).end(),
                '/loop.png': () => response.writeHead(302, { Location: '/loop.png' }).end(),
                '/page.png': () =>
                    response.writeHead(200, { 'Content-Type': 'image/png' }).end('<html></html>'),
                '/large.png': () => response.end(Buffer.concat([png, Buffer.alloc(11 << 20)])),
            };
            (answers[url!] ?? (() => response.writeHead(404).end()))();
        },
    );
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    t.after(() => server.close());

    return {
        folder: join(folder, 'images'),
        visits,
        network: {
            ca: await readFile(cert),
            port: (server.address() as AddressInfo).port,
            find: async (host) => (host === 'inside.test' ? ['10.0.0.8'] : ['127.0.0.1']),
            allowed: (address) => address === '127.0.0.1',
        },
    };
}

test('only an address on the internet is public', () => {
    for (const address of ['8.8.8.8', '104.18.32.7', '2606:4700::1111']) {
        assert.equal(isPublic(address), true, address);
    }

    for (const address of [
        '0.0.0.0',
        '10.1.2.3',
        '100.64.0.1',
        '127.0.0.1',
        '169.254.169.254',
        '172.16.0.1',
        '192.0.0.1',
        '192.168.1.1',
        '198.18.0.1',
        '224.0.0.1',
        '255.255.255.255',
        '::',
        '::1',
        '::ffff:127.0.0.1',
        '::ffff:8.8.8.8',
        '64:ff9b::7f00:1',
        'fc00::1',
        'fd12::1',
        'fe80::1',
        'ff02::1',
        '2001:db8::1',
        '2002:7f00:1::',
        'localhost',
        '',
    ]) {
        assert.equal(isPublic(address), false, address);
    }
});

test('an image comes from the website one time, without data about the person', async (t) => {
    const { folder, network, visits } = await site(t);
    const logo = 'https://pictures.test/logo.png';
    const data = 'data:image/png;base64,' + png.toString('base64');
    assert.deepEqual(await webImages(folder, [logo, logo], network), { [logo]: data });
    assert.deepEqual(await webImages(folder, [logo], network), { [logo]: data });
    assert.equal(visits.length, 1);
    const { cookie, referer, authorization, 'user-agent': agent } = visits[0].headers;
    assert.deepEqual([cookie, referer, authorization], [undefined, undefined, undefined]);
    assert.equal(agent, 'Mozilla/5.0 (compatible; Penbend)');

    // Only this person can read what is on disk.
    assert.equal((await stat(folder)).mode & 0o777, 0o700);

    for (const file of await readdir(folder)) {
        assert.equal((await stat(join(folder, file))).mode & 0o777, 0o600);
    }

    const [image] = await storedWebImages(folder);
    assert.equal(image.address, logo);
    assert.deepEqual(await readFile(image.file), png);

    // The website can have a newer image after a week. The known one stays if it does not answer.
    const old = new Date(Date.now() - 8 * 86_400_000);
    await utimes(image.file, old, old);
    assert.deepEqual(await webImages(folder, [logo], network), { [logo]: data });
    assert.equal(visits.length, 2);
    await utimes(image.file, old, old);
    assert.deepEqual(await webImages(folder, [logo], { ...network, port: 1 }), { [logo]: data });
});

test('a redirect and an address with a query give an image too', async (t) => {
    const { folder, network } = await site(t);
    const addresses = [
        'https://pictures.test/moved.png',
        'https://pictures.test/api/?name=D+U&color=1',
    ];
    const images = await webImages(folder, addresses, network);

    for (const address of addresses) {
        assert.match(images[address] ?? '', /^data:image\/png;base64,/);
    }
});

test('no other address and no other file comes in', async (t) => {
    const { folder, network, visits } = await site(t);
    const refused = [
        'http://pictures.test/logo.png',
        'https://name:word@pictures.test/logo.png',
        'https://pictures.test:8443/logo.png',
        'https://inside.test/logo.png',
        'https://10.0.0.8/logo.png',
        'https://[::1]/logo.png',
        'file:///etc/passwd',
        'logo.png',
        '',
    ];
    const images = await webImages(folder, refused, network);
    assert.deepEqual(images, Object.fromEntries(refused.map((address) => [address, null])));
    assert.equal(visits.length, 0);

    for (const path of ['inside', 'plain', 'loop', 'page', 'large', 'none']) {
        const address = 'https://pictures.test/' + path + '.png';
        assert.deepEqual(await webImages(folder, [address], network), { [address]: null }, path);
    }

    assert.ok(visits.length < 14);
    assert.deepEqual(await storedWebImages(folder), []);

    // Without the exception of the test, this computer is not a website.
    const strict = { ...network, allowed: undefined };
    const logo = 'https://pictures.test/logo.png';
    assert.deepEqual(await webImages(folder, [logo], strict), { [logo]: null });
    await assert.rejects(
        webImages(
            folder,
            Array.from({ length: 101 }, (_, index) => 'https://a.test/' + index),
        ),
        /up to 100/,
    );
});

// The page of a signed-in person can name a photo of that person. That is not an asset.
test('only the images that the source files name are assets of a project', async (t) => {
    const folder = await mkdtemp(join(tmpdir(), 'penbend-named-'));
    t.after(() => rm(folder, { recursive: true, force: true }));
    const [store, root] = [join(folder, 'images'), join(folder, 'project')];
    const addresses = {
        template: 'https://pictures.test/brand/Main%20logo.png?a=1&b=2',
        script: 'https://pictures.test/script.png',
        styles: 'https://pictures.test/cover.png',
        data: 'https://pictures.test/data.png',
        longer: 'https://pictures.test/longer.png?size=2',
        photo: 'https://pictures.test/photo.png',
        packages: 'https://pictures.test/package.png',
    };

    for (const address of Object.values(addresses)) {
        const file = join(store, createHash('sha256').update(address).digest('hex'));
        await mkdir(store, { recursive: true });
        await writeFile(file + '.png', png);
        await writeFile(file + '.txt', address);
    }

    const files = {
        'web/Logo.vue':
            '<template><img src="https://pictures.test/brand/Main%20logo.png?a=1&amp;b=2"></template>',
        'web/config.ts': 'export const image = \'https://pictures.test/script.png\';',
        'web/site.css': '.cover { background: url(https://pictures.test/cover.png) }',
        'web/data.json': '{"image":"https:\\/\\/pictures.test\\/data.png"}',
        'web/other.ts': 'export const image = \'https://pictures.test/longer.png?size=20\';',
        'node_modules/kit/index.js': 'export const image = \'https://pictures.test/package.png\';',
    };

    for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(root, path)), { recursive: true });
        await writeFile(join(root, path), text);
    }

    const images = await namedWebImages(store, root);
    assert.deepEqual(
        images.map(({ address }) => address).toSorted(),
        [addresses.template, addresses.script, addresses.styles, addresses.data].toSorted(),
    );
    assert.equal(
        images.find(({ address }) => address === addresses.template)?.path,
        'Main logo.png',
    );
    assert.match(images[0].file, /^[a-f0-9]{64}\.png$/);
});
