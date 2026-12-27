// The code of a project runs in the engine, so it only gets these settings of the computer. A host
// also has a name, addresses and keys of its own, and those are not settings of the project.
const names = [
    'PATH',
    'HOME',
    'TMPDIR',
    'USERPROFILE',
    'SYSTEMROOT',
    'PENBEND_RESULTS',
    'NODE_COMPILE_CACHE',
];

// Windows writes the same name in different ways.
function isOwn(name: string): boolean {
    return names.includes(name.toUpperCase());
}

export function engineEnvironment(): NodeJS.ProcessEnv {
    return Object.fromEntries(Object.entries(process.env).filter(([name]) => isOwn(name)));
}

// A host can start the engine with all of its own settings.
export function forgetHost(): void {
    for (const name of Object.keys(process.env)) {
        if (! isOwn(name)) {
            delete process.env[name];
        }
    }
}
