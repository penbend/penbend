import type { Page } from 'playwright-core';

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
