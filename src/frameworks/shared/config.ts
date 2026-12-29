import type { Project } from './project.ts';
import type { ConfigEnv } from 'vite';

export async function loadConfig(
    { config, root }: Pick<Project, 'config' | 'root'>,
    mode: string,
): Promise<NonNullable<Awaited<ReturnType<typeof import('vite').loadConfigFromFile>>>> {
    const { loadConfigFromFile } = await import('vite');
    process.env.NODE_ENV = mode;
    const env: ConfigEnv = { command: 'build', mode };
    // Load it as the project itself does, so that a config finds the same names, such as __dirname.
    const loaded = await loadConfigFromFile(env, config, root, 'silent').catch((error) => {
        // The config of a project without its packages cannot load. A path is not a package.
        const [, name] = /^Cannot find (?:module|package) '([^./][^']*)'/.exec(error.message) ?? [];

        throw name
            ? new Error(
                  'Install the packages of this project, for example with npm install. It cannot find ' +
                      name +
                      '.',
              )
            : error;
    });

    if (! loaded) {
        throw new Error('Unable to load Vite configuration.');
    }

    return loaded;
}
