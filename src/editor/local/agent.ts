// The command that starts the MCP server of this installation.
export interface AgentServer {
    command: string;
    script: string;
}

export interface AgentAccess {
    // The folder with the designs, or one design.
    target: string;
    edit: boolean;
    project?: string;
}

// Most agents read this format. The paths are absolute, because an agent starts in its own folder.
export function agentConfig(server: AgentServer, { target, edit, project }: AgentAccess): string {
    const args = [server.script, target];

    if (edit) {
        args.push('--edit');
    }

    if (project) {
        args.push('--project', project);
    }

    return JSON.stringify({ mcpServers: { penbend: { command: server.command, args } } }, null, 2);
}
