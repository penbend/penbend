// The layers that an agent changed at one moment.
export interface AgentChange {
    canvas: string;
    layers: string[];
    time: number;
}

// Where an agent works now. A host gets this in its own way, and the editor shows it.
export interface AgentWork {
    id: string;
    // The person of the agent, in a design that more people can open.
    person?: string;
    // Another design than the open one.
    design?: { file: string; name: string };
    canvas?: string;
    // Only the last changes.
    changes: AgentChange[];
}

// The same between the local server and its editor, with the path of the design in the folder.
export type LocalAgent = Pick<AgentWork, 'id' | 'canvas' | 'changes'> & { file: string };
