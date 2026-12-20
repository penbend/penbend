# Security

Run the development build on a trusted workstation. The editor binds to loopback. Keep it off public interfaces, tunnels and shared proxies.

- Opening a connected project can execute its Vite configuration, dependencies, plugins and preview setup with your local privileges. Read-only mode restricts Penbend source writes. Only connect projects you trust to run.
- Choose a dedicated design folder. Keep designs, recovery data and connection records private. Back up files before testing migrations.
- Source edits require an explicit write grant. Review the proposed diff before applying changes. A normal restart restores remembered projects as read-only.
- Give an MCP client access only to the design and project it needs. Enable editing only for trusted clients.

## Reporting a concern

Use **Security → Report a vulnerability** on the repository when private reporting is available. Otherwise contact a maintainer privately through the channel that provided access. If you need contact details, request them without posting the vulnerability.

Include the revision, operating system, connection type, expected behavior, observed impact and a minimal reproduction with invented data. Omit private code, personal files and credentials.
