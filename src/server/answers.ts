import { join } from 'node:path';

import { optionalLimit, type Project, replaceFile } from '../frameworks/shared/project.ts';
import { answersPath, readAnswers } from '../frameworks/shared/start.ts';
import { SourceConflict } from '../frameworks/shared/vite.ts';

interface SampleAnswer {
    // The method and the path of the request, for example "GET /api/user".
    name: string;
    // Without a value, the request has no sample answer.
    value?: unknown;
}

export async function saveAnswer(
    project: Project,
    { name, value }: SampleAnswer,
    isConnected: () => boolean,
): Promise<{ saved: true }> {
    if (! isConnected()) {
        throw new SourceConflict('The connection changed. Reconnect the project before you save.');
    }

    if (typeof name !== 'string' || name.length > 512 || ! /^[A-Z]+ \S+$/.test(name)) {
        throw new Error('Invalid request name.');
    }

    // This stops when the file exists and is not readable, so a save never loses other answers.
    const answers = { ...(await readAnswers(project.root)), [name]: value };
    const text = JSON.stringify(answers, null, 4) + '\n';

    if (Buffer.byteLength(text) > optionalLimit) {
        throw new Error('Use a smaller answer. All sample data together must stay under 500 KB.');
    }

    await replaceFile(join(project.root, answersPath), text);

    return { saved: true };
}
