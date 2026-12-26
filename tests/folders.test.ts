import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { chooseFolder, findFolder } from '../src/server/folders.ts';
import { fakeFolderWindow } from './support/folderWindow.ts';

async function homeFolder(t: TestContext): Promise<string> {
    const home = await realpath(await mkdtemp(join(tmpdir(), 'penbend-home-')));
    t.after(() => rm(home, { recursive: true, force: true }));
    await mkdir(join(home, 'Code/my shop'), { recursive: true });
    await writeFile(join(home, 'Code/readme.md'), '');

    return home;
}

test('the folder window of the system gives a path, and a short one inside the home folder', async (t) => {
    const home = await homeFolder(t);
    const shop = join(home, 'Code/my shop');
    // macOS adds a slash to the path of a folder in some versions.
    const path = await fakeFolderWindow(home, shop + '/');
    assert.equal(await chooseFolder({ home, path }), '~/Code/my shop');
    assert.equal(await chooseFolder({ home: '/other', path }), shop);
});

test('a person can close the folder window without a choice', async (t) => {
    const home = await homeFolder(t);
    const path = await fakeFolderWindow(home);
    assert.equal(await chooseFolder({ home, path }), '');
});

test('without a folder window, a person still knows what to do', async (t) => {
    const home = await homeFolder(t);
    await assert.rejects(chooseFolder({ home, path: home }), /Type the path/);
});

test('the folder window closes when nobody waits for it', async (t) => {
    const home = await homeFolder(t);
    const path = await fakeFolderWindow(home, home);
    const programs = path.split(':')[0];

    for (const name of ['osascript', 'zenity']) {
        await writeFile(join(programs, name), '#!/bin/sh\nexec sleep 30\n');
    }

    const controller = new AbortController();
    const choice = chooseFolder({ home, path, signal: controller.signal });
    setTimeout(() => controller.abort(), 50);
    assert.equal(await choice, '');
});

test('a wrong path has a reason that a person can use', async (t) => {
    const home = await homeFolder(t);
    assert.equal(await findFolder(' ~/Code/my shop/ ', home), join(home, 'Code/my shop'));
    assert.equal(await findFolder('~', home), home);
    await assert.rejects(findFolder('', home), /Enter the path/);
    await assert.rejects(findFolder(undefined, home), /Enter the path/);
    await assert.rejects(findFolder('Code/shop', home), /full path/);
    await assert.rejects(findFolder('~/missing', home), /does not exist/);
    await assert.rejects(findFolder('~/Code/readme.md', home), /not a folder/);
});
