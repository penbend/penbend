# Previews

Connect a trusted Vite project with its dependencies installed and insert a page or component. Penbend reads `src/main.*` and Vue’s `src/App.vue` and uses the project's Vite aliases. The canvas and **Check impact** share the same setup.

- Vue registers statically imported local global components. Both Vue and React can reuse local wrappers whose names end in `Provider` when they surround a single child and take no props.
- Root-relative image paths in Vue templates and literal JSX image sources use the project's public directory. Each sandbox starts with empty, temporary browser preferences.

## Setup file

Use a preview hook for routers, stores, translation plugins, external providers and application data. A root `penbend.preview.ts` or `penbend.preview.js` takes precedence over automatic setup. Export a default function receiving `(app, context)` for Vue or `(React, context)` for React. Use local sample data. Assign `context.wrap` a function receiving the render callback to supply wrappers.

A static import in the setup file is part of every preview. Load a large module only for the components that need it. The build removes the import from all other previews.

```ts
if (import.meta.env.PENBEND_PATH === 'src/Map.vue') {
    const { sampleMap } = await import('./sampleMap');
    app.provide('map', sampleMap);
}
```

## Refresh and conflicts

Penbend checks the local source files used by active Vite previews. Saving a component or stylesheet refreshes clean previews at each linked width. If a build fails, the last working preview stays on the canvas. For a draft, choose **Review latest source** to see a fresh preview and diff. If the same field changed or a layer can’t be identified, keep the draft and download the versions for manual resolution. Only **Apply** writes the reviewed change.
