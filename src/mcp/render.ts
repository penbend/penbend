import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { validImage } from '../core/images.ts';
import { blockedLayer, bounds, type Page } from '../core/model.ts';
import { type AppInput, forApp } from '../frameworks/shared/apps.ts';
import { renderShared } from '../frameworks/shared/vite.ts';
import { frame } from '../server/frame.ts';
import { readImage } from '../server/images.ts';
import { webImageFolder, webImages } from '../server/webImages.ts';
import { check, getLayer } from './canvas.ts';
import { finishPreviews, fitArea, placeArea, watchPreviews } from './previews.ts';
import { catalog, type Connection } from './project.ts';

interface RenderedLayer {
    id: string;
    css: Record<string, string>;
    x: number;
    y: number;
    w: number;
    h: number;
}

type RenderResult = { warnings: string[] } & (
    { styles: RenderedLayer[]; png?: never } | { png: string; styles?: never }
);

export async function render(
    page: Page,
    currentInput: { scale?: number; ids?: string[]; id?: string },
    projects: Connection[] = [],
    images?: string,
): Promise<RenderResult> {
    const require = createRequire(import.meta.url);
    let chromium;

    try {
        chromium = require(process.env.PLAYWRIGHT_CORE || 'playwright-core').chromium;
    } catch {
        throw new Error('Set PLAYWRIGHT_CORE and CHROMIUM_PATH for Chromium rendering.');
    }

    const root = fileURLToPath(new URL('../../dist', import.meta.url));
    const html = readFileSync(root + '/index.html', 'utf8');
    const file = {
        path: 'Preview.penbend',
        document: { active: 'playground', canvases: [{ id: 'playground', name: 'Preview', page }] },
    };
    let region = bounds(page);
    check(
        page.nodes.length &&
            region.w <= 7200 &&
            region.h <= 7200 &&
            region.w * region.h * (currentInput.scale ?? 1) ** 2 < 32_000_000,
        'Use a nonempty canvas under 7200 px per side and 32 megapixels.',
    );
    const visible = page.nodes.filter((layer) => ! blockedLayer(page, layer.id, true));
    const instances = visible.filter((layer) => layer.source);
    const used = new Set(instances.map((layer) => layer.source?.vite));
    // A canvas can have components of more projects.
    const known = await Promise.all(
        projects.filter(({ id }) => used.has(id) || (! id && used.size)).map(catalog),
    );
    const locals = new Map(known.map((local) => [local.project.id, local]));

    for (const { project } of known) {
        project.images = images;
    }

    const warnings = new Set<string>();
    const downloads: Promise<unknown>[] = [];
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        headless: true,
        args: [
            '--disable-gpu',
            ...(process.env.CHROMIUM_SINGLE_PROCESS ? ['--single-process'] : []),
        ],
    });

    try {
        const tab = await browser.newPage({
            viewport: {
                width: Math.max(800, Math.ceil(region.w) + 120),
                height: Math.max(600, Math.ceil(region.h) + 200),
            },
            deviceScaleFactor: currentInput.scale ?? 1,
            serviceWorkers: 'block',
        });
        tab.setDefaultTimeout(8000);
        await watchPreviews(tab);
        // The offline viewer gets only this canvas. No user cookies, HTTP server or real network requests.
        await tab.route(
            '**/*',
            async (route: {
                request(): {
                    url(): string;
                    postDataJSON(): {
                        id: string;
                        path: string;
                        structure: Parameters<typeof renderShared>[2];
                        shared: Parameters<typeof renderShared>[3];
                        pages: Parameters<typeof renderShared>[4];
                        app: AppInput | undefined;
                        addresses: string[];
                    };
                };
                abort(): Promise<void>;
                fulfill(response: {
                    json?: unknown;
                    status?: number;
                    path?: string;
                    body?: string | Buffer;
                    contentType?: string;
                    headers?: Record<string, string>;
                }): Promise<void>;
            }) => {
                const currentRequest = route.request();
                const url = new URL(currentRequest.url());
                const path = url.pathname;

                if (url.origin !== 'https://penbend.invalid') {
                    return route.abort();
                }

                try {
                    if (url.searchParams.has('penbend-frame')) {
                        return route.fulfill(frame);
                    }

                    if (path === '/') {
                        return route.fulfill({ contentType: 'text/html', body: html });
                    }

                    if (/^\/(?:assets|photos)\/[\w.-]+\.(?:js|css|svg|woff2?)$/.test(path)) {
                        return route.fulfill({ path: root + path });
                    }

                    const image = path.replace(/^\/images\//, '');

                    if (images && validImage(image)) {
                        return route.fulfill(await readImage(join(images, image)));
                    }

                    // The images that a page names come from this process, not from the browser.
                    if (path === '/local/web-images') {
                        const { addresses } = currentRequest.postDataJSON();
                        const download = webImages(webImageFolder(), addresses);
                        downloads.push(download);

                        return route.fulfill({ json: { images: await download } });
                    }

                    if (path === '/local/info') {
                        const list = known.map(({ project: { id, name } }) => ({ id, name }));

                        return route.fulfill({ json: { root: 'Preview', projects: list } });
                    }

                    if (path === '/local/open') {
                        return route.fulfill({ json: file });
                    }

                    const wanted =
                        url.searchParams.get('id') ??
                        (path === '/vite-preview' ? currentRequest.postDataJSON().id : undefined);
                    const local = wanted ? locals.get(wanted) : known[0];

                    if (path === '/vite-project' && local) {
                        return route.fulfill({ json: { ...local.index, writable: false } });
                    }

                    if (path === '/vite-preview' && local) {
                        const input = currentRequest.postDataJSON();
                        check(
                            local.index.entries.some(
                                (entry) =>
                                    entry.type !== 'css' &&
                                    entry.path === local.project.name + '/' + input.path,
                            ),
                            'Missing component.',
                        );
                        const preview = await renderShared(
                            await forApp(local.project, input.app),
                            input.path,
                            input.structure,
                            input.shared,
                            input.pages,
                        );

                        return route.fulfill({ json: { ...preview, writable: false } });
                    }

                    return route.fulfill({
                        status: 404,
                        json: { error: 'No matching source connection.' },
                    });
                } catch {
                    warnings.add('A component could not be rendered.');
                    await route
                        .fulfill({ status: 422, json: { error: 'Preview failed.' } })
                        .catch(() => {});
                }
            },
        );
        await tab.goto('https://penbend.invalid/#file=Preview.penbend');
        const world = tab.locator('.free-canvas .world').first();
        await world.waitFor({ state: 'attached' });
        await world.evaluate((element: HTMLElement) => {
            const container = document.createElement('div');
            container.style.cssText =
                'position:fixed;inset:0;overflow:hidden;background:white;z-index:9999';
            container.className = 'free-canvas';
            document.body.append(container);
            container.append(element);
            element.querySelectorAll('.board-name').forEach((node) => node.remove());
        });
        const view = tab.locator('body > .free-canvas');
        await placeArea(view, region);

        if (instances.length) {
            const expected = instances.filter(
                ({ source }) => source?.sample || (source?.vite && locals.has(source.vite)),
            );

            if (expected.length) {
                await tab
                    .waitForFunction(
                        (count: number) =>
                            document.querySelectorAll('[data-layer] iframe').length >= count,
                        expected.length,
                        { timeout: 16000 },
                    )
                    .catch(() => {});
            }

            if ((await tab.locator('[data-layer] iframe').count()) < instances.length) {
                warnings.add(
                    'Unconnected component previews are shown as placeholders. Use a project connection for local Vite.',
                );
            }

            for (const warning of await finishPreviews(tab)) {
                warnings.add(warning);
            }

            if (downloads.length) {
                await Promise.allSettled(downloads);
                await tab.waitForTimeout(200);
            }
        }

        region = await fitArea(tab, view, region);

        function layer(id: string): ReturnType<typeof view.locator> {
            getLayer(page, id);
            check(/^[\w-]+$/.test(id) && ! blockedLayer(page, id, true), 'Choose a visible layer.');

            return view.locator('[data-layer="' + id + '"]').first();
        }

        if (currentInput.ids) {
            const base = await view.boundingBox();
            const styles = [];

            for (const id of currentInput.ids) {
                const info = await layer(id).evaluate((element: HTMLElement) => {
                    const style = getComputedStyle(element);
                    const bounds = element.getBoundingClientRect();
                    const keys = [
                        'display',
                        'position',
                        'backgroundColor',
                        'color',
                        'border',
                        'borderRadius',
                        'padding',
                        'gap',
                        'flexDirection',
                        'alignItems',
                        'justifyContent',
                        'gridTemplateColumns',
                        'fontFamily',
                        'fontSize',
                        'fontWeight',
                        'lineHeight',
                        'letterSpacing',
                        'opacity',
                        'overflow',
                    ];

                    return {
                        css: Object.fromEntries(keys.map((key) => [key, Reflect.get(style, key)])),
                        x: bounds.x,
                        y: bounds.y,
                        w: bounds.width,
                        h: bounds.height,
                    };
                });
                styles.push({
                    ...info,
                    id,
                    x: info.x - base.x + region.x,
                    y: info.y - base.y + region.y,
                });
            }

            return { styles, warnings: [...warnings] };
        }

        const image = await (currentInput.id ? layer(currentInput.id) : view).screenshot({
            type: 'png',
            animations: 'disabled',
        });

        return { png: image.toString('base64'), warnings: [...warnings] };
    } finally {
        await browser.close();
    }
}
