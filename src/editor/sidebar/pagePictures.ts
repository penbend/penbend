// A project can have hundreds of pages. Build a few pictures at a time, and skip the ones that left
// the screen before their turn.
const limit = 3;
let running = 0;
const waiting = new Set<() => void>();

function next(): void {
    const [first] = waiting;

    if (first && running < limit) {
        waiting.delete(first);
        first();
    }
}

export async function whenFree<T>(signal: AbortSignal, task: () => Promise<T>): Promise<T> {
    if (running >= limit) {
        await new Promise<void>((resolve, reject) => {
            waiting.add(resolve);
            signal.addEventListener('abort', () => {
                waiting.delete(resolve);
                reject(signal.reason as Error);
            });
        });
    }

    running++;

    try {
        return await task();
    } finally {
        running--;
        next();
    }
}

// A picture is a live page of about 20 MB. Keep the last ones that left the screen, so they are
// there when a person scrolls back.
const most = 60;
const kept = new Set<() => void>();

export function keepPicture(drop: () => void): void {
    kept.add(drop);

    if (kept.size > most) {
        const [oldest] = kept;
        kept.delete(oldest);
        oldest();
    }
}

export function releasePicture(drop: () => void): void {
    kept.delete(drop);
}
