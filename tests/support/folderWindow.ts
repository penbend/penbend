import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

// Put programs in PATH that act as the folder window of the system. They print the given folder,
// or act as a person who closes the window.
export async function fakeFolderWindow(directory: string, choice?: string): Promise<string> {
    const programs = join(directory, 'programs-' + (choice ? 'choose' : 'cancel'));
    await mkdir(programs, { recursive: true });
    const cancel = 'if [ "$(basename "$0")" = osascript ]; then exit 0; else exit 1; fi';
    const script = '#!/bin/sh\n' + (choice ? `printf '%s\\n' '${choice}'\n` : cancel + '\n');

    for (const name of ['osascript', 'zenity']) {
        await writeFile(join(programs, name), script);
        await chmod(join(programs, name), 0o755);
    }

    return programs + delimiter + process.env.PATH;
}
