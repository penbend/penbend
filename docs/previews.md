# Previews

Connect a trusted Vite project with its dependencies installed and insert a component. Penbend builds it with the project's Vite config and runs the project's own start file next to it: the start file in the Vite configuration, the module script of `index.html`, or `src/main.*`. The canvas and every review use the same preview.

Your app starts out of sight, in the same sandbox. The preview then takes over its plugins, global components, providers and contexts. Because Penbend uses the app itself, a router, a store or a translation plugin needs no support of its own.

- Each preview starts with empty, temporary browser storage. It has no network and no account.
- A preview has no service worker, IndexedDB, Cache Storage or shared worker. Your app starts as in a browser without them.
- Only what you apply is written to your project. If a plugin writes a file during a preview, such as a type file or a report, that write does nothing.
- Root-relative image paths in Vue templates and literal JSX image sources use the project's public directory.
- An icon from a file with many icons, such as `<use href="/icons.svg#search">`, works for a public file and for an import.
- An image from [another website](#images-from-other-websites) shows when your project names its address.
- If a server chooses the page of your app, a page shows inside the layout that the app gives it.
- The other pages of the app are not part of a preview, and neither are large images that the component does not use. A part that a component loads later is.
- If a plugin of your project fails at the end of a build, the preview goes on without it. **App** in the inspector names the plugin.

If the start file breaks or mounts no app, the component still shows, without the app around it. The **App** section of the inspector gives the reason.

If one part of a Vue component fails, the other parts still show.

## What a component misses

A component can need something that only its complete app has, such as a translation plugin, a route function or a signed-in user. A component starts with everything that is there. If it then fails, it starts again. From then on, the code of your project does nothing with a value that is missing, wherever that value comes from:

- `page.user.name` is empty when there is no `user`, a list that is missing has no items, and a condition on it is false.
- A call does nothing when the function is missing or fails. A function that gets a text gives a text back. The name of a translation becomes readable, so `$t('cart.empty_title')` shows "Empty title".
- A required prop without a value gets an empty one of its type, such as an empty list. An optional prop stays empty.
- A component that only the app registers, such as its own link, becomes a plain element with the same contents.
- A component of a package that still fails, such as a part that only works inside another one, shows its contents.

Values that are there stay the same, and your code never changes. **App** in the right sidebar names what is missing. A mistake in the component itself, such as a wrong name, is in that list too. When nothing of the component shows, the canvas shows the error.

## Sample data

A preview cannot reach your server. **Sample data** in the inspector lists each request that the app made. Select a request without an answer, enter the JSON that the server would return and choose **Save sample**.

Penbend keeps the answers in `penbend.data.json` in the project folder, so your team can share them. Do not put secrets or real customer data in this file.

```json
{
    "GET /api/user": { "name": "Sam", "role": "admin" },
    "GET /api/orders?page=2": [],
    "GET https://api.example.com/rates": { "EUR": 1 }
}
```

The data that a server gives to a page is in the same list, for example `GET /dashboard`. Its answer holds the props of the page, such as `{ "auth": { "user": { "name": "Sam" } } }`.

A name holds the method and the path. Add the origin for another server. A name with a query answers only that query, and a name without a query answers all other requests to that path. Penbend gives each answer as JSON with status 200, to `fetch` and to `XMLHttpRequest`.

## Images from other websites

A preview runs the code of your app. It has no network, so that no script in it can send your data to another website. Penbend downloads the images for it:

- The complete address must be in your source files. An address that the code puts together while it runs gives a neutral picture.
- The address must be public and start with `https`. Penbend refuses this computer, your own network and a redirect to them.
- The website gets no cookies, no sign-in and no name of your project. It sees a request from your computer, as when you open your app.
- Penbend accepts the image types of the [Assets tab](guide.md#images), up to 10 MB. It keeps them for a week in `~/.penbend/web-images`. You can delete that folder at any time.

This also works for a background in CSS.

## Setup file

No project needs this to start. Use a setup file when you want real values in place of the empty ones, for example your translations. A root `penbend.preview.ts` or `penbend.preview.js` replaces the start file. Export a default function receiving `(app, context)` for Vue or `(React, context)` for React. Use local sample data. Assign `context.wrap` a function receiving the render callback to supply wrappers.

For example, this file gives each component its translations and a signed-in user:

```ts
import { createI18n } from 'vue-i18n';
import type { App } from 'vue';
import messages from './src/locales/en.json';

export default function setup(app: App) {
    app.use(createI18n({ legacy: false, locale: 'en', messages: { en: messages } }));
    app.provide('user', { name: 'Sam' });
}
```

A static import in the setup file is part of every preview. Load a large module only for the components that need it. The build removes the import from all other previews.

```ts
if (import.meta.env.PENBEND_PATH === 'src/Map.vue') {
    const { sampleMap } = await import('./sampleMap');
    app.provide('map', sampleMap);
}
```

## Refresh and conflicts

Penbend checks the local source files used by active Vite previews. Saving a component or stylesheet refreshes clean previews at each linked width. If a build fails, the last working preview stays on the canvas. For a draft, choose **Review latest source** to see a fresh preview and diff. If the same field changed or a layer can’t be identified, keep the draft and download the versions for manual resolution. Only **Apply** writes the reviewed change.
