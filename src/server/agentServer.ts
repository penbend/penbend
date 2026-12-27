import { type ChildProcess, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

type Message = Record<string, unknown>;

// What the person has in the editor now.
export interface AgentContext {
    projects: { id: string; name: string; root?: string; css?: string }[];
    // The ID of the project that is open.
    project?: string;
}

interface Program {
    ask: (message: Message) => Promise<Message>;
    ended: () => boolean;
    stop: () => void;
}

export interface AgentServer {
    // The answer is absent for a message that needs none.
    answer: (message: unknown, session?: string) => Promise<{ session: string; reply?: Message }>;
    end: (session: string) => void;
    close: () => void;
}

// The installed package contains JavaScript and a checkout contains TypeScript.
const script = fileURLToPath(new URL('../mcp/local' + extname(import.meta.url), import.meta.url));
// A program with the tools of a project holds much memory. The next message starts a new one.
const longestIdle = 10 * 60_000;
const mostSessions = 20;
// The configuration of a project can wait for something that never comes.
const longestRun = 120_000;

function start(folder: string, context: () => AgentContext, home?: string): Program {
    const { env } = process;
    const names = [
        'PATH',
        'HOME',
        'TMPDIR',
        'USERPROFILE',
        'SystemRoot',
        'PLAYWRIGHT_CORE',
        'PLAYWRIGHT_BROWSERS_PATH',
        'CHROMIUM_PATH',
        'CHROMIUM_SINGLE_PROCESS',
    ];
    // The code of a project can run in this program, so it gets no other settings of the person.
    const child: ChildProcess = spawn(process.execPath, [script, folder, '--hosted'], {
        stdio: ['pipe', 'pipe', 'ignore'],
        env: {
            ...Object.fromEntries(names.map((name) => [name, env[name]])),
            ...(home ? { HOME: home } : {}),
            NODE_COMPILE_CACHE: join(tmpdir(), 'penbend-compile-cache'),
        },
    });
    const waiting = new Map<number, (reply: Message) => void>();
    let last = 0;

    function fail(): void {
        for (const done of waiting.values()) {
            done({ error: { code: -32603, message: 'Penbend stopped this tool. Try it again.' } });
        }

        waiting.clear();
    }

    createInterface({ input: child.stdout! }).on('line', (line) => {
        try {
            const reply: Message = JSON.parse(line);
            waiting.get(Number(reply.id))?.(reply);
            waiting.delete(Number(reply.id));
        } catch {
            // The configuration of a project can log a text.
        }
    });
    child.stdin!.on('error', fail);
    child.on('error', fail);
    child.on('close', fail);

    function ended(): boolean {
        return child.exitCode !== null || child.signalCode !== null;
    }

    return {
        ended,
        ask(message) {
            const id = ++last;
            const timer = setTimeout(() => child.kill('SIGKILL'), longestRun);

            return new Promise<Message>((done) => {
                waiting.set(id, done);

                if (ended()) {
                    fail();
                } else {
                    child.stdin!.write(
                        JSON.stringify({ ...message, id, context: context() }) + '\n',
                    );
                }
            }).then((reply) => {
                clearTimeout(timer);

                return { jsonrpc: '2.0', ...reply, id: message.id };
            });
        },
        stop: () => child.stdin!.end(),
    };
}

// An agent connects to the address of the editor. Each agent has its own program with the tools, so
// the code of a project never runs in the editor itself.
export function agentServer(
    folder: string,
    context: () => AgentContext,
    home?: string,
): AgentServer {
    const sessions = new Map<string, { program: Program; timer?: NodeJS.Timeout; busy: number }>();

    function end(session: string): void {
        const current = sessions.get(session);
        sessions.delete(session);
        clearTimeout(current?.timer);
        current?.program.stop();
    }

    // The agent keeps its session when the editor starts again, so an unknown one is not an error.
    function find(session: string): { program: Program; timer?: NodeJS.Timeout; busy: number } {
        const known = sessions.get(session);

        if (known && ! known.program.ended()) {
            return known;
        }

        end(session);

        const [oldest] = Array.from(sessions).find(([, { busy }]) => ! busy) ?? [];

        if (sessions.size >= mostSessions && oldest) {
            end(oldest);
        }

        const added = { program: start(folder, context, home), busy: 0 };
        sessions.set(session, added);

        return added;
    }

    return {
        async answer(message, named) {
            const data = message as Message | null;
            const isStart = data?.method === 'initialize';
            const session = isStart || ! named ? randomUUID() : named;

            if (! data || typeof data !== 'object' || typeof data.method !== 'string') {
                const error = { code: -32600, message: 'Send one JSON-RPC message.' };

                // An answer of the agent has no method, and needs no reply.
                return data && 'result' in data
                    ? { session }
                    : { session, reply: { jsonrpc: '2.0', id: null, error } };
            }

            if (data.id === undefined) {
                return { session };
            }

            const current = find(session);
            clearTimeout(current.timer);
            current.busy++;

            try {
                return { session, reply: await current.program.ask(data) };
            } finally {
                current.busy--;

                if (! current.busy && sessions.get(session) === current) {
                    // An agent without a session cannot come back to this program.
                    current.timer = setTimeout(end, named || isStart ? longestIdle : 0, session);
                    current.timer.unref();
                }
            }
        },
        end,
        close: () => Array.from(sessions.keys()).forEach(end),
    };
}
