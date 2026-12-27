import type { Locator, Page } from 'playwright-core';

// Remember which previews left a part empty, or have no real value for it. Each preview reports
// its own lists.
export async function watchPreviews(tab: Page): Promise<void> {
    await tab.addInitScript(() => {
        if (window !== window.top) {
            return;
        }

        const parts = new Map<MessageEventSource | null, string[]>();
        const imitated = new Map<MessageEventSource | null, string[]>();

        function all(lists: typeof parts): string {
            return JSON.stringify([...new Set(Array.from(lists.values()).flat())]);
        }

        window.addEventListener('message', ({ data, source }) => {
            if (Array.isArray(data?.imitated)) {
                imitated.set(source, data.imitated.map(String));
                document.documentElement.dataset.imitatedParts = all(imitated);
            }

            if (Array.isArray(data?.failures)) {
                parts.set(source, data.failures.map(String));
                document.documentElement.dataset.emptyParts = all(parts);
            }
        });
    });
}

// Wait until the previews are complete, and say what is missing in them. An application can ask
// for more of its pages, which needs one more build.
export async function finishPreviews(tab: Page): Promise<string[]> {
    await tab
        .locator('[data-layer] iframe[data-pending]')
        .first()
        .waitFor({ state: 'detached', timeout: 16000 })
        .catch(() => {});
    await tab.waitForTimeout(300);
    const [reasons, imitated] = await Promise.all(
        ['data-empty-parts', 'data-imitated-parts'].map(async (name): Promise<string[]> =>
            JSON.parse((await tab.locator('html').getAttribute(name)) ?? '[]'),
        ),
    );

    return [
        ...reasons.map((reason) => 'A part of a component is empty: ' + reason),
        ...(imitated.length
            ? ['The preview does not have these parts, so they do nothing: ' + imitated.join(', ')]
            : []),
    ];
}

interface Area {
    x: number;
    y: number;
    w: number;
    h: number;
}

// Show only this area of the canvas. The first element in the view holds the layers. The editor and
// the viewer place that element again when the window changes, so an inline style does not stay.
export async function placeArea(view: Locator, area: Area): Promise<void> {
    await view.evaluate((container, { x, y, w, h }) => {
        const rule =
            document.querySelector('style[data-picture]') ??
            document.head.appendChild(document.createElement('style'));
        rule.setAttribute('data-picture', '');
        container.setAttribute('data-picture-area', '');
        rule.textContent =
            `[data-picture-area] { width: ${w}px !important; height: ${h}px !important; }` +
            `[data-picture-area] > :first-child { transform: translate(${-x}px, ${-y}px) !important; }`;
    }, area);
}

// The saved size of a layer that follows its content is an estimate. Measure the layers, and make
// the picture as large as they are.
export async function fitArea(tab: Page, view: Locator, saved: Area): Promise<Area> {
    const area = await view.evaluate((container, saved) => {
        const origin = container.getBoundingClientRect();
        const boxes = Array.from(container.querySelectorAll('[data-layer]'), (layer) =>
            layer.getBoundingClientRect(),
        ).filter((box) => box.width && box.height);
        const left = Math.min(...boxes.map((box) => box.left)) - origin.left;
        const top = Math.min(...boxes.map((box) => box.top)) - origin.top;

        return {
            x: Math.floor(saved.x + left),
            y: Math.floor(saved.y + top),
            w: Math.ceil(Math.max(...boxes.map((box) => box.right)) - origin.left - left),
            h: Math.ceil(Math.max(...boxes.map((box) => box.bottom)) - origin.top - top),
        };
    }, saved);

    if (! [area.w, area.h].every((size) => size >= 1 && size <= 7200)) {
        return saved;
    }

    const size = tab.viewportSize()!;
    await tab.setViewportSize({
        width: Math.max(size.width, area.w + 120),
        height: Math.max(size.height, area.h + 200),
    });
    await placeArea(view, area);

    return area;
}
