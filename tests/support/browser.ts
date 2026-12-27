import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after } from 'node:test';

import {
    type Browser,
    type BrowserContext,
    type BrowserContextOptions,
    chromium,
    type Locator,
    type Page,
} from 'playwright-core';

import type { TestContext } from 'node:test';

interface FrameField {
    key: string;
    initial?: unknown;
    options?: string[];
}

interface FrameSite {
    id: string;
    label: string;
    w: number;
    h: number;
    style: Record<string, string>;
    fields?: FrameField[];
    texts: { key: string; value: string }[];
}

// What the frame of a preview tells the page around it.
export interface FrameMessage {
    action?: string;
    value?: string;
    error?: string;
    fields?: FrameField[];
    sites?: FrameSite[];
    slotHits?: { value: string }[];
    slotBoxes?: { w: number }[];
    media?: Record<string, boolean>;
    measured?: boolean;
    h?: number;
    componentHeight?: number;
    compared?: boolean;
}

export interface FrameRequest {
    name: string;
    answered: boolean;
}

interface Look {
    rows: number;
    placeholders: number;
    pages: number[];
}

declare global {
    // Values that a test keeps on its page between two steps.
    interface Window {
        messages: FrameMessage[];
        failure?: string;
        failures: string[];
        problem?: string;
        requests?: FrameRequest[];
        mounted?: FrameSite[];
        start: number;
        fewest: number;
        placeholders: number;
        covered?: boolean;
        look: () => Look;
        opened: Look;
        pages: Set<Element>;
        originalButton: Element;
        pauseMeasurements?: boolean;
    }
}

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

type TestBrowser = Pick<Browser, 'newPage' | 'newContext'>;

const browsers = new Map<string, Promise<Browser>>();

after(async () => {
    for (const browser of browsers.values()) {
        await (await browser).close();
    }
});

// CHROMIUM_PATH selects another Chromium than the one that Playwright installs.
function launchBrowser(args: string[]): Promise<Browser> {
    const single = process.env.CHROMIUM_SINGLE_PROCESS ? ['--single-process', '--disable-gpu'] : [];

    return chromium.launch({
        executablePath: process.env.CHROMIUM_PATH,
        args: [...args, ...single],
    });
}

interface Frame {
    retryWithProgressAndTimeouts: (progress: unknown, pauses: number[], action: unknown) => unknown;
    retryWithProgressAndBackoff: (progress: unknown, action: unknown) => unknown;
}

let isFast = false;

// Playwright looks for an element only twice each second after the first moments. The tests wait
// for many previews, so look more often. Another version of Playwright can keep its own pauses.
function lookOften(page: Page): void {
    const { _connection: connection } = page as unknown as {
        _connection?: { toImpl?: (value: unknown) => { mainFrame?: () => Frame } | undefined };
    };
    const frame = isFast ? undefined : connection?.toImpl?.(page)?.mainFrame?.();
    const shared: Partial<Frame> = frame ? Object.getPrototypeOf(frame) : {};

    if (shared.retryWithProgressAndBackoff && shared.retryWithProgressAndTimeouts) {
        isFast = true;
        shared.retryWithProgressAndBackoff = function (this: Frame, progress, action) {
            return this.retryWithProgressAndTimeouts(progress, [20, 30, 50], action);
        };
    }
}

// The editor looks for changed files each 1.5 seconds. A test does not have to wait for that.
function checkOften(): void {
    if (window !== window.top) {
        return;
    }

    new MutationObserver((_, observer) => {
        const setting = document.querySelector('meta[name=penbend-source-refresh]');

        if (setting) {
            setting.setAttribute('content', '250');
            observer.disconnect();
        }
    }).observe(document, { childList: true, subtree: true });
}

// What a person would see at the moment of the failure.
async function showPages(context: BrowserContext, name: string): Promise<void> {
    for (const page of context.pages()) {
        const text = await page.locator('body').innerText({ timeout: 2000 });
        console.log(text.slice(-900));

        if (process.env.SHOTS) {
            const file = 'failed-' + name.replace(/\W+/g, '-').slice(0, 60) + '.png';
            await page.screenshot({ path: join(process.env.SHOTS, file) });
        }
    }
}

// The tests of one file share a browser. Each page has a context of its own, so no test sees the
// storage of another one.
export async function openBrowser(t: TestContext, args: string[] = []): Promise<TestBrowser> {
    const key = args.join(' ');
    const starting = browsers.get(key) ?? launchBrowser(args);
    browsers.set(key, starting);
    const browser = await starting;
    const contexts: BrowserContext[] = [];
    t.after(async () => {
        for (const context of contexts) {
            if (failed(t)) {
                await showPages(context, t.name).catch(() => undefined);
            }

            await context.close();
        }
    });

    async function newContext(options?: BrowserContextOptions): Promise<BrowserContext> {
        // The animations of the editor need much time, and few tests look at them.
        const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
        contexts.push(context);
        // A machine of GitHub can need many seconds for the first build of a file.
        context.setDefaultTimeout(20_000);
        await context.addInitScript(checkOften);

        return context;
    }

    return {
        newContext,
        async newPage(options) {
            const page = await (await newContext(options)).newPage();
            lookOften(page);

            return page;
        },
    };
}

interface Gate {
    opened: Promise<void>;
    open: () => void;
}

// Keep a request waiting until the test opens the gate.
export function createGate(): Gate {
    let finish: () => void;
    const opened = new Promise<void>((resolve) => {
        finish = resolve;
    });

    return { opened, open: () => finish() };
}

// The installed types do not have this property of the test context yet.
export function failed(t: TestContext): boolean {
    return ! (t as TestContext & { passed: boolean }).passed;
}

export async function boxOf(target: Locator): Promise<Box> {
    const box = await target.boundingBox();
    assert.ok(box, 'The element is not visible');

    return box;
}

// Repeat a check until it passes. The last error shows after the time limit. A new build replaces
// the frame of a preview, so a check in the old frame can fail.
export async function eventually(check: () => Promise<void>): Promise<void> {
    const end = Date.now() + 12000;

    for (;;) {
        try {
            return await check();
        } catch (error) {
            if (Date.now() > end) {
                throw error;
            }

            await new Promise((done) => setTimeout(done, 100));
        }
    }
}
