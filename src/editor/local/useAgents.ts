import { onBeforeUnmount, type Ref, shallowRef, watch } from 'vue';

import { request } from './files';

import type { AgentWork, LocalAgent } from '../../core/agentWork';

export function designName(path: string): string {
    return path
        .split('/')
        .at(-1)!
        .replace(/\.penbend$/, '');
}

// Tell the local server which design this tab has, so an agent can work in it. The answer says
// where the agents work. This continues while the person types, because it changes no design.
export function useAgents(design: () => string | null, project: () => string): Ref<AgentWork[]> {
    const tab = crypto.randomUUID();
    const agents = shallowRef<AgentWork[]>([]);
    let told: string | null = null;
    let used = true;
    let asking = false;
    let latest = '[]';

    function show(list: LocalAgent[]): void {
        const text = JSON.stringify([told, list]);

        if (text === latest) {
            return;
        }

        latest = text;
        agents.value = list.map(({ id, file, canvas, changes }) => ({
            id,
            canvas,
            changes,
            ...(file === told ? {} : { design: { file, name: designName(file) } }),
        }));
    }

    async function tell(): Promise<void> {
        const path = design();

        if (asking || (path === null && told === null)) {
            return;
        }

        const isUsed = used || path !== told;
        asking = true;
        used = false;

        try {
            const answer = await request<{ agents: LocalAgent[] }>('live', {
                tab,
                path,
                project: project(),
                used: isUsed,
            });
            told = path;
            show(answer.agents);
        } catch {
            // Try again at the next moment. The editor also works without this.
            used ||= isUsed;
        } finally {
            asking = false;
        }
    }

    function use(): void {
        used = true;
        void tell();
    }

    function leave(): void {
        if (told !== null) {
            told = null;
            void request('live', { tab, path: null }, { keepalive: true }).catch(() => undefined);
        }
    }

    // An agent can ask for the open design immediately after the person opens it.
    watch([design, project], () => void tell());
    const timer = window.setInterval(tell, 1000);
    window.addEventListener('focus', use);
    window.addEventListener('pagehide', leave);
    onBeforeUnmount(() => {
        window.clearInterval(timer);
        window.removeEventListener('focus', use);
        window.removeEventListener('pagehide', leave);
        leave();
    });

    return agents;
}
