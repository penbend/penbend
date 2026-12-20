# Penbend

Design with real Vue components on an infinite canvas. Open a file, experiment with a page, compare layouts across screen sizes and review the result before changing source.

## Start locally

Use Node.js 24 or 26 and npm on macOS or Linux.

```sh
npm ci
npm run build
npm start
```

Open [the local editor](http://127.0.0.1:4321). The first launch connects the Atlas example read-only. No account, PHP runtime or database is required. After installing dependencies the editor works offline. Remote assets and optional online services still need a connection.

### Save a design

Choose **New file**, draw a frame and press **Cmd/Ctrl+S**. Pick a folder and name the file. The default library is `~/Penbend`. Use **Save as** in the logo menu for a copy. Changes autosave after the first save. Files contain versioned JSON with the canvases, layers, tokens, component references and draft edits. Review them before sharing. They may contain source snippets, imagery or private design content.

The home screen shows recent files and unsaved recovery drafts for this browser, address and library. Clearing browser storage removes those drafts. If a file changes externally, save a copy or reopen it. Undo history is local to the current session. A stale `.penbend.lock` file from an interrupted save should only be removed after checking that no writer is active.

### Connect code

Start from the Penbend checkout. Supply a separate design folder and one or more trusted Vue projects with their dependencies installed.

```sh
npm start -- --files ~/Designs --project ~/Code/shop --css src/style.css --write --project ~/Code/ui
```

Switch sources in the logo menu. Each layer remembers its source. Use the same checkout paths to reconnect after a restart. Moving a checkout currently changes its identity. The optional `--css` and `--write` switches apply to the preceding project. The example above allows reviewed edits in shop and keeps ui read-only.

Open **Components** and insert a component or page. Edit a draft, use **Check impact**, then open **Vue** to inspect changes. Saving a design never applies a source patch.

### Optional connections

Use `--cloud https://your-host` to show a link to a separately operated workspace. Sign-in takes place on that host. Local designs and credentials are independent.

Run `npm run --silent mcp -- /absolute/path/design.penbend` for a file-scoped stdio server. Add `--edit` to allow changes to that design, or `--project /trusted/checkout` to allow reading that project's supported sources. Call `get_basic_info` before editing. Reload the file to see external writes. Screenshot tools require a built editor, `PLAYWRIGHT_CORE` and a compatible Chromium installation.

## Trust and data

Only open trusted designs and projects. Vite configuration and plugins execute on this machine, including in read-only mode. The local server binds to loopback. Keep it off public interfaces, tunnels and shared proxies. The design browser can read and write supported files under the folder you grant it. Use a dedicated folder.

## Development

Run `npm run check` for lint, rule tests, type checking, build and Node tests. Run `npm run test:browser` with `PLAYWRIGHT_CORE` set to the absolute path of a compatible Playwright Core installation. Set `CHROMIUM_PATH` when needed. The test-only Laravel Vite plugin checks compatibility with connected projects.

The UI and shared controls live in `resources/ts`. The host contract is in `resources/ts/host.ts`. The CLI, local server and disk adapter live in `engine/local`. The engine runs separately from the browser. The MCP tools live in `engine/mcp`.

Use `npm run pack:local` for a private development tarball. No registry publication is required.

[AGPL-3.0-only](LICENSE) · [Third-party notices](THIRD_PARTY.md)
