import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { saveAnswer } from '../src/server/answers.ts';

import type { Project } from '../src/frameworks/shared/project.ts';

const name = 'GET /api/user';

function allow(): boolean {
    return true;
}

test('sample answers are saved, replaced and removed in one project file', async (context) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-answers-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const project = { root } as Project;
    const file = join(root, 'penbend.data.json');

    async function saved(): Promise<unknown> {
        return JSON.parse(await readFile(file, 'utf8'));
    }

    await assert.rejects(
        saveAnswer(project, { name, value: {} }, () => false),
        /connection changed/,
    );
    await assert.rejects(readFile(file), /ENOENT/);

    await saveAnswer(project, { name, value: { roles: [], team: {} } }, allow);
    await saveAnswer(project, { name: 'GET /api/orders?page=2', value: null }, allow);
    assert.deepEqual(await saved(), {
        [name]: { roles: [], team: {} },
        'GET /api/orders?page=2': null,
    });
    await saveAnswer(project, { name, value: 'Sam' }, allow);
    await saveAnswer(project, { name: 'GET /api/orders?page=2' }, allow);
    assert.deepEqual(await saved(), { [name]: 'Sam' });

    for (const wrong of ['', '/api/user', 'GET /api user', 'GET ' + 'a'.repeat(512)]) {
        await assert.rejects(saveAnswer(project, { name: wrong, value: 1 }, allow), /request name/);
    }

    const large = 'a'.repeat(500_000);
    await assert.rejects(saveAnswer(project, { name, value: large }, allow), /smaller answer/);

    // Never replace a file that a person must correct first.
    for (const text of ['{ "GET /api/user": ', '[]', JSON.stringify({ [name]: large })]) {
        await writeFile(file, text);
        await assert.rejects(
            saveAnswer(project, { name, value: 1 }, allow),
            /Correct penbend.data.json/,
        );
        assert.equal(await readFile(file, 'utf8'), text);
    }
});

test('a sample answer never leaves the project through a link', async (context) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'penbend-answers-')));
    context.after(() => rm(root, { recursive: true, force: true }));
    const outside = join(root, 'outside.json');
    await writeFile(outside, '{}');
    await symlink(outside, join(root, 'penbend.data.json'));
    await assert.rejects(
        saveAnswer({ root } as Project, { name, value: 1 }, allow),
        /It must be a file/,
    );
    assert.equal(await readFile(outside, 'utf8'), '{}');
});
