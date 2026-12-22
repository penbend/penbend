# Penbend

Design with real Vue and React components on an infinite canvas. Open a file, experiment with a page, compare layouts across screen sizes and review the result before changing source.

## Start locally

Use Node.js 24 or 26 and npm on macOS or Linux.

```sh
npm ci
npm run build
npm start
```

Open [the local editor](http://127.0.0.1:4321). Choose **Explore Atlas** for a working Vue page, **Connect folder** to browse an existing Vue or React Vite project, or **New file** for a blank canvas. No account, PHP runtime or database is required. After installing dependencies the editor works offline. Remote assets and optional online services still need a connection.

### Try the private CLI from a trusted project

Build the local package once from the Penbend checkout. Run it from a project with an installed Vite setup. This uses the private tarball without changing the project's dependencies.

```sh
npm run pack:local
package="$PWD/penbend-0.0.0-local.tgz"
cd ~/Code/shop
npx --yes --package "$package" penbend
```

Open the printed address and choose **Browse components**. The CLI detects a Vite config in the current folder, checks the package manifest for Vue, React and Tailwind CSS, and looks for a relative stylesheet import in `src/main` before trying conventional CSS paths. Use `--project . --css src/theme.css` to choose another stylesheet. The bare command `npx penbend` is for an installed local package. There is no public npm release yet.

### Save a design

Choose **New file**, draw a frame and press **Cmd/Ctrl+S**. Pick a folder and name the file. The default library is `~/Penbend`. Use **Save as** in the logo menu for a copy. Changes autosave after the first save. Files contain versioned JSON with the canvases, layers, tokens, component references and draft edits. Review them before sharing. They may contain source snippets, imagery or private design content.

The home screen shows recent files and unsaved recovery drafts for this browser, address and library. Clearing browser storage removes those drafts. While the tab is visible, the editor picks up external saves (including MCP edits) automatically when your design is saved and you finish interacting. Undo history is local to the session and resets for canvases changed externally. If you both edit at once, use **Save a copy** to keep your draft alongside the version on disk. A stale `.penbend.lock` file from an interrupted save should only be removed after checking that no writer is active.

### Connect code

Start from the Penbend checkout. Supply a separate design folder and one or more trusted Vue or React projects with their dependencies installed.

```sh
npm start -- --files ~/Designs --project ~/Code/shop --css src/style.css --write --project ~/Code/ui
```

Switch sources in the logo menu. Each layer remembers its source. Penbend remembers trusted folders per design library in `~/.penbend/libraries`. Normal launches restore them read-only. With explicit `--project` arguments, only those folders are loaded at startup. Use **Relink folder** on Home after moving a checkout to keep existing design references. **Forget folder** removes a connection and leaves the project and designs on disk. A CLI argument or launching inside that project can add it again. The optional `--css` and `--write` switches apply to the preceding project. The example above allows reviewed edits in shop and keeps ui read-only.

Open **Components** and insert a component or page. Edit a draft, use **Check impact** to compare pages that use the component, then open **Review** to inspect changes. Saving a design never applies a source patch.

**Review** lets you select individual styles, moves, insertions and other template changes in each file. The preview and patch include required imports. If a move needs a new wrapper, include the wrapper first. Unchecked edits stay in the draft across linked widths after you apply.

For Vue and React, **Properties** reads project-local prop types, including aliases and re-exports. Expand a known object or list to edit its fields. Top-level values stay in the design. Inside a page, literal props can be reviewed and applied to the caller. Dynamic bindings stay in code. Changing a shared literal default leaves explicit caller values in place.

Double-click a direct component in Layers or on the canvas to edit its shared definition. Its surrounding page keeps the current viewport, props and slot content. Choose **Done** to return to the selected instance. Deeper components and unsaved drawings can open in isolation.

### Automatic previews

Connect a trusted Vite project with its dependencies installed and insert a page or component. Penbend reads `src/main.*` and Vue’s `src/App.vue` and uses the project's Vite aliases. The canvas and **Check impact** share the same setup.

- Vue registers statically imported local global components. Both Vue and React can reuse local wrappers whose names end in `Provider` when they surround a single child and take no props.
- Root-relative image paths in Vue templates and literal JSX image sources use the project's public directory. Each sandbox starts with empty, temporary browser preferences.

Use a preview hook for routers, stores, translation plugins, external providers and application data. A root `penbend.preview.ts` or `penbend.preview.js` takes precedence over automatic setup. Export a default function receiving `(app, context)` for Vue or `(React, context)` for React. Use local sample data. Assign `context.wrap` a function receiving the render callback to supply wrappers. A static import is part of every preview. Put a large module that only some components need in `if (import.meta.env.PENBEND_PATH === 'src/Map.vue') { await import('./sampleMap') }`. The build removes the import from the other previews.

Penbend checks the local source files used by active Vite previews. Saving a component or stylesheet refreshes clean previews at each linked width. If a build fails, the last working preview stays on the canvas. For a draft, choose **Review latest source** to see a fresh preview and diff. If the same field changed or a layer can’t be identified, keep the draft and download the versions for manual resolution. Only **Apply** writes the reviewed change.

### Editing a layer

Select a layer to edit its properties in the right sidebar. For example, an **Auto** width follows the layout. The number beside it shows the rendered width in pixels. Changing the number sets a fixed width.

Open **…** in the sidebar header for the selected component’s source, CSS, box model and inherited styles. When available, **Edit inline CSS** and **Edit Tailwind classes** let you choose how to write an edit. Close the details or select another layer to return to the usual controls.

### Editing React projects

Use a React Vite project with React 18 or 19 and React DOM installed. Penbend uses the project's JSX transform and runtime. It recognizes `.jsx` and `.tsx` files with a default export or a single named component export. Files in pages and views folders appear as pages. For components, edit string, number and boolean props inferred from literal destructuring defaults, inline TypeScript props or local prop interfaces and type literals. MCP can also inspect and insert these entries.

1. Insert a page. Double-click to step into its layers or Cmd/Ctrl-click a nested component. Change a prop in the inspector to update that usage. Top-level instance overrides stay in the design.
2. Double-click text to edit it. Penbend saves the change in the component, variable or language file that holds it, and marks text without a fixed place as **Not saved to code**. Change inline CSS or static Tailwind classes, or reorganize supported JSX layers. Use **Edit component** for a shared component. Explicit props on a caller still override shared defaults.
3. Choose **Review** for a visual review and a downloadable patch. A writable connection also offers **Apply** and a confirmation step. If a reviewed file changes on disk, review it again.
4. Create pages and components from **New React files** in the project menu. Use existing Pages or Views and Components folders. Export a canvas or frame to JSX or TSX, or call the MCP tool `export_react`.

Dynamic expressions, repeated callback bodies and spreads can limit editing. Package types and unrecognized wrappers may render without prop controls. React children use the default slot. Keep Vue and React components in separate exports.

### Optional connections

Use `--cloud https://your-host` to show a link to a separately operated workspace. Sign-in takes place on that host. Local designs and credentials are independent.

Run `npm run --silent mcp -- /absolute/path/design.penbend` for a file-scoped stdio server. Add `--edit` to allow changes to that design, or `--project /trusted/checkout` to allow reading that project's supported sources. Call `get_basic_info` before editing. Reload the file to see external writes. Screenshot tools require a built editor, `PLAYWRIGHT_CORE` and a compatible Chromium installation.

### Fonts

Search by family under **Typography** in the inspector. Project fonts appear first, followed by generic families and Google Fonts. Use the arrow keys to preview a choice, Enter to apply it or Escape to cancel. Penbend does not scan your computer for installed fonts.

The catalogue works offline. Previewing Google Fonts uses `fonts.googleapis.com` and `fonts.gstatic.com`. Penbend requests the family and style and keeps your design text out of those requests. Without a connection, the browser uses available fonts and fallbacks.

For a new Google font in a connected component, review the stylesheet import alongside the component change. Uncheck **Import from Google Fonts** if you supply the font yourself. If there is no linked stylesheet, load the font in your app. Vue and React exports of canvas text include the imports automatically.

## Trust and data

Only open trusted designs and projects. Vite configuration and plugins execute on this machine, including in read-only mode. The local server binds to loopback. Keep it off public interfaces, tunnels and shared proxies. The design browser can read and write supported files under the folder you grant it. Use a dedicated folder.

## Development

Use the [coding standards](docs/coding-standards.md) and run `npm run format` to apply the shared TypeScript style. Run `npm run check` for formatting, lint, rule tests, type checking, build and Node tests. Run `npm run test:browser` with `PLAYWRIGHT_CORE` set to the absolute path of a compatible Playwright Core installation. Set `CHROMIUM_PATH` when needed.

See [Architecture](docs/architecture.md) for the source layout and embedding contract, [Contributing](CONTRIBUTING.md) for development checks and [Security](SECURITY.md) for responsible disclosure.

To try the bundled React project, run `npm start -- --project examples/react/studio` after building. Choose **Browse components**, insert **Overview** and Cmd/Ctrl-click **Type in motion**. Edit its title and open **React** for a patch. To test Apply safely, use a disposable checkout with the `--write` flag. To work on Penbend itself, use `npm start -- --project . --css src/editor/local/app.css`. The editor preview uses a small native canvas so it can render inside itself.

Use `npm run pack:local` for a private development tarball. No registry publication is required.

[AGPL-3.0-only](LICENSE) · [Third-party notices](THIRD_PARTY.md)
