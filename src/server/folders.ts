import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';

interface Program {
    command: string;
    args: string[];
    // The exit code of a person who closes the window.
    cancelled?: number;
}

interface WindowOptions {
    home?: string;
    // Where to look for the programs of the system.
    path?: string;
    signal?: AbortSignal;
}

const title = 'Choose the folder of your Vue or React app';

// The panel of macOS shows above the browser. It needs no permission to control another app.
const macWindow = `
ObjC.import('AppKit');
function run([message]) {
    const app = $.NSApplication.sharedApplication;
    app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
    const panel = $.NSOpenPanel.openPanel;
    panel.canChooseDirectories = true;
    panel.canChooseFiles = false;
    panel.message = message;
    panel.prompt = 'Choose';
    app.activateIgnoringOtherApps(true);
    return panel.runModal == $.NSModalResponseOK ? panel.URL.path.js : '';
}`;

const windows: Partial<Record<NodeJS.Platform, Program[]>> = {
    darwin: [{ command: 'osascript', args: ['-l', 'JavaScript', '-e', macWindow, title] }],
    linux: [
        {
            command: 'zenity',
            args: ['--file-selection', '--directory', '--title=' + title],
            cancelled: 1,
        },
        { command: 'kdialog', args: ['--getexistingdirectory', '--title', title], cancelled: 1 },
    ],
};

// Find the folder that a person typed, and explain a mistake in words that help.
export async function findFolder(typed: unknown, home = homedir()): Promise<string> {
    const text = typeof typed === 'string' ? typed.trim() : '';

    if (! text) {
        throw new Error('Enter the path of a folder.');
    }

    const path = text === '~' || text.startsWith('~/') ? join(home, text.slice(1)) : text;

    if (! isAbsolute(path)) {
        throw new Error('Enter the full path of the folder, for example ~/Code/my-app.');
    }

    const found = await stat(path).catch((error: NodeJS.ErrnoException) => {
        throw new Error(
            error.code === 'ENOENT' || error.code === 'ENOTDIR'
                ? 'This folder does not exist.'
                : 'Penbend cannot read this folder.',
        );
    });

    if (! found.isDirectory()) {
        throw new Error('This path is not a folder.');
    }

    return resolve(path);
}

function shorten(path: string, home: string): string {
    if (path === home) {
        return '~';
    }

    return path.startsWith(home + sep) ? '~/' + path.slice(home.length + 1) : path;
}

// A website never gets the path of a folder. The server runs on the computer of the person, so it
// opens the folder window of the system. The answer is empty when the person closes the window.
export async function chooseFolder({
    home = homedir(),
    path = process.env.PATH,
    signal,
}: WindowOptions = {}): Promise<string> {
    for (const { command, args, cancelled } of windows[process.platform] ?? []) {
        try {
            const env = { ...process.env, PATH: path };
            const { stdout } = await promisify(execFile)(command, args, { env, signal });
            const chosen = stdout.replace(/\r?\n$/, '');

            return chosen && shorten(resolve(chosen), home);
        } catch (error) {
            const { code } = error as { code?: string | number };

            if (signal?.aborted || code === cancelled) {
                return '';
            }

            if (code !== 'ENOENT') {
                throw new Error('Penbend could not open the folder window. Type the path.', {
                    cause: error,
                });
            }
        }
    }

    throw new Error('Type the path. This computer has no window to choose a folder.');
}
