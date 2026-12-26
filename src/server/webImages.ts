import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { type IncomingMessage } from 'node:http';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import { imageLimit, type ImageType, imageTypes } from '../core/images.ts';
import { addressesIn, webImageName } from '../core/webAddresses.ts';
import { projectFiles } from '../frameworks/shared/files.ts';
import { typeOf } from './images.ts';

// A preview has no network, so this downloads the images of other websites for it. The address can
// come from the code of somebody else, so it must never lead to this computer or its network.
export interface Network {
    find?: (host: string) => Promise<string[]>;
    allowed?: (address: string) => boolean;
    port?: number;
    ca?: Buffer;
}

export interface WebImage {
    address: string;
    file: string;
    type: ImageType;
}

// All projects of a person share these images.
export function webImageFolder(home = homedir()): string {
    return join(home, '.penbend', 'web-images');
}

const largestQuestion = 100;
const sourceFile = /\.(?:vue|[cm]?[jt]sx?|css|scss|sass|less|html|json)$/;
const largestSource = 1024 * 1024;
const largestStore = 500;
const largestSize = 200 * 1024 * 1024;
const longestWait = 10_000;
const longestAge = 7 * 86_400_000;
const agent = 'Mozilla/5.0 (compatible; Penbend)';

const blocked = new BlockList();

for (const [address, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 3],
] as const) {
    blocked.addSubnet(address, prefix, 'ipv4');
}

for (const [address, prefix] of [
    ['2001::', 23],
    ['2001:db8::', 32],
    ['2002::', 16],
    ['3fff::', 20],
] as const) {
    blocked.addSubnet(address, prefix, 'ipv6');
}

const websites = new BlockList();
websites.addSubnet('2000::', 3, 'ipv6');

export function isPublic(address: string): boolean {
    const family = isIP(address);

    if (family === 4) {
        return ! blocked.check(address, 'ipv4');
    }

    return family === 6 && websites.check(address, 'ipv6') && ! blocked.check(address, 'ipv6');
}

async function findHost(host: string): Promise<string[]> {
    return (await lookup(host, { all: true })).map(({ address }) => address);
}

async function readBody(response: IncomingMessage): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let size = 0;

    for await (const chunk of response) {
        size += chunk.length;

        if (size > imageLimit) {
            throw new Error('Use an image up to 10 MB.');
        }

        chunks.push(chunk);
    }

    return Buffer.concat(chunks);
}

async function download(address: string, network: Network): Promise<Buffer> {
    const { find = findHost, allowed = isPublic, port, ca } = network;
    const signal = AbortSignal.timeout(longestWait);
    let url = new URL(address);

    for (let step = 0; step < 5; step++) {
        const { protocol, hostname, username, password } = url;

        if (protocol !== 'https:' || username || password || url.port) {
            throw new Error('Use a public https address.');
        }

        const host = hostname.replace(/^\[|\]$/g, '');
        const places = isIP(host) ? [host] : await find(host);

        if (! places.length || ! places.every(allowed)) {
            throw new Error('Use a public https address.');
        }

        const response = await new Promise<IncomingMessage>((done, fail) => {
            const connection = request(
                url,
                {
                    signal,
                    port: port ?? 443,
                    ca,
                    agent: false,
                    headers: { Accept: 'image/*', 'User-Agent': agent },
                    // Connect to the address that was checked. The name can lead to another one now.
                    lookup: (_, options, use) => {
                        const answers = places.map((place) => ({
                            address: place,
                            family: isIP(place),
                        }));

                        return options.all
                            ? use(null, answers)
                            : use(null, answers[0].address, answers[0].family);
                    },
                },
                done,
            );
            connection.on('error', fail);
            connection.end();
        });
        const { statusCode = 0, headers } = response;

        if (statusCode >= 300 && statusCode < 400 && headers.location) {
            response.destroy();
            url = new URL(headers.location, url);
        } else if (statusCode === 200) {
            return readBody(response);
        } else {
            response.destroy();
            throw new Error('The website has no image at this address.');
        }
    }

    throw new Error('The website sends this address to too many other addresses.');
}

function nameOf(address: string): string {
    return createHash('sha256').update(address).digest('hex');
}

// Another process can read the folder at the same moment, so a file is complete or not there.
async function writeWhole(file: string, data: Buffer | string): Promise<void> {
    const temporary = file + '.' + randomUUID() + '.tmp';
    await writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
}

// The images on disk, the newest first. Each image has a text file with its address.
export async function storedWebImages(folder: string): Promise<WebImage[]> {
    const names = (await readdir(folder).catch(() => [])).filter((name) =>
        /^[a-f0-9]{64}\.\w+$/.test(name),
    );
    const images = await Promise.all(
        names
            .filter((name) => ! name.endsWith('.txt'))
            .map(async (name) => {
                const [key, type] = name.split('.');
                const file = join(folder, name);

                try {
                    return {
                        address: await readFile(join(folder, key + '.txt'), 'utf8'),
                        file,
                        type: type as ImageType,
                        time: (await stat(file)).mtimeMs,
                    };
                } catch {
                    // Another process removes this image.
                }
            }),
    );

    return images
        .filter((image) => image !== undefined)
        .sort((first, second) => second.time - first.time)
        .map(({ address, file, type }) => ({ address, file, type }));
}

export async function webImageFile(folder: string, name: string): Promise<string | undefined> {
    const match = /^([a-f0-9]{64})\.(\w+)$/.exec(name);

    if (! match || ! Object.hasOwn(imageTypes, match[2])) {
        return;
    }

    const file = join(folder, name);

    return (await stat(file).catch(() => undefined))?.isFile() ? file : undefined;
}

async function removeOld(folder: string): Promise<void> {
    let size = 0;

    for (const [index, { file }] of (await storedWebImages(folder)).entries()) {
        size += (await stat(file)).size;

        if (index >= largestStore || size > largestSize) {
            await rm(file, { force: true });
            await rm(file.replace(/\w+$/, 'txt'), { force: true });
        }
    }
}

// Find the images that the source files of a project name. The store can have images of others.
export async function namedWebImages(
    folder: string,
    root: string,
): Promise<{ path: string; address: string; file: string }[]> {
    const missing = new Map((await storedWebImages(folder)).map((image) => [image.address, image]));
    const named: { path: string; address: string; file: string }[] = [];
    const files = missing.size ? (await projectFiles(root)).values() : [];

    async function work(): Promise<void> {
        for (const path of files) {
            if (! missing.size) {
                return;
            }

            if (! sourceFile.test(path)) {
                continue;
            }

            const file = join(root, path);
            const { size } = await stat(file);
            const source = size < largestSource && (await readFile(file, 'utf8'));

            if (! source || ! /https:|url\(/.test(source)) {
                continue;
            }

            for (const address of addressesIn(source)) {
                const image = missing.get(address);

                if (image) {
                    missing.delete(address);
                    named.push({
                        path: webImageName(address, image.type),
                        address,
                        file: basename(image.file),
                    });
                }
            }
        }
    }

    await Promise.all(Array.from({ length: 16 }, work));

    return named.sort((first, second) => first.address.localeCompare(second.address));
}

function dataOf(type: ImageType, bytes: Buffer): string {
    return 'data:' + imageTypes[type] + ';base64,' + bytes.toString('base64');
}

// Give the data of each image, or null when there is none.
export async function webImages(
    folder: string,
    addresses: string[],
    network: Network = {},
): Promise<Record<string, string | null>> {
    if (addresses.length > largestQuestion) {
        throw new Error('Ask for up to 100 images at once.');
    }

    await mkdir(folder, { recursive: true, mode: 0o700 });
    const known = new Map((await storedWebImages(folder)).map((image) => [image.address, image]));
    const images: Record<string, string | null> = {};
    const queue = new Set(addresses).values();
    let added = false;

    async function read(address: string): Promise<string | null> {
        const image = known.get(address);

        if (image && Date.now() - (await stat(image.file)).mtimeMs < longestAge) {
            return dataOf(image.type, await readFile(image.file));
        }

        try {
            const bytes = await download(address, network);
            const type = typeOf(bytes);

            if (! type) {
                throw new Error('The website has no image at this address.');
            }

            const file = join(folder, nameOf(address));
            await writeWhole(file + '.txt', address);
            await writeWhole(file + '.' + type, bytes);

            if (image && image.type !== type) {
                await rm(image.file, { force: true });
            }

            added = true;

            return dataOf(type, bytes);
        } catch {
            if (! image) {
                return null;
            }

            // Keep the known image, and ask again after some time.
            const now = new Date();
            await utimes(image.file, now, now);

            return dataOf(image.type, await readFile(image.file));
        }
    }

    async function work(): Promise<void> {
        for (const address of queue) {
            images[address] = await read(address).catch(() => null);
        }
    }

    await Promise.all(Array.from({ length: 6 }, work));

    if (added) {
        await removeOld(folder).catch(() => {});
    }

    return images;
}
