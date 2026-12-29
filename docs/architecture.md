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

An application reads its address. The host therefore answers `/?penbend-frame` with `src/server/frame.html` and the headers of `src/server/frame.ts`. The editor sends the preview to it. The `sandbox` header gives it an origin of its own, also when somebody opens the address in a tab.

The local server builds the catalog, previews and reviews in a [process that stays open](../src/server/projectCommand.ts) for one minute, because a second build in the same process takes half the time. A change of a package, of the environment or of Penbend itself ends that process. A write always runs in a new process. Both processes get only a few settings of the computer, so a project never sees the settings of its host, and a write gives the same result as its review.

The editor asks twice each second if a file of an open preview changed. The [answer](../src/server/sourceStatus.ts) needs no build process, and the server reads a file again only when its date or size changes. A host sets the time between two questions with `penbend-source-refresh` in its page.

Hosts can register read-only source folders in the local connection’s `links` array. Each entry supplies a simple `name`, a canonical absolute `root` and an optional project-relative `folder`. Vite resolves Vue imports and explicit re-exports within the connected roots. Drafts refer to `linked/<name>/<package-relative path>`. The server validates those paths against the registered folder and generates a separate patch relative to the package root. Penbend never writes linked sources. A connection with `shared` set to `true` also gives a patch only, for files that more people use.

The server builds previews through the connected project's Vite config. The adapter in `src/frameworks/adapter.ts` declares each framework's capabilities. Vue SFCs and React JSX and TSX share draft structure operations, the review pipeline and recovery journals. The framework adapters interpret and patch their own syntax. A design save and a reviewed source write are separate actions.

## Projects with more applications

One project can start more applications, for example a shop and its admin panel. `src/frameworks/shared/apps.ts` asks Vite for the start files after the plugins of the project changed the configuration, so it knows nothing about a framework or a server. Each application gets the stylesheet that its start file imports, or the one with the most similar path. The folder of the start file holds the files of the application, and all other files are shared.

A layer keeps the start file of its application in `source.app`. `src/editor/preview/apps.ts` turns that into the stylesheet for each build. `keyFor` names one preview, so a shared component has one for each application. `sourceFileKey` names one source file, which a review changes for all of them. Project colors use `themeKey`. A project with one application has no `app` in its layers.

A build runs the start file of the application that shows the component. The editor names the files of that application in `app`, and `forApp` checks them. A project preview file replaces the start file. Start files often import all pages at once with `import.meta.glob`. `leaveOutPages` in `start.ts` leaves these pages out of the build, because a component needs none of them. A part that the component loads later comes after the frame asks for it.

The page of an application can also come from a server, with data for the start file. Penbend does not read that page or the templates of a server. The start file then fails, `runProject.js` gives the reason, and the component shows without the application. A project preview file can supply what it needs.

`guards.ts` and `missing.js` make a component work without its application. The build changes each function in the code of the project: `user.name` becomes `(user ?? $canvasOr('user')).name`, and each call, `new` and `throw` goes through a function of `missing.js`. At first these functions do nothing, so the code behaves the same and gives the same errors. The boot file of each framework starts a component again after an error and calls `allow`. Then a missing value is empty and a failed call has no result. No code names a plugin or a library. Code outside a function, the first block of a `try` with a `catch`, and the values that the build fills in stay as they are.

Packages do not get this change. A component of a package that fails again shows only its contents.

In Vue, an error in one component leaves the rest of the preview. The frame then sends `failures`, which the inspector, the reviews and the pictures for agents show. An empty preview sends `error`.

## Components and pages

The catalog gives each file a kind. A page is a component with the kind `page`, so it opens, changes and goes to a review in the same way, and only the component list leaves it out. `pagesOf` in `src/frameworks/shared/pages.ts` guesses which components are pages: what the application loads later with `import()`, and what stands in a `pages` or `views` folder, without the files that another page imports. A guess can be wrong, so nothing depends on it. The list of components leaves the pages out to stay short, and a search and the command menu find all of them. `ImportPages.vue` shows the pages with a live picture and gives each chosen one a canvas. It builds only the pictures on the screen, a few at a time, and keeps the last ones that left it. Penbend does not read routes, and a page has no address.

An application without its server stops at its start. `rememberStop` in `src/editor/preview/apps.ts` keeps such a start file out of the next builds, until the project loads again or gets sample data. `findComponents` in `src/core/componentList.ts` searches the list and names two components that have the same file name. `groupComponents` puts the files beside `Card/Card.vue` below `Card`.

## Fast previews

A large application needs many seconds for a complete build. These parts avoid that work:

- `src/server/resultCache.ts` keeps each finished answer on disk, with the size and the time of all project files. A change in a file that the answer does not use keeps it valid. `vite-command.ts` checks this before it loads Vite.
- `src/server/moduleCache.ts` keeps the compiled files and the Tailwind stylesheet of a project, so another component compiles only its own files. `src/frameworks/shared/tailwindThread.ts` compiles that stylesheet in a thread, next to the other files.
- A component opens from its outline: the layers without a bundle. After a component shows, `prepareOutlines` in `src/editor/preview/vite.ts` reads the outlines of its components, and then of the components in those. The process that does this is not the one that answers a person.
- Each Vue component in a bundle registers itself. After a change, `renderParts` compiles only that component, and `documentWith` puts it in the preview that is already there. `fitsPage` in `src/frameworks/vue/parts.ts` decides if this is safe. A change in the script or a class without a style gets a complete build.
- A review shows the preview with these components at once. **Download patch** and **Apply** wait for the complete build of `src/server/changeSet.ts`.

The answers can hold source code. They are in the private folder of the connection, in `results-<project>`, and only the owner can read them. The host can choose another folder with `PENBEND_RESULTS`. Penbend keeps the newest 60 files for each project, and you can delete the folder at any time.

A new cache must answer two questions in a test: which change makes it invalid, and does it give the same result as a build without it? See `tests/resultCache.test.ts` and `tests/moduleCache.test.ts`.

## Images from other websites

`src/frameworks/shared/frameImages.js` runs in each preview before the project. It replaces the address of an image that the frame cannot load, and asks the editor for it. `answerImages` in `src/editor/preview/webImages.ts` answers only for an address that is in the document of that frame, so the code cannot put private data in an address. The host downloads the image with `src/server/webImages.ts`. That file checks each address and each redirect, and connects to the address that it checked. A new way to load something in a preview must keep these three steps.

`namedWebImages` gives the images for the Assets tab.

## Keeping the editor reusable

- Keep document and preview data types in `src/core`. The editor owns the live preview session. Shared controls in `src/editor/controls` receive values and emit events. Hosts own their panels and keyboard handling.
- Put operations that work for both frameworks in `src/frameworks/shared`. The shared code can dispatch to syntax-specific adapters. Neither adapter imports the other.
- Use `styleKeys` in `core/elementStyle.ts` for preview measurements. Both preview hosts pass that list to the sandbox. Include a property in `paintKeys` when Copy style should transfer it. Layout and placement stay with the destination.
- Use `MetricField` for draggable numeric inputs. The caller supplies the unit, range and step. Preview changes are temporary. Commit a single edit when the drag finishes.
- Add examples as ordinary project components. The built-in card renderer and Vue export preserve existing documents and MCP clients.

`tests/architecture.test.ts` checks direct local imports and verifies that the preview measures each copyable paint property. Run it with `node --test tests/architecture.test.ts`.

## Embedding

For a working example, see `tests/installed/vite.config.mjs` and `tests/installed/entry.ts` in the repository. CI builds this standalone host against the installed tarball and renders Vue and React components in Chromium.

A Vue host imports `Editor`, `fileKey` and the `EditorHost` type from `penbend/editor`. Provide a store, status refs and file actions before mounting the editor. The components in `slots` belong to the host (see [Host slots](#host-slots)), and so does a project in `remote` (see [Remote projects](#remote-projects)). Set `images` to store the images that a person adds: `add` saves a file and returns its name, `url` gives its address, `list` returns the images for the Assets tab, `saveIn` keeps the folder of a project for new images, and `download` gets images of other websites for the previews. Without it, the editor has no Assets tab and does not offer to add images. A page that shows a design without the editor provides `imagesKey` and calls `useWebImages`. Set `agents` to show where agents work, and `openDesign` to let a person go to the design of an agent. See `src/editor/local/App.vue` for the working local integration. A host with connected projects also serves the frame page, as described in [From a design to code](#from-a-design-to-code). Previews of sample components need no server. Import shared controls from `penbend/ui`, styles from `penbend/editor.css` after the host’s Tailwind import and document helpers from `penbend/core`.

Use Vite with Vue, TypeScript and Tailwind CSS for the source entries. Deduplicate Vue and Vue I18n when linking a checkout. Include the Vite plugin `reactSandbox()` from `penbend/react-sandbox` in the host. This bundles a separate React runtime for previews of a selected folder or a remote project, which only use the browser. Connected projects keep using their installed runtime. The private development tarball includes compiled Node commands and the source entries consumed by Vue. Deeper module imports are implementation details.

### Agents

The local editor is an MCP server at `/mcp`. `src/server/agentServer.ts` starts one program with the tools for each agent (`src/mcp/local.ts`) and passes the messages on. The tools can run the configuration of a project, so they never run in the editor itself. The program ends when the agent is quiet for ten minutes, and the next message starts a new one. An agent keeps its session when the editor starts again.

The editor sends the connected projects and the open one with each message. An agent can read the list of tools only once, so this list never changes.

The editor and these programs also share small files in `~/.penbend/agents`, one for each program (`sharedRecords.ts`). The editor writes which design each tab has (`openDesigns.ts`). A tool without a design takes the last used one. After that, each tool names its design, so the agent stays there when the person opens another one. A `version` cannot replace that name, because two designs with the same contents have the same version.

The other direction works in the same way. Each tool writes where the agent works, and each edit writes the layers that it changed (`agentWork.ts`). The tab asks for this each second. A host gives it to the editor in `agents`. The editor shows it above the canvas (`src/editor/canvas/_AgentLayers.vue`), so the design, the undo history and the selection do not change.

`src/mcp/tools.ts` has the tools of every host. A tool with the mode `host` needs something outside the design, so each host has its own version of it.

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
