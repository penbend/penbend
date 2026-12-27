import { inject, type Ref, shallowRef } from 'vue';

import { agentsKey, fileKey } from './host';

import type { AgentWork } from '../core/agentWork';

// The agents that the host knows about. A page without a host, such as a picture, has none.
export function useFileAgents(): { agents: Ref<AgentWork[]>; openDesign?: (file: string) => void } {
    const host = inject(fileKey, null);

    return {
        agents: inject(agentsKey, null) ?? host?.agents ?? shallowRef([]),
        openDesign: host?.openDesign,
    };
}
