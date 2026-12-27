import assert from 'node:assert/strict';

import { type Browser, chromium, type Locator } from 'playwright-core';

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

// CHROMIUM_PATH selects another Chromium than the one that Playwright installs.
export async function openBrowser(t: TestContext, args: string[] = []): Promise<Browser> {
    const single = process.env.CHROMIUM_SINGLE_PROCESS ? ['--single-process', '--disable-gpu'] : [];
    const browser = await chromium.launch({
        executablePath: process.env.CHROMIUM_PATH,
        args: [...args, ...single],
    });
    t.after(() => browser.close());

    return browser;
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
