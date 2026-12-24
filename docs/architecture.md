# Architecture

Penbend is a single TypeScript package. A browser host mounts the Vue editor. A local Node process serves the app and runs project operations.

| Path | Responsibility |
| --- | --- |
| `src/cli` | Process options and startup |
| `src/core` | Design documents, layers, layout, history and edits |
| `src/editor` | All browser UI, including the local app and shared controls |
| `src/frameworks` | Shared project inspection and framework-specific preview and source adapters |
| `src/mcp` | File-scoped tools over stdio |
| `src/server` | Loopback API, file storage, project connections, change validation and recovery |
| `examples` | Vue Atlas and Weekend projects and the React Studio project |

## Finding editor code

Start with [Editor.vue](../src/editor/Editor.vue) for the layout. [useEditor](../src/editor/useEditor.ts) creates one session per mounted editor and connects actions that cross panels. Each panel keeps its own controls and event handlers. For example, the sidebar owns layer renaming. The command menu opens the Design panel and asks the sidebar to rename the selected layer.

| Inside `src/editor` | What belongs here |
| --- | --- |
| `local` | Local startup, home, file picker, recovery and autosave |
| `controls` | Reusable fields, buttons, dialogs, icons and theme |
| `canvas` | Drawing, selection, gestures, text editing, pan and zoom |
| `sidebar` | Canvases, layer tree, component library and theme |
| `inspector` | Properties, layout, spacing and style editing |
| `toolbar` | Drawing tools and tool definitions |
| `preview` | Live rendering, source changes, preview state and the sample poster |
| `review` | Comparing drafts, reviewing changes, export and recovery |
| `locales` | Editor translations |

Keep a panel’s private Vue partials next to it, such as `sidebar/_Layers.vue`. Import shared controls from the `controls` entry point. A control that only the editor uses can stay with its feature. The editor must run independently of the local app and server.

## From a design to code

The host provides file identity and storage through `fileKey`. Changes go into the canvas history. Local saves serialize a versioned design and check the previous revision. Project connections are stored separately. A project ID associates layers with a trusted checkout. Relinking preserves that ID.

For connected Vite previews, the build adds the project's own start file to the preview. `src/frameworks/shared/start.ts` replaces the `vue` and `react-dom/client` imports of the project, so `createApp` and `createRoot` give their application to the preview. No code names a router, a store or another library. `browser.js` supplies what a browser gives an application: storage, a history and answers from a server. A project preview file replaces the start file. Everything runs inside the same sandbox, with fresh per-frame storage and without a network. Vite configuration and plugins still run locally and require trust.

An application reads its page from the address. The host therefore answers each address with `?penbend-frame` with `src/server/frame.html` and the headers of `src/server/frame.ts`. The editor sends the preview to that page. The `sandbox` header gives it an origin of its own, also when somebody opens the address in a tab.

The local server builds the catalog and previews in a [process that stays open](../src/server/projectCommand.ts) for one minute, because a second build in the same process takes half the time. A package or environment change ends that process. Reviews and writes always run in a new process.

Hosts can register read-only source folders in the local connection’s `links` array. Each entry supplies a simple `name`, a canonical absolute `root` and an optional project-relative `folder`. Vite resolves Vue imports and explicit re-exports within the connected roots. Drafts refer to `linked/<name>/<package-relative path>`. The server validates those paths against the registered folder and generates a separate patch relative to the package root. The host’s write permission never extends to linked sources.

The server builds previews through the connected project's Vite config. The adapter in `src/frameworks/adapter.ts` declares each framework's capabilities. Vue SFCs and React JSX and TSX share draft structure operations, the review pipeline and recovery journals. The framework adapters interpret and patch their own syntax. A design save and a reviewed source write are separate actions.

## Keeping the editor reusable

- Keep document and preview data types in `src/core`. The editor owns the live preview session. Shared controls in `src/editor/controls` receive values and emit events. Hosts own their panels and keyboard handling.
- Put operations that work for both frameworks in `src/frameworks/shared`. The shared code can dispatch to syntax-specific adapters. Neither adapter imports the other.
- Use `styleKeys` in `core/elementStyle.ts` for preview measurements. Both preview hosts pass that list to the sandbox. Include a property in `paintKeys` when Copy style should transfer it. Layout and placement stay with the destination.
- Use `MetricField` for draggable numeric inputs. The caller supplies the unit, range and step. Preview changes are temporary. Commit a single edit when the drag finishes.
- Add examples as ordinary project components. The built-in card renderer and Vue export preserve existing documents and MCP clients.

`tests/architecture.test.ts` checks direct local imports and verifies that the preview measures each copyable paint property. Run it with `node --test tests/architecture.test.ts`.

## Embedding

For a working example, see `tests/installed/vite.config.mjs` and `tests/installed/entry.ts` in the repository. CI builds this standalone host against the installed tarball and renders Vue and React pages in Chromium.

A Vue host imports `Editor`, `fileKey` and the `EditorHost` type from `penbend/editor`. Provide a store, status refs and file actions before mounting the editor. The components in `slots` belong to the host (see [Host slots](#host-slots)), and so does a project in `remote` (see [Remote projects](#remote-projects)). Set `images` to store the images that a person adds: `add` saves a file and returns its name, `url` gives its address, `list` returns the images for the Assets tab, and `saveIn` keeps the folder of a project for new images. Without it, the editor has no Assets tab and does not offer to add images. See `src/editor/local/App.vue` for the working local integration. A host with connected projects also serves the frame page, as described in [From a design to code](#from-a-design-to-code). Previews of sample components need no server. Import shared controls from `penbend/ui`, styles from `penbend/editor.css` after the host’s Tailwind import and document helpers from `penbend/core`.

Use Vite with Vue, TypeScript and Tailwind CSS for the source entries. Deduplicate Vue and Vue I18n when linking a checkout. Include the Vite plugin `reactSandbox()` from `penbend/react-sandbox` in the host. This bundles a separate React runtime for previews of a selected folder or a remote project, which only use the browser. Connected projects keep using their installed runtime. The private development tarball includes compiled Node commands and the source entries consumed by Vue. Deeper module imports are implementation details.

### Host slots

A host can add its own components to the editor without a change to the editor itself. The code of such a component stays with the host.

| Slot | Place |
| --- | --- |
| `canvas` | On top of the canvas, below the panels |
| `rail` | In the rail, after the buttons that open a panel. Use `RailPanel` from `penbend/ui` for a button with a panel. |

Give the components to the editor with `slots: { rail: MyPanel }` in the `EditorHost`. Each component gets the `EditorSession` as its `editor` prop. For a new place, add a name to `SlotName` in `src/editor/host.ts`, put `<HostSlot name="…" :editor="editor" />` at that place and add a row to this table. The local app uses the `rail` slot for **Connect an agent**.

### Remote projects

A project can be in a service that only the host knows, for example a Git service. Set `remote` in the `EditorHost` to show it in the project library. The host reads the files and checks the access. The editor contains no address, account or name of a service, and `tests/architecture.test.ts` checks this.

- `load` returns all files for the library, and the origin that a new layer keeps.
- `read` returns one file of an origin, so that a saved design shows its previews again.
- `owns` says if a layer comes from this project, and `isCurrent` if an origin is still the revision for new layers.
- `review` is optional. It adds a menu item for the changed layers and opens the component of the host with `drafts`, `canvas` and `initial`. The component can emit `export` and `close`.
