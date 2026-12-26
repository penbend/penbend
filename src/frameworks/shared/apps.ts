import { basename, dirname, isAbsolute, posix, relative, resolve } from 'node:path';

import { loadConfig } from './config.ts';
import { fileAt, importedStyle, optionalFile, type Project } from './project.ts';
import { canPreview } from './scan.ts';
import { startSource } from './start.ts';

import type { App } from '../../core/apps.ts';

const script = /\.[cm]?[jt]sx?$/;

function inProject(path: string): boolean {
    return canPreview(path.replace(/\.\w+$/, '.js'));
}

interface InputFile {
    path: string;
    html?: string;
}

// A TypeScript file can have the name of the JavaScript file that it becomes.
async function writtenAs(root: string, path: string): Promise<string> {
    const source = path.replace(/\.([cm]?)js(x?)$/, '.$1ts$2');
    const isWritten = source === path || (await optionalFile(root, path)) !== undefined;

    return isWritten || (await optionalFile(root, source)) === undefined ? path : source;
}

// Vite knows the start files after the plugins of the project changed its configuration.
async function inputFiles(project: Project): Promise<InputFile[]> {
    const { resolveConfig } = await import('vite');
    const mode = 'development';
    const { config } = await loadConfig(project, mode);
    const { build } = await resolveConfig(
        { ...config, configFile: false, root: project.root, mode, logLevel: 'silent' },
        'build',
        mode,
    );
    const input = build.rolldownOptions?.input ?? build.rollupOptions?.input ?? [];
    const names = typeof input === 'string' ? [input] : Object.values(input);
    const files = await Promise.all(
        names.map(async (file): Promise<InputFile | undefined> => {
            const path =
                typeof file === 'string' &&
                (await writtenAs(
                    project.root,
                    relative(project.root, resolve(project.root, file)),
                ));

            if (! path || path.startsWith('..') || isAbsolute(path)) {
                return;
            }

            const text = await optionalFile(project.root, path);

            if (text === undefined || ! path.endsWith('.html')) {
                return text === undefined ? undefined : { path };
            }

            const start = startSource(text, posix.dirname(path));

            return start === undefined ? undefined : { path: start, html: path };
        }),
    );

    return [...new Map(files.flatMap((file) => (file ? [[file.path, file]] : []))).values()];
}

function commonEnd(first: string, second: string): number {
    const [left, right] = [first, second].map((path) =>
        path
            .replace(/\.\w+$/, '')
            .split('/')
            .reverse(),
    );
    const end = left.findIndex((part, index) => part !== right[index]);

    return end < 0 ? left.length : end;
}

// A stylesheet belongs to the start file with the most similar place, such as css/shop/index.css
// and ts/shop/index.ts. Two places that are equally similar give no answer.
function similarStyle(start: string, styles: string[]): string | undefined {
    if (styles.length === 1) {
        return styles[0];
    }

    const [best, next] = styles
        .map((path) => ({ path, score: commonEnd(start, path) }))
        .sort((first, second) => second.score - first.score);

    return best && best.score > next.score ? best.path : undefined;
}

function nameOf(start: string): string {
    const file = basename(start).replace(/\.\w+$/, '');
    const name = file === 'index' ? basename(dirname(start)) : file;
    const words = name.replace(/[-_]+/g, ' ').trim();

    return words.charAt(0).toUpperCase() + words.slice(1);
}

export async function viteApps(project: Project): Promise<App[]> {
    let files: InputFile[];

    try {
        files = await inputFiles(project);
    } catch {
        // The first preview explains what is wrong with the configuration.
        return [];
    }

    const styles = files.map(({ path }) => path).filter((path) => path.endsWith('.css'));

    return Promise.all(
        files
            .filter(({ path }) => script.test(path))
            .map(async ({ path: start, html }) => {
                const css =
                    (await importedStyle(project.root, start)) ?? similarStyle(start, styles);

                return {
                    name: nameOf(start),
                    start,
                    folder: posix.dirname(start),
                    css,
                    ...(html && { html }),
                };
            }),
    );
}

function isPages(pages: unknown): pages is string[] {
    return Array.isArray(pages) && pages.every((path) => typeof path === 'string');
}

export interface AppInput {
    stylesheet?: unknown;
    start?: unknown;
    html?: unknown;
    // The pages that the application opened on the canvas.
    pages?: unknown;
}

// A build shows a component in one application, with its styles and its start file.
export async function forApp(
    project: Project,
    { stylesheet, start, html, pages }: AppInput = {},
): Promise<Project> {
    const result = { ...project };

    if (stylesheet !== undefined) {
        if (typeof stylesheet !== 'string' || ! stylesheet.endsWith('.css')) {
            throw new Error('Choose a stylesheet of this project.');
        }

        await fileAt(project.root, stylesheet);
        result.css = stylesheet;
    }

    if (start !== undefined) {
        const known = typeof start === 'string' && script.test(start) && inProject(start);

        if (! known || (await optionalFile(project.root, start)) === undefined) {
            throw new Error('Choose a start file of this project.');
        }

        if (pages !== undefined && ! isPages(pages)) {
            throw new Error('Use a list of pages of this project.');
        }

        const page =
            typeof html === 'string' && html.endsWith('.html') && inProject(html)
                ? await optionalFile(project.root, html)
                : undefined;
        result.app = { start, page, pages };
    }

    return result;
}
