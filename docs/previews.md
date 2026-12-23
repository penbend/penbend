# Previews

Connect a trusted Vite project with its dependencies installed and insert a page or component. Penbend builds it with the project's Vite config and runs the project's own start file next to it: the module script of `index.html`, or `src/main.*`. The canvas and every review use the same preview.

Your app starts out of sight, in the same sandbox. The preview then takes over its plugins, global components, providers and contexts. Because Penbend uses the app itself, a router, a store or a translation plugin needs no support of its own.

- Each preview starts with empty, temporary browser storage. It has no network and no account.
- Root-relative image paths in Vue templates and literal JSX image sources use the project's public directory.
- An icon from a file with many icons, such as `<use href="/icons.svg#search">`, works for a public file and for an import.
- An app can load many pages later. A preview contains only the pages that the app opens.

If the start file breaks or mounts no app, the component still shows, without the app around it. The **App** section of the inspector gives the reason.

## Page

Select the component and enter an address of your app in **Page**, for example `/users/7`. The app then sees that address, so route parameters and queries have a value. A page with a `RouterView` or an `Outlet` shows the matching child page. Each layer remembers its own address.

## Sample data

A preview cannot reach your server. **Sample data** in the inspector lists each request that the app made. Select a request without an answer, enter the JSON that the server would return and choose **Save sample**. This needs a project that is open with `--write`.

Penbend keeps the answers in `penbend.data.json` in the project folder, so your team can share them. Do not put secrets or real customer data in this file.

```json
{
    "GET /api/user": { "name": "Sam", "role": "admin" },
    "GET /api/orders?page=2": [],
    "GET https://api.example.com/rates": { "EUR": 1 }
}
```

A name holds the method and the path. Add the origin for another server. A name with a query answers only that query, and a name without a query answers all other requests to that path. Penbend gives each answer as JSON with status 200, to `fetch` and to `XMLHttpRequest`.

## Setup file

Most projects do not need this. Use a setup file when the start file cannot run in a preview, for example because the server creates the page. A root `penbend.preview.ts` or `penbend.preview.js` replaces the start file. Export a default function receiving `(app, context)` for Vue or `(React, context)` for React. Use local sample data. Assign `context.wrap` a function receiving the render callback to supply wrappers.

A static import in the setup file is part of every preview. Load a large module only for the components that need it. The build removes the import from all other previews.

```ts
if (import.meta.env.PENBEND_PATH === 'src/Map.vue') {
    const { sampleMap } = await import('./sampleMap');
    app.provide('map', sampleMap);
}
```

## Refresh and conflicts

Penbend checks the local source files used by active Vite previews. Saving a component or stylesheet refreshes clean previews at each linked width. If a build fails, the last working preview stays on the canvas. For a draft, choose **Review latest source** to see a fresh preview and diff. If the same field changed or a layer can’t be identified, keep the draft and download the versions for manual resolution. Only **Apply** writes the reviewed change.
