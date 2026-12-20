# Architecture

Penbend is a single TypeScript package. A browser host mounts the Vue editor. A local Node process serves the app and runs project operations.

| Path | Responsibility |
| --- | --- |
| `src/app` | Local home, file picker, recovery and autosave |
| `src/cli` | Process options and startup |
| `src/core` | Design documents, layers, layout, history and edits |
| `src/editor` | Canvas, interactions, tools, inspector, previews and change review |
| `src/frameworks` | Shared project inspection and framework-specific preview and source adapters |
| `src/mcp` | File-scoped tools over stdio |
| `src/server` | Loopback API, file storage, project connections, change validation and recovery |
| `src/ui` | Shared controls and CSS |
| `examples` | Vue Atlas and Weekend projects and the React Studio project |

## From a design to code

The host provides file identity and storage through `fileKey`. Changes go into the canvas history. Local saves serialize a versioned design and check the previous revision. Project connections are stored separately. A project ID associates layers with a trusted checkout. Relinking preserves that ID.

For connected Vite previews, the setup modules in `src/frameworks` inspect the manifest and startup syntax without running the application entry. Vite resolves providers through the project's plugins and aliases. The generated module runs inside the same sandbox as the preview, with memory routing and fresh per-frame storage. A project preview file replaces inference. Vite configuration and plugins still run locally and require trust.

Hosts can register read-only source folders in the local connection’s `links` array. Each entry supplies a simple `name`, a canonical absolute `root` and an optional project-relative `folder`. Vite resolves Vue imports and explicit re-exports within the connected roots. Drafts refer to `linked/<name>/<package-relative path>`. The server validates those paths against the registered folder and generates a separate patch relative to the package root. The host’s write permission never extends to linked sources.

The server builds previews through the connected project's Vite config. The adapter in `src/frameworks/adapter.ts` declares each framework's capabilities. Vue SFCs and React JSX and TSX share draft structure operations, the review pipeline and recovery journals. The framework adapters interpret and patch their own syntax. A design save and a reviewed source write are separate actions.

## Embedding

For a working example, see `tests/installed/vite.config.mjs` and `tests/installed/entry.ts` in the repository. CI builds this standalone host against the installed tarball and renders Vue and React pages in Chromium.

A Vue host imports `Editor`, `fileKey` and the `EditorHost` type from `penbend/editor`. Provide a store, status refs and file actions before mounting the editor. Optional tools and review components belong to the host. See `src/app/App.vue` for the working local integration. Import shared controls from `penbend/ui`, styles from `penbend/ui/styles/editor.css` and document helpers from `penbend/core`.

Use Vite with Vue, TypeScript and Tailwind CSS for the source entries. Deduplicate Vue and Vue I18n when linking a checkout. Include the Vite plugin `reactSandbox()` from `penbend/react-sandbox` in the host. This bundles a separate React runtime for browser-only folder and GitHub previews. Connected projects keep using their installed runtime. The private development tarball includes compiled Node commands and the source entries consumed by Vue. Deeper module imports are implementation details.
