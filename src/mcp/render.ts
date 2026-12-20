import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { blockedLayer, bounds, type Page } from '../core/model.ts';
import { renderShared } from '../frameworks/shared/vite.ts';
import { check, getLayer } from './canvas.ts';
import { catalog, type Connection } from './project.ts';

export async function render(page: Page, a: { scale?: number; ids?: string[]; id?: string }, connection?: Connection) {
    const require = createRequire(import.meta.url);
    let chromium;
    try {
        chromium = require(process.env.PLAYWRIGHT_CORE || 'playwright-core').chromium;
    } catch {
        throw Error('Set PLAYWRIGHT_CORE and CHROMIUM_PATH for Chromium rendering.');
    }
    const root = fileURLToPath(new URL('../../dist', import.meta.url));
    const html = readFileSync(root + '/index.html', 'utf8');
    const file = {
        path: 'Preview.penbend',
        document: { active: 'playground', canvases: [{ id: 'playground', name: 'Preview', page }] },
    };
    const region = bounds(page);
    check(
        page.nodes.length &&
            region.w <= 7200 &&
            region.h <= 7200 &&
            region.w * region.h * (a.scale ?? 1) ** 2 < 32_000_000,
        'Use a nonempty canvas under 7200 px per side and 32 megapixels.',
    );
    const visible = page.nodes.filter((n) => ! blockedLayer(page, n.id, true));
    const instances = visible.filter((n) => n.source);
    const local =
        connection && instances.some((n) => n.source?.vite) ? await catalog(connection) : undefined;
    const warnings = new Set<string>();
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH || undefined,
        headless: true,
        args: ['--disable-gpu', ...(process.env.CHROMIUM_SINGLE_PROCESS ? ['--single-process'] : [])],
    });
    try {
        const tab = await browser.newPage({
            viewport: {
                width: Math.max(800, Math.ceil(region.w) + 120),
                height: Math.max(600, Math.ceil(region.h) + 200),
            },
            deviceScaleFactor: a.scale ?? 1,
            serviceWorkers: 'block',
        });
        tab.setDefaultTimeout(8000);
        // The offline viewer gets only this canvas. No user cookies, HTTP server or real network requests.
        await tab.route('**/*', async (route: {
            request():{url():string;postDataJSON():{id:string;path:string;structure:Parameters<typeof renderShared>[2];shared:Parameters<typeof renderShared>[3]}};
            abort():Promise<void>;
            fulfill(response:{json?:unknown;status?:number;path?:string;body?:string;contentType?:string}):Promise<void>;
        }) => {
            const req = route.request(),
                url = new URL(req.url()),
                path = url.pathname;
            if (url.origin !== 'https://penbend.invalid') return route.abort();
            try {
                if (path === '/') return route.fulfill({ contentType: 'text/html', body: html });
                if (/^\/(?:assets|photos)\/[\w.-]+\.(?:js|css|svg|woff2?)$/.test(path))
                    return route.fulfill({ path: root + path });
                if (path === '/local/info') return route.fulfill({ json: { root: 'Preview', projects: [] } });
                if (path === '/local/open') return route.fulfill({ json: file });
                if (path === '/vite-project' && local)
                    return route.fulfill({ json: { ...local.index, writable: false } });
                if (path === '/vite-preview' && local) {
                    const input = req.postDataJSON();
                    check(
                        input.id === local.project.id &&
                            local.index.entries.some(
                                (f) =>
                                    f.type !== 'css' && f.path === local.project.name + '/' + input.path,
                            ),
                        'Missing component.',
                    );
                    const preview = await renderShared(
                        local.project,
                        input.path,
                        input.structure,
                        input.shared,
                    );
                    return route.fulfill({ json: { ...preview, writable: false } });
                }
                return route.fulfill({ status: 404, json: { error: 'No matching source connection.' } });
            } catch {
                warnings.add('A component could not be rendered.');
                await route.fulfill({ status: 422, json: { error: 'Preview failed.' } }).catch(() => {});
            }
        });
        await tab.goto('https://penbend.invalid/#file=Preview.penbend');
        const world = tab.locator('.free-canvas .world').first();
        await world.waitFor({ state: 'attached' });
        await world.evaluate((el: HTMLElement, box: ReturnType<typeof bounds>) => {
            const container = document.createElement('div');
            container.style.cssText = 'position:fixed;inset:0;overflow:hidden;background:white;z-index:9999';
            container.style.width = box.w + 'px';
            container.style.height = box.h + 'px';
            container.className = 'free-canvas';
            document.body.append(container);
            container.append(el);
            el.style.setProperty('transform', 'translate(' + - box.x + 'px,' + - box.y + 'px)', 'important');
            el.querySelectorAll('.board-name').forEach(node => node.remove());
        }, region);
        const frame = tab.locator('body > .free-canvas');
        if (instances.length) {
            const expected = instances.filter(
                (n) => n.source?.sample || (local && n.source?.vite === local.index.id),
            );
            if (expected.length)
                await tab
                    .waitForFunction(
                        (count: number) =>
                            document.querySelectorAll('[data-layer] iframe').length >= count,
                        expected.length,
                        { timeout: 16000 },
                    )
                    .catch(() => {});
            if ((await tab.locator('[data-layer] iframe').count()) < instances.length)
                warnings.add(
                    'Unconnected component previews are shown as placeholders. Use a project connection for local Vite.',
                );
            await tab.waitForTimeout(300);
        }
        const layer = (id: string) => {
            getLayer(page, id);
            check(/^[\w-]+$/.test(id) && ! blockedLayer(page, id, true), 'Choose a visible layer.');
            return frame.locator('[data-layer="' + id + '"]').first();
        };
        if (a.ids) {
            const base = await frame.boundingBox();
            const styles = [];
            for (const id of a.ids) {
                const info = await layer(id).evaluate((el: HTMLElement) => {
                    const style = getComputedStyle(el),
                        b = el.getBoundingClientRect();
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
                        css: Object.fromEntries(keys.map((k) => [k, Reflect.get(style,k)])),
                        x: b.x,
                        y: b.y,
                        w: b.width,
                        h: b.height,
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
        const image = await (a.id ? layer(a.id) : frame).screenshot({
            type: 'png',
            animations: 'disabled',
        });
        return { png: image.toString('base64'), warnings: [...warnings] };
    } finally {
        await browser.close();
    }
}
