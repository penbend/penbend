# Security

Run the development build on a trusted workstation. The editor binds to loopback. Keep it off public interfaces, tunnels and shared proxies.

- Opening a connected project can execute its Vite configuration, dependencies, plugins and preview setup with your local privileges. Read-only mode restricts Penbend source writes. Only connect projects you trust to run.
- Choose a dedicated design folder. Keep designs, recovery data and connection records private. Back up files before testing migrations.
- Source edits require an explicit write grant. Review the proposed diff before applying changes. A normal restart restores remembered projects as read-only.
- A preview has no network. Penbend downloads the images that a project names by a public `https` address, without cookies. The code in a preview cannot choose another address.
- While Penbend runs, a program on your computer can use its MCP address. It can read and change the designs in your folder, and read the source of the connected projects. It cannot change project files. A website cannot use the address, because Penbend refuses requests from another origin.

## Reporting a concern

Do not open a public issue for a security problem. Use **Security → Report a vulnerability** on the repository, or send an email to [security@temperate.works](mailto:security@temperate.works). Penbend is a product of Temperate B.V.

Include the revision, operating system, connection type, expected behavior, observed impact and a minimal reproduction with invented data. Omit private code, personal files and credentials.
